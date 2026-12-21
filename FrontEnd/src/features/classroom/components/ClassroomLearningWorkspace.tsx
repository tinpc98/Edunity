import { useEffect, useRef, useState } from "react";
import { LayoutContextProvider } from "@livekit/components-react";
import { Alert, App as AntdApp, Button, Card, Empty, Popover, Spin, Tag } from "antd";
import { FundProjectionScreenOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { assessmentKeys } from "../../learning/assessmentApi";
import TeacherAssessmentsTab from "../../learning/TeacherAssessmentsTab";
import { StudentAssessmentsPanel } from "../../learning/StudentAssessmentsPanel";
import TeacherAssignmentsTab from "../../learning/TeacherAssignmentsTab";
import { StudentAssignmentsPanel } from "../../learning/StudentAssignmentsPanel";
import type { AssignmentItem } from "../../learning/assignmentApi";
import SessionMaterials from "../../../components/common/SessionMaterials";
import { getFileIcon } from "../../../components/common/DocumentPreviewModal";
import { sessionKeys, sessionService, type SessionMaterial } from "../../../services/session.service";
import type { ClassroomAssessmentItem, ClassroomRole } from "../../../types/session";
import ClassroomAssessmentMonitor from "./ClassroomAssessmentMonitor";
import ClassroomMediaRail from "./ClassroomMediaRail";
import { useClassroomBoard } from "../whiteboard/useClassroomBoard";
import ScreenShareAnnotationOverlay from "../whiteboard/ScreenShareAnnotationOverlay";
import WhiteboardWorkspace from "../whiteboard/WhiteboardWorkspace";
import ContentPresenterWorkspace from "../whiteboard/ContentPresenterWorkspace";

type LearningTab = "lesson" | "whiteboard" | "assignments" | "assessment";

function formatWindow(item: ClassroomAssessmentItem) {
  return `${dayjs(item.openAt).format("DD/MM HH:mm")} – ${dayjs(item.closeAt).format("DD/MM HH:mm")}`;
}

export default function ClassroomLearningWorkspace({
  sessionId,
  classId,
  teacherId,
  teacherMode,
  classroomRole,
  renderTeaching,
  onAttemptActiveChange,
  onClassroomSubmitted,
}: {
  sessionId: string;
  classId?: string;
  teacherId?: string;
  teacherMode: boolean;
  classroomRole: ClassroomRole;
  renderTeaching: React.ReactNode;
  onAttemptActiveChange?: (active: boolean) => void;
  onClassroomSubmitted?: () => void;
}) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<LearningTab>("lesson");
  const [returnTabAfterPresenter, setReturnTabAfterPresenter] = useState<LearningTab>("lesson");
  const [materialsPopoverOpen, setMaterialsPopoverOpen] = useState(false);
  const [attemptActive, setAttemptActive] = useState(false);
  const attemptActiveRef = useRef(false);
  useEffect(() => {
    attemptActiveRef.current = attemptActive;
  }, [attemptActive]);
  const lastAnnouncementRef = useRef<string | null>(null);

  const materialsQuery = useQuery({
    queryKey: [...sessionKeys.materials(sessionId), "classroom-presenter"],
    queryFn: () => sessionService.listMaterials(sessionId),
    enabled: Boolean(sessionId && teacherMode),
    staleTime: 15_000,
  });

  const board = useClassroomBoard({
    sessionId,
    teacherId,
    isHost: teacherMode && classroomRole === "HOST",
    onHostBoardModeChange: (mode) => {
      if (teacherMode) return;
      // Never interrupt a student who is actively taking an assessment
      if (attemptActiveRef.current) return;
      if (mode === "whiteboard") {
        setActiveTab("whiteboard");
        message.info("Giáo viên đã chuyển sang Bảng trắng tương tác.");
      } else if (mode === "presenter") {
        setActiveTab("lesson");
        message.info("Giáo viên đang trình chiếu tài liệu / chữa bài trực tiếp.");
      } else if (mode === "lesson") {
        setActiveTab((prev) => (prev === "whiteboard" ? "lesson" : prev));
      }
    },
  });
  const assessmentState = useQuery({
    queryKey: sessionKeys.classroomAssessment(sessionId),
    queryFn: () => sessionService.getClassroomAssessment(sessionId),
    enabled: Boolean(sessionId),
    refetchInterval: teacherMode ? (activeTab === "assessment" ? 3000 : 10000) : 5000,
    retry: false,
  });
  const announce = useMutation({
    mutationFn: (assessmentId: string) => sessionService.announceClassroomAssessment(sessionId, assessmentId),
    onSuccess: async () => {
      message.success("Đã thông báo bài kiểm tra cho học sinh trong phòng.");
      await queryClient.invalidateQueries({ queryKey: sessionKeys.classroomAssessment(sessionId) });
    },
    onError: (error) => message.error((error as { message?: string })?.message || "Không thể bắt đầu bài kiểm tra."),
  });

  const state = assessmentState.data;
  const activeAssessment = state?.activeAssessment ?? null;
  useEffect(() => {
    if (teacherMode || !activeAssessment) return;
    const key = `${activeAssessment.id}:${activeAssessment.startedAt || ""}`;
    if (lastAnnouncementRef.current === key) return;
    lastAnnouncementRef.current = key;
    setActiveTab("assessment");
    void queryClient.invalidateQueries({ queryKey: [...assessmentKeys, "student-list"] });
    message.info(`Giáo viên đã thông báo bắt đầu bài kiểm tra: ${activeAssessment.title}`);
  }, [activeAssessment, message, queryClient, teacherMode]);
  const setActiveAttempt = (active: boolean) => {
    setAttemptActive(active);
    onAttemptActiveChange?.(active);
  };
  const tabs: Array<{ id: LearningTab; label: string }> = [
    { id: "lesson", label: "Giảng bài" },
    { id: "whiteboard", label: "Bảng trắng" },
    { id: "assignments", label: "Bài tập" },
    { id: "assessment", label: "Kiểm tra" },
  ];

  const handleSelectTab = (tabId: LearningTab) => {
    setActiveTab(tabId);
    if (teacherMode && classroomRole === "HOST") {
      if (tabId === "whiteboard") {
        board.broadcastBoardMode("whiteboard");
      } else if (tabId === "lesson") {
        board.broadcastBoardMode(board.presentedContent ? "presenter" : "lesson");
      }
    }
  };

  const handlePresentMaterial = (material: SessionMaterial) => {
    setReturnTabAfterPresenter(activeTab);
    setMaterialsPopoverOpen(false);
    setActiveTab("lesson");
    board.setPresentedContent({
      kind: "material",
      id: material.id,
      title: material.title || material.fileName || "Tài liệu buổi học",
      attachmentIndex: 0,
      page: 1,
      zoom: 100,
      file: {
        fileName: material.fileName || material.title,
        mimeType: material.mimeType,
        downloadPath: material.downloadPath,
      },
    });
  };

  const handlePresentAssignment = (item: AssignmentItem) => {
    setReturnTabAfterPresenter("assignments");
    setActiveTab("lesson");
    const attachments = (item.attachments || []).map((att) => ({
      fileName: att.fileName,
      mimeType: att.mimeType,
      downloadPath: att.downloadPath,
    }));
    board.setPresentedContent({
      kind: "assignment",
      id: item.id,
      title: item.title,
      description: item.description || undefined,
      instructions: item.instructions || undefined,
      dueAt: item.dueAt,
      maxScore: item.maxScore,
      attachmentIndex: !item.description && !item.instructions && attachments.length > 0 ? 0 : -1,
      attachments,
      page: 1,
      zoom: 100,
    });
  };

  const materialsPopoverContent = (
    <div className="w-72 space-y-2">
      <div className="text-xs font-semibold text-slate-600">Chọn tài liệu buổi học để trình chiếu & vẽ trực tiếp</div>
      {materialsQuery.isPending ? (
        <div className="py-4 text-center"><Spin size="small" /></div>
      ) : (materialsQuery.data?.length ?? 0) === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Buổi học chưa có tài liệu. Bạn có thể tải lên ở tab Bài tập." />
      ) : (
        <div className="max-h-64 space-y-1.5 overflow-y-auto">
          {(materialsQuery.data || []).map((mat) => (
            <button
              key={mat.id}
              type="button"
              onClick={() => handlePresentMaterial(mat)}
              className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs hover:border-teal-500 hover:bg-teal-50"
            >
              <span className="shrink-0 text-base">{getFileIcon({ fileName: mat.fileName || mat.title, title: mat.title, mimeType: mat.mimeType })}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{mat.title || mat.fileName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const isPresentingInLesson = activeTab === "lesson" && Boolean(board.presentedContent);

  return (
    <LayoutContextProvider>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-950">
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-800 bg-slate-900 px-3 py-2">
        {tabs.map((tab) => (
          <Button
            key={tab.id}
            size="small"
            type={activeTab === tab.id ? "primary" : "text"}
            className={`shrink-0 ${activeTab === tab.id ? "bg-teal-700" : "text-slate-200"}`}
            onClick={() => handleSelectTab(tab.id)}
          >
            {tab.label}
          </Button>
        ))}

        {teacherMode && classroomRole === "HOST" && (
          <Popover
            content={materialsPopoverContent}
            trigger="click"
            placement="bottomLeft"
            open={materialsPopoverOpen}
            onOpenChange={(open) => {
              setMaterialsPopoverOpen(open);
              if (open) void materialsQuery.refetch();
            }}
          >
            <Button
              size="small"
              icon={<FundProjectionScreenOutlined />}
              className="ml-2 shrink-0 border-teal-600/60 bg-teal-950/60 text-teal-200 hover:border-teal-400 hover:text-white"
            >
              Trình chiếu tài liệu
            </Button>
          </Popover>
        )}

        {!teacherMode && board.presentedContent && activeTab !== "lesson" && !attemptActive && (
          <Button size="small" type="primary" className="ml-2 shrink-0 bg-teal-600" onClick={() => setActiveTab("lesson")}>
            Giáo viên đang trình chiếu: {board.presentedContent.title}
          </Button>
        )}
        {!teacherMode && board.activeSurface === "whiteboard" && activeTab !== "whiteboard" && !attemptActive && (
          <Button size="small" type="primary" className="ml-2 shrink-0 bg-teal-600" onClick={() => setActiveTab("whiteboard")}>
            Giáo viên đang dùng Bảng trắng
          </Button>
        )}
        {!teacherMode && activeAssessment && (
          <Button size="small" type="primary" className="ml-auto shrink-0 bg-amber-600" onClick={() => setActiveTab("assessment")}>
            Giáo viên thông báo kiểm tra: {activeAssessment.title}
          </Button>
        )}
        {!teacherMode && attemptActive && <Tag color="red" className="ml-auto shrink-0">Đang làm bài</Tag>}
      </div>

      {assessmentState.isError && activeTab === "assessment" && (
        <Alert className="m-3" type="error" showIcon title="Không tải được trạng thái bài kiểm tra trong buổi học." />
      )}

      {isPresentingInLesson ? (
        <ContentPresenterWorkspace
          board={board}
          classroomRole={classroomRole}
          teacherId={teacherId}
          onExit={() => setActiveTab(returnTabAfterPresenter)}
        />
      ) : activeTab === "lesson" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ScreenShareAnnotationOverlay board={board}>{renderTeaching}</ScreenShareAnnotationOverlay>
        </div>
      ) : activeTab === "whiteboard" ? (
        <WhiteboardWorkspace board={board} classroomRole={classroomRole} teacherId={teacherId} />
      ) : activeTab === "assignments" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-slate-950 p-2 sm:gap-3 sm:p-3 lg:flex-row">
          <main className="min-h-[240px] min-w-0 flex-1 space-y-5 overflow-auto rounded-2xl bg-white p-3 sm:p-4">
            {classId ? (
              teacherMode ? (
                <>
                  <TeacherAssignmentsTab
                    classId={classId}
                    classStatus="IN_PROGRESS"
                    sessions={[{ id: sessionId, title: "Buổi học trực tiếp", status: "IN_PROGRESS" }]}
                    sessionId={sessionId}
                    canManage
                    onPresentAssignment={handlePresentAssignment}
                  />
                  <div className="border-t border-slate-200 pt-4">
                    <div className="mb-2 text-sm font-bold text-slate-800">Tài liệu giảng dạy của buổi học</div>
                    <SessionMaterials sessionId={sessionId} canManage />
                  </div>
                </>
              ) : (
                <>
                  <StudentAssignmentsPanel classId={classId} sessionId={sessionId} />
                  <div className="border-t border-slate-200 pt-4">
                    <div className="mb-2 text-sm font-bold text-slate-800">Tài liệu buổi học</div>
                    <SessionMaterials sessionId={sessionId} />
                  </div>
                </>
              )
            ) : (
              <Alert type="warning" showIcon title="Không tải được thông tin lớp học để xem bài tập." />
            )}
          </main>
          <ClassroomMediaRail role={classroomRole} teacherId={teacherId} enableChat />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-slate-950 p-2 sm:gap-3 sm:p-3 lg:flex-row">
          <main className="min-h-[240px] min-w-0 flex-1 overflow-auto rounded-2xl bg-white p-3 sm:p-4">
            {teacherMode ? (
              <TeacherAssessmentWorkspace
                classId={classId}
                sessionId={sessionId}
                assessments={state?.assessments || []}
                activeAssessment={activeAssessment}
                roster={state?.roster || []}
                startingId={announce.isPending ? announce.variables : undefined}
                onAnnounce={(id) => announce.mutate(id)}
              />
            ) : (
              <div className="space-y-3">
                {assessmentState.isPending ? <Card loading /> : activeAssessment ? (
                  <Alert
                    type="info"
                    showIcon
                    title={`Giáo viên đã thông báo bắt đầu: ${activeAssessment.title}`}
                    description={`Thời gian mở: ${formatWindow(activeAssessment)}. Mỗi lượt làm tuân thủ thời gian và số lượt đã cấu hình.`}
                  />
                ) : (
                  <Alert type="info" showIcon title="Giáo viên chưa thông báo bài kiểm tra trong buổi học này." />
                )}
                <StudentAssessmentsPanel
                  classId={classId}
                  sessionId={sessionId}
                  title="Bài kiểm tra của buổi học"
                  classroomMode
                  classroomMedia={<ClassroomMediaRail role={classroomRole} teacherId={teacherId} />}
                  onAttemptActiveChange={setActiveAttempt}
                  onClassroomSubmitted={() => {
                    setActiveAttempt(false);
                    setActiveTab("lesson");
                    onClassroomSubmitted?.();
                  }}
                />
              </div>
            )}
          </main>
          {!(activeTab === "assessment" && !teacherMode && attemptActive) && (
            <ClassroomMediaRail role={classroomRole} teacherId={teacherId} />
          )}
        </div>
      )}
      </div>
    </LayoutContextProvider>
  );
}

function TeacherAssessmentWorkspace({
  classId,
  sessionId,
  assessments,
  activeAssessment,
  roster,
  startingId,
  onAnnounce,
}: {
  classId?: string;
  sessionId: string;
  assessments: ClassroomAssessmentItem[];
  activeAssessment: ClassroomAssessmentItem | null;
  roster: NonNullable<Awaited<ReturnType<typeof sessionService.getClassroomAssessment>>["roster"]>;
  startingId?: string;
  onAnnounce: (assessmentId: string) => void;
}) {
  return (
    <div className="space-y-4">
      <section className="space-y-3">
        {classId ? (
          <TeacherAssessmentsTab
            classId={classId}
            classStatus="IN_PROGRESS"
            sessions={[{ id: sessionId, title: "Buổi học trực tiếp", status: "IN_PROGRESS" }]}
            sessionId={sessionId}
            canManage
            classroomMode
            classroomAssessments={assessments}
            activeClassroomAssessmentId={activeAssessment?.id ?? null}
            announcingAssessmentId={startingId}
            onAnnounceClassroomAssessment={onAnnounce}
          />
        ) : (
          <Alert type="warning" showIcon title="Không tải được thông tin lớp học để tạo bài kiểm tra." />
        )}
      </section>

      {activeAssessment && (
        <section className="space-y-3 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="m-0 text-base font-semibold text-slate-900">Giám sát: {activeAssessment.title}</h3>
              <p className="mb-0 mt-1 text-xs text-slate-500">Tiến độ lấy từ Backend; trạng thái kết nối lấy từ participant LiveKit.</p>
            </div>
            <Tag color="processing">{roster.filter((row) => row.status === "IN_PROGRESS").length} đang làm</Tag>
          </div>
          <ClassroomAssessmentMonitor roster={roster} />
        </section>
      )}

    </div>
  );
}
