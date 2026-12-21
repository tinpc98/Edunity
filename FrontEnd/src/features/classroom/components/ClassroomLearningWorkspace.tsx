import { useEffect, useRef, useState } from "react";
import { LayoutContextProvider } from "@livekit/components-react";
import { Alert, App as AntdApp, Button, Card, Tag } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { assessmentKeys } from "../../learning/assessmentApi";
import TeacherAssessmentsTab from "../../learning/TeacherAssessmentsTab";
import { StudentAssessmentsPanel } from "../../learning/StudentAssessmentsPanel";
import { sessionKeys, sessionService } from "../../../services/session.service";
import type { ClassroomAssessmentItem, ClassroomRole } from "../../../types/session";
import ClassroomAssessmentMonitor from "./ClassroomAssessmentMonitor";
import ClassroomMediaRail from "./ClassroomMediaRail";

type LearningTab = "lesson" | "assessment";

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
  const [attemptActive, setAttemptActive] = useState(false);
  const lastAnnouncementRef = useRef<string | null>(null);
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
    { id: "assessment", label: "Kiểm tra" },
  ];

  return (
    <LayoutContextProvider>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-950">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-slate-800 bg-slate-900 px-3 py-2">
        {tabs.map((tab) => (
          <Button
            key={tab.id}
            size="small"
            type={activeTab === tab.id ? "primary" : "text"}
            className={activeTab === tab.id ? "bg-teal-700" : "text-slate-200"}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </Button>
        ))}
        {!teacherMode && activeAssessment && (
          <Button size="small" type="primary" className="ml-auto min-w-0 max-w-full bg-amber-600" onClick={() => setActiveTab("assessment")}>
            <span className="truncate">Giáo viên thông báo kiểm tra: {activeAssessment.title}</span>
          </Button>
        )}
        {!teacherMode && attemptActive && <Tag color="red" className="ml-auto">Đang làm bài</Tag>}
      </div>

      {assessmentState.isError && activeTab !== "lesson" && (
        <Alert className="m-3" type="error" showIcon title="Không tải được trạng thái bài kiểm tra trong buổi học." />
      )}

      {activeTab === "lesson" ? (
        <div className="min-h-0 flex-1 overflow-hidden">{renderTeaching}</div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto bg-slate-950 p-3 lg:flex-row">
          <main className="min-h-48 min-w-0 flex-1 overflow-auto rounded-2xl bg-white p-3 sm:p-4 lg:min-h-0">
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
