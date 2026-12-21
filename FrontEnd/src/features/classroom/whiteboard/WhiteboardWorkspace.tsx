import { useMemo, useRef, useState } from "react";
import { useParticipants } from "@livekit/components-react";
import { Button, Select, Space, Tag } from "antd";
import { EditOutlined, EyeOutlined, StopOutlined, UserAddOutlined } from "@ant-design/icons";
import type { ClassroomRole } from "../../../types/session";
import ClassroomMediaRail from "../components/ClassroomMediaRail";
import BoardToolbar from "./BoardToolbar";
import InteractiveCanvas, { type InteractiveCanvasHandle } from "./InteractiveCanvas";
import { BOARD_STROKE_WIDTHS, isHostParticipant, type BoardTool } from "./boardProtocol";
import type { ClassroomBoardController } from "./useClassroomBoard";

interface WhiteboardWorkspaceProps {
  board: ClassroomBoardController;
  classroomRole: ClassroomRole;
  teacherId?: string;
}

export default function WhiteboardWorkspace({
  board,
  classroomRole,
  teacherId,
}: WhiteboardWorkspaceProps) {
  const canvasRef = useRef<InteractiveCanvasHandle | null>(null);
  const participants = useParticipants();
  const [tool, setTool] = useState<BoardTool>("pen");
  const [color, setColor] = useState("#0f172a");
  const [strokeWidth, setStrokeWidth] = useState(BOARD_STROKE_WIDTHS[1].value);
  const [selectedStudentId, setSelectedStudentId] = useState<string | undefined>(undefined);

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

  const handleGrantStudent = () => {
    if (!selectedStudentId) return;
    const found = connectedStudents.find((s) => s.id === selectedStudentId);
    if (!found) return;
    board.setStudentPermission(found.id, found.name);
  };

  const handleRevokeStudent = () => {
    board.setStudentPermission(null, null);
    setSelectedStudentId(undefined);
  };

  const isLocalGrantedStudent =
    !board.isHost &&
    Boolean(board.localIdentity) &&
    board.permission.allowedStudentId === board.localIdentity;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-slate-950 p-2 sm:gap-3 sm:p-3 lg:flex-row">
      {/* Main interactive whiteboard area */}
      <main className="flex min-h-[240px] min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-100 shadow-inner">
        {/* Top bar: status + teacher permission controls + drawing toolbar */}
        <div className="flex shrink-0 flex-col gap-2 border-b border-slate-200 bg-white px-2.5 py-2 sm:px-3 sm:py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Space wrap size={6}>
              <span className="text-sm font-bold text-slate-900">Bảng trắng tương tác</span>
              {board.isHost ? (
                <Tag color="teal" icon={<EditOutlined />} className="m-0">
                  Giáo viên điều khiển
                </Tag>
              ) : isLocalGrantedStudent ? (
                <Tag color="green" icon={<EditOutlined />} className="m-0">
                  Bạn đang được cấp quyền lên bảng
                </Tag>
              ) : (
                <Tag color="default" icon={<EyeOutlined />} className="m-0">
                  Chế độ chỉ xem
                </Tag>
              )}

              {board.permission.allowedStudentId && (
                <Tag color="processing" className="m-0 font-medium">
                  Đang cấp quyền vẽ: {board.permission.allowedStudentName || "Học sinh"}
                </Tag>
              )}
            </Space>

            {/* Teacher-only student permission grant/revoke controls */}
            {board.isHost && (
              <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                <Select
                  size="small"
                  allowClear
                  placeholder="Chọn học sinh lên bảng..."
                  className="min-w-[150px] flex-1 sm:min-w-[200px] sm:flex-none"
                  value={board.permission.allowedStudentId ?? selectedStudentId}
                  options={connectedStudents.map((s) => ({ value: s.id, label: s.name }))}
                  notFoundContent="Chưa có học sinh nào trong phòng"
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
                    onClick={handleGrantStudent}
                  >
                    Cấp quyền lên bảng
                  </Button>
                ) : (
                  <Button
                    size="small"
                    danger
                    icon={<StopOutlined />}
                    onClick={handleRevokeStudent}
                  >
                    Thu hồi quyền
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Drawing toolbar visible to Host or granted Student */}
          {board.canDrawWhiteboard ? (
            <BoardToolbar
              surface="whiteboard"
              tool={tool}
              color={color}
              strokeWidth={strokeWidth}
              canUndo={board.whiteboard.undoStack.length > 0}
              canRedo={board.whiteboard.redoStack.length > 0}
              canClear={board.isHost && board.whiteboard.elements.length > 0}
              background={board.whiteboard.background}
              onChangeTool={setTool}
              onChangeColor={setColor}
              onChangeStrokeWidth={setStrokeWidth}
              onUndo={() => board.undo("whiteboard")}
              onRedo={() => board.redo("whiteboard")}
              onClear={() => board.clearSurface("whiteboard")}
              onToggleBackground={
                board.isHost
                  ? () =>
                      board.setWhiteboardBackground(
                        board.whiteboard.background === "grid" ? "white" : "grid"
                      )
                  : undefined
              }
              onDownloadPng={() => canvasRef.current?.exportPng()}
            />
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Mặc định chỉ giáo viên có quyền viết/vẽ. Khi giáo viên cấp quyền lên bảng, thanh công cụ vẽ sẽ tự động mở.
              </span>
              <Button size="small" onClick={() => canvasRef.current?.exportPng()}>
                Tải ảnh PNG
              </Button>
            </div>
          )}
        </div>

        {/* Whiteboard Canvas */}
        <div className="relative min-h-[160px] flex-1 bg-white">
          <InteractiveCanvas
            ref={canvasRef}
            surface="whiteboard"
            elements={board.whiteboard.elements}
            liveStrokes={board.liveStrokes}
            interactive={board.canDrawWhiteboard}
            background={board.whiteboard.background}
            tool={board.canDrawWhiteboard ? tool : "cursor"}
            color={color}
            strokeWidth={strokeWidth}
            authorId={board.localIdentity}
            onStartStroke={(el) => board.startStroke("whiteboard", el)}
            onMoveStroke={(id, pt) => board.moveStroke("whiteboard", id, pt)}
            onEndStroke={(el) => board.endStroke("whiteboard", el)}
            onAddElement={(el) => board.addElement("whiteboard", el)}
            onEraseElements={(ids) => board.eraseElements("whiteboard", ids)}
          />
        </div>
      </main>

      {/* Right-hand LiveKit camera list + mic/camera/chat controls */}
      <ClassroomMediaRail role={classroomRole} teacherId={teacherId} enableChat />
    </div>
  );
}
