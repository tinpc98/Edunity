import { useEffect, useMemo, useRef, useState } from "react";
import { useParticipants } from "@livekit/components-react";
import { Alert, Button, Select, Space, Spin, Tag, Tooltip } from "antd";
import {
  CloseOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileTextOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LeftOutlined,
  RightOutlined,
  StopOutlined,
  UserAddOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import type { ClassroomRole } from "../../../types/session";
import {
  downloadPreviewableFile,
  fetchProtectedBlob,
  getFileIcon,
  getFileTypeLabel,
  getPreviewKind,
} from "../../../components/common/DocumentPreviewModal";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import ClassroomMediaRail from "../components/ClassroomMediaRail";
import BoardToolbar from "./BoardToolbar";
import InteractiveCanvas from "./InteractiveCanvas";
import {
  BOARD_STROKE_WIDTHS,
  getPresenterPageKey,
  isHostParticipant,
  type BoardTool,
  type PresentedContentState,
} from "./boardProtocol";
import type { ClassroomBoardController } from "./useClassroomBoard";

interface ContentPresenterWorkspaceProps {
  board: ClassroomBoardController;
  classroomRole: ClassroomRole;
  teacherId?: string;
  onExit: () => void;
}

function PresenterDocxView({ blob }: { blob: Blob }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    const target = containerRef.current;
    if (target) target.innerHTML = "";
    (async () => {
      try {
        const { renderAsync } = await import("docx-preview");
        if (cancelled || !containerRef.current) return;
        await renderAsync(blob, containerRef.current, undefined, {
          inWrapper: true,
          ignoreLastRenderedPageBreak: true,
        });
        if (!cancelled) setStatus("ready");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [blob]);

  return (
    <div className="min-h-full w-full bg-white p-3">
      {status === "loading" && (
        <div className="flex flex-col items-center justify-center gap-2 py-12 text-sm text-slate-500">
          <Spin />
          <span>Đang hiển thị tài liệu Word (.docx)...</span>
        </div>
      )}
      {status === "error" && (
        <Alert
          type="warning"
          showIcon
          title="Không thể hiển thị tài liệu Word này."
          description="Vui lòng tải xuống hoặc sử dụng tính năng Chia sẻ màn hình."
        />
      )}
      <div ref={containerRef} className="mx-auto" />
    </div>
  );
}

export default function ContentPresenterWorkspace({
  board,
  classroomRole,
  teacherId,
  onExit,
}: ContentPresenterWorkspaceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const participants = useParticipants();

  const [tool, setTool] = useState<BoardTool>("pen");
  const [color, setColor] = useState("#ef4444");
  const [strokeWidth, setStrokeWidth] = useState(BOARD_STROKE_WIDTHS[1].value);
  const [selectedStudentId, setSelectedStudentId] = useState<string | undefined>(undefined);
  const [hideCameraRail, setHideCameraRail] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [fileStatus, setFileStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [fileError, setFileError] = useState<string>("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  const content = board.presentedContent;
  const pageKey = getPresenterPageKey(content);

  const activeFile = useMemo(() => {
    if (!content) return null;
    if (content.kind === "material") return content.file || null;
    if (content.attachmentIndex >= 0 && content.attachments?.[content.attachmentIndex]) {
      return content.attachments[content.attachmentIndex];
    }
    return null;
  }, [content]);

  const previewKind = activeFile ? getPreviewKind(activeFile) : null;
  const downloadPath = activeFile?.downloadPath || null;

  // Fetch protected file via authenticated JWT blob (never exposes private files as public URLs)
  useEffect(() => {
    if (!activeFile || !previewKind || !downloadPath) {
      setFileStatus("idle");
      setBlob(null);
      setFileError("");
      setObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setFileStatus("loading");
    setFileError("");
    setBlob(null);

    (async () => {
      try {
        const fetched = await fetchProtectedBlob(downloadPath);
        if (cancelled) return;
        createdUrl = URL.createObjectURL(fetched);
        setBlob(fetched);
        setObjectUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return createdUrl;
        });
        setFileStatus("ready");
      } catch (err) {
        if (cancelled) return;
        setFileStatus("error");
        setFileError(getFriendlyErrorMessage(err, "Không thể tải tài liệu này."));
      }
    })();

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [activeFile, downloadPath, previewKind]);

  // Sync scroll position from Host -> Student
  useEffect(() => {
    if (board.isHost || !scrollRef.current || typeof content?.scrollRatio !== "number") return;
    const el = scrollRef.current;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTop = Math.round(maxScroll * content.scrollRatio);
  }, [board.isHost, content?.scrollRatio]);

  // Listen for browser fullscreen exit (e.g. Esc)
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const connectedStudents = useMemo(
    () =>
      participants
        .filter((p) => !isHostParticipant(p, teacherId))
        .map((p) => ({
          id: p.identity,
          name: p.name?.trim() || `Học sinh (${p.identity.slice(-4)})`,
        })),
    [participants, teacherId]
  );

  // Filter presenter strokes strictly by active pageKey so strokes never bleed across pages/files
  const pageElements = useMemo(
    () => board.presenter.elements.filter((el) => el.pageKey === pageKey),
    [board.presenter.elements, pageKey]
  );

  if (!content) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-950 p-4 text-slate-300">
        Chưa có tài liệu hoặc bài tập nào đang được trình chiếu.
      </div>
    );
  }

  const updateContent = (patch: Partial<PresentedContentState>) => {
    if (!board.isHost) return;
    board.setPresentedContent({ ...content, ...patch });
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback if browser blocks fullscreen
    }
  };

  const handleExit = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    if (board.isHost) {
      board.setPresentedContent(null);
    }
    onExit();
  };

  const zoom = content.zoom || 100;
  const page = content.page || 1;
  const isLocalGrantedStudent =
    !board.isHost &&
    Boolean(board.localIdentity) &&
    board.permission.allowedStudentId === board.localIdentity;

  return (
    <div
      ref={rootRef}
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-slate-950 p-2 sm:gap-3 sm:p-3 lg:flex-row"
    >
      {/* Main presenter & annotation stage */}
      <main className="flex min-h-[260px] min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-100 shadow-inner">
        {/* Top presenter header bar */}
        <div className="flex shrink-0 flex-col gap-2 border-b border-slate-200 bg-white px-2.5 py-2 sm:px-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Tag color={content.kind === "assignment" ? "purple" : "teal"} className="m-0 font-semibold">
                {content.kind === "assignment" ? "Chữa bài tập" : "Trình chiếu tài liệu"}
              </Tag>
              <span className="max-w-[240px] truncate text-sm font-bold text-slate-900 sm:max-w-md" title={content.title}>
                {content.title}
              </span>
              {isLocalGrantedStudent && (
                <Tag color="green" icon={<EditOutlined />} className="m-0">
                  Bạn đang được cấp quyền viết/vẽ
                </Tag>
              )}
              {board.permission.allowedStudentId && (
                <Tag color="processing" className="m-0">
                  Đang cấp quyền: {board.permission.allowedStudentName || "Học sinh"}
                </Tag>
              )}
            </div>

            {/* View & Exit controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Multi-page controls (especially for PDF) */}
              {previewKind === "pdf" && (
                <Space.Compact size="small">
                  <Tooltip title="Trang trước">
                    <Button
                      icon={<LeftOutlined />}
                      disabled={!board.isHost || page <= 1}
                      onClick={() => updateContent({ page: Math.max(1, page - 1) })}
                    />
                  </Tooltip>
                  <Button disabled className="!cursor-default !text-slate-700">
                    Trang {page}
                  </Button>
                  <Tooltip title="Trang sau">
                    <Button
                      icon={<RightOutlined />}
                      disabled={!board.isHost}
                      onClick={() => updateContent({ page: page + 1 })}
                    />
                  </Tooltip>
                </Space.Compact>
              )}

              {/* Zoom controls */}
              <Space.Compact size="small">
                <Tooltip title="Thu nhỏ">
                  <Button
                    icon={<ZoomOutOutlined />}
                    disabled={!board.isHost || zoom <= 60}
                    onClick={() => updateContent({ zoom: Math.max(60, zoom - 15) })}
                  />
                </Tooltip>
                <Button disabled className="!cursor-default !text-slate-700">
                  {zoom}%
                </Button>
                <Tooltip title="Phóng to">
                  <Button
                    icon={<ZoomInOutlined />}
                    disabled={!board.isHost || zoom >= 190}
                    onClick={() => updateContent({ zoom: Math.min(190, zoom + 15) })}
                  />
                </Tooltip>
              </Space.Compact>

              <Tooltip title={hideCameraRail ? "Hiện danh sách camera" : "Thu gọn danh sách camera"}>
                <Button
                  size="small"
                  icon={hideCameraRail ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                  onClick={() => setHideCameraRail((prev) => !prev)}
                >
                  <span className="hidden sm:inline">{hideCameraRail ? "Hiện camera" : "Ẩn camera"}</span>
                </Button>
              </Tooltip>

              <Tooltip title={isFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}>
                <Button
                  size="small"
                  icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                  onClick={toggleFullscreen}
                />
              </Tooltip>

              {board.isHost && (
                <Button
                  size="small"
                  danger
                  type="primary"
                  icon={<CloseOutlined />}
                  onClick={handleExit}
                >
                  Thoát chữa bài
                </Button>
              )}
            </div>
          </div>

          {/* Assignment attachment switcher + Teacher student-permission bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {content.kind === "assignment" && (content.attachments?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  size="small"
                  type={content.attachmentIndex === -1 ? "primary" : "default"}
                  icon={<FileTextOutlined />}
                  className={content.attachmentIndex === -1 ? "border-none bg-teal-600" : ""}
                  disabled={!board.isHost && content.attachmentIndex !== -1}
                  onClick={() => updateContent({ attachmentIndex: -1, page: 1 })}
                >
                  Đề bài
                </Button>
                {content.attachments!.map((att, idx) => (
                  <Button
                    key={`${att.fileName}-${idx}`}
                    size="small"
                    type={content.attachmentIndex === idx ? "primary" : "default"}
                    icon={getFileIcon(att)}
                    className={content.attachmentIndex === idx ? "border-none bg-teal-600" : ""}
                    disabled={!board.isHost && content.attachmentIndex !== idx}
                    onClick={() => updateContent({ attachmentIndex: idx, page: 1 })}
                  >
                    <span className="max-w-[140px] truncate">{att.fileName}</span>
                  </Button>
                ))}
              </div>
            )}

            {board.isHost && (
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <Select
                  size="small"
                  allowClear
                  placeholder="Cấp quyền vẽ cho học sinh..."
                  className="min-w-[170px]"
                  value={board.permission.allowedStudentId ?? selectedStudentId}
                  options={connectedStudents.map((s) => ({ value: s.id, label: s.name }))}
                  notFoundContent="Chưa có học sinh trong phòng"
                  onChange={(val) => {
                    setSelectedStudentId(val);
                    if (!val && board.permission.allowedStudentId) {
                      board.setStudentPermission(null, null);
                    }
                  }}
                />
                {!board.permission.allowedStudentId ? (
                  <Button
                    size="small"
                    type="primary"
                    icon={<UserAddOutlined />}
                    className="border-none bg-teal-600"
                    disabled={!selectedStudentId}
                    onClick={() => {
                      const found = connectedStudents.find((s) => s.id === selectedStudentId);
                      if (found) board.setStudentPermission(found.id, found.name);
                    }}
                  >
                    Cấp quyền
                  </Button>
                ) : (
                  <Button
                    size="small"
                    danger
                    icon={<StopOutlined />}
                    onClick={() => {
                      board.setStudentPermission(null, null);
                      setSelectedStudentId(undefined);
                    }}
                  >
                    Thu hồi
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Drawing toolbar for Host or granted Student */}
          {board.canDrawPresenter ? (
            <BoardToolbar
              surface="whiteboard"
              tool={tool}
              color={color}
              strokeWidth={strokeWidth}
              canUndo={board.presenter.undoStack.length > 0}
              canRedo={board.presenter.redoStack.length > 0}
              canClear={board.isHost && pageElements.length > 0}
              onChangeTool={setTool}
              onChangeColor={setColor}
              onChangeStrokeWidth={setStrokeWidth}
              onUndo={() => board.undo("presenter", pageKey)}
              onRedo={() => board.redo("presenter", pageKey)}
              onClear={() => board.clearSurface("presenter", undefined, pageKey)}
            />
          ) : (
            <div className="text-xs text-slate-500">
              Bạn đang xem nội dung giáo viên trình chiếu theo thời gian thực (chế độ chỉ xem).
            </div>
          )}
        </div>

        {/* Content stage with aligned transparent normalized Canvas overlay */}
        <div
          ref={scrollRef}
          onScroll={() => {
            if (!board.isHost || !scrollRef.current) return;
            const el = scrollRef.current;
            const maxScroll = el.scrollHeight - el.clientHeight;
            if (maxScroll <= 0) return;
            const ratio = Math.round((el.scrollTop / maxScroll) * 100) / 100;
            if (Math.abs((content.scrollRatio ?? 0) - ratio) >= 0.08) {
              updateContent({ scrollRatio: ratio });
            }
          }}
          className="relative min-h-[200px] flex-1 overflow-auto bg-slate-200/80 p-2 sm:p-4"
        >
          <div
            className="relative mx-auto overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm"
            style={{
              width: `${zoom}%`,
              minWidth: "min(100%, 320px)",
              minHeight: previewKind === "pdf" ? "72vh" : "420px",
            }}
          >
            {/* Underlying Content Layer (never modified) */}
            {content.kind === "assignment" && content.attachmentIndex === -1 ? (
              <div className="space-y-4 p-4 sm:p-6">
                <div className="border-b border-slate-200 pb-3">
                  <h2 className="m-0 text-lg font-bold text-slate-900 sm:text-xl">{content.title}</h2>
                  <div className="mt-1.5 flex flex-wrap gap-3 text-xs text-slate-500">
                    {content.dueAt && (
                      <span>
                        Hạn nộp: <strong>{dayjs(content.dueAt).format("DD/MM/YYYY HH:mm")}</strong>
                      </span>
                    )}
                    {content.maxScore !== undefined && (
                      <span>
                        Thang điểm: <strong>{content.maxScore}</strong>
                      </span>
                    )}
                  </div>
                </div>
                {content.description && (
                  <div>
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Mô tả / Đề bài
                    </div>
                    <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 sm:text-base">
                      {content.description}
                    </div>
                  </div>
                )}
                {content.instructions && (
                  <div className="rounded-xl border border-teal-100 bg-teal-50/60 p-3.5">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-teal-800">
                      Hướng dẫn làm bài
                    </div>
                    <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                      {content.instructions}
                    </div>
                  </div>
                )}
                {!content.description && !content.instructions && (
                  <div className="py-8 text-center text-sm text-slate-500">
                    Bài tập này sử dụng tài liệu đính kèm. Chọn tệp ở thanh phía trên để trình chiếu và chữa trực tiếp.
                  </div>
                )}
              </div>
            ) : !activeFile ? (
              <div className="flex h-[360px] items-center justify-center p-6 text-sm text-slate-500">
                Không tìm thấy tài liệu để trình chiếu.
              </div>
            ) : !previewKind ? (
              <div className="flex flex-col items-center justify-center gap-3 p-8 text-center">
                <div className="text-4xl">{getFileIcon(activeFile)}</div>
                <div className="text-base font-semibold text-slate-800">{activeFile.fileName}</div>
                <Tag>{getFileTypeLabel(activeFile)}</Tag>
                <p className="max-w-md text-xs text-slate-500">
                  Định dạng này chưa hỗ trợ xem trực tiếp trong trình duyệt (hỗ trợ trực tiếp: PDF, ảnh JPG/PNG/WebP và Word .docx). Bạn có thể tải tệp về hoặc dùng Chia sẻ màn hình.
                </p>
                <Button
                  type="primary"
                  icon={<DownloadOutlined />}
                  className="border-none bg-teal-600"
                  onClick={() => void downloadPreviewableFile(activeFile)}
                >
                  Tải tài liệu xuống
                </Button>
              </div>
            ) : fileStatus === "loading" ? (
              <div className="flex h-[360px] flex-col items-center justify-center gap-2 text-sm text-slate-500">
                <Spin />
                <span>Đang tải tài liệu bảo mật...</span>
              </div>
            ) : fileStatus === "error" ? (
              <div className="p-6">
                <Alert type="error" showIcon title={fileError || "Không tải được tài liệu."} />
              </div>
            ) : previewKind === "image" && objectUrl ? (
              <img
                src={objectUrl}
                alt={activeFile.fileName}
                draggable={false}
                className="block h-auto w-full select-none object-contain"
              />
            ) : previewKind === "pdf" && objectUrl ? (
              <iframe
                key={`${objectUrl}-p${page}`}
                src={`${objectUrl}#page=${page}&toolbar=0&navpanes=0`}
                title={activeFile.fileName}
                className="block h-[74vh] w-full border-0"
              />
            ) : previewKind === "docx" && blob ? (
              <PresenterDocxView blob={blob} />
            ) : null}

            {/* Transparent Normalized Canvas Overlay */}
            <div
              className="absolute inset-0 z-20"
              style={{
                pointerEvents: board.canDrawPresenter && tool !== "cursor" ? "auto" : "none",
              }}
            >
              <InteractiveCanvas
                surface="presenter"
                pageKey={pageKey}
                transparent
                elements={pageElements}
                liveStrokes={board.liveStrokes}
                interactive={board.canDrawPresenter}
                tool={board.canDrawPresenter ? tool : "cursor"}
                color={color}
                strokeWidth={strokeWidth}
                authorId={board.localIdentity}
                onStartStroke={(el) => board.startStroke("presenter", el)}
                onMoveStroke={(id, pt) => board.moveStroke("presenter", id, pt)}
                onEndStroke={(el) => board.endStroke("presenter", el)}
                onAddElement={(el) => board.addElement("presenter", el)}
                onEraseElements={(ids) => board.eraseElements("presenter", ids)}
              />
            </div>
          </div>
        </div>
      </main>

      {/* Collapsible right/bottom LiveKit camera rail + chat */}
      {!hideCameraRail && (
        <ClassroomMediaRail role={classroomRole} teacherId={teacherId} enableChat />
      )}
    </div>
  );
}
