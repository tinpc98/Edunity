import { useMemo } from "react";
import { Alert, App as AntdApp, Breadcrumb, Button, Card, Skeleton, Tag, Typography } from "antd";
import {
  ArrowLeftOutlined,
  CalendarOutlined,
  CaretRightOutlined,
  ClockCircleOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ROUTES } from "../../../routes/routePaths";
import { useAuthStore } from "../../../stores/auth.store";
import { enrollmentKeys, enrollmentService } from "../../../services/enrollment.service";
import { classDiscoveryService } from "../../../services/classDiscovery.service";
import { sessionKeys, sessionService } from "../../../services/session.service";
import type { ClassDiscoveryItem, SessionEntity } from "../../../types/classDiscovery";
import { ATTENDANCE_CORRECTION_STATUS_LABELS, ATTENDANCE_STATUS_LABELS } from "../../../types/session";
import { formatSessionTimeRange, isSessionOverdueNotHosted } from "../../../api/sessionAdapters";
import { isSessionLive } from "../../../utils/sessionLive";
import { useNow } from "../../../hooks/useNow";
import SessionMaterials from "../../../components/common/SessionMaterials";
import SessionLearningPanel from "../../learning/SessionLearningPanel";
import SessionTabs from "../../learning/SessionTabs";
import { StudentAssignmentsPanel } from "../../learning/StudentAssignmentsPanel";
import { StudentAssessmentsPanel } from "../../learning/StudentAssessmentsPanel";
import StudentSessionEvaluationCard from "../../learning/StudentSessionEvaluationCard";
import { formatSessionHeading } from "../../teacher/classes/detail/sessionListHelpers";

const { Title, Text } = Typography;

const SESSION_DETAIL_TABS = new Set([
  "content",
  "materials",
  "assignments",
  "assessments",
  "attendance",
  "evaluation",
]);

export default function StudentSessionDetailPage() {
  const { classId, sessionId } = useParams<{ classId: string; sessionId: string }>();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user } = useAuthStore();
  const { message } = AntdApp.useApp();
  const now = useNow(30_000);

  const rawTab = params.get("tab");
  const activeTab = rawTab && SESSION_DETAIL_TABS.has(rawTab) ? rawTab : "content";

  const { data: enrollmentsData, isLoading: isLoadingEnrollments } = useQuery({
    queryKey: enrollmentKeys.myList(1, 100),
    queryFn: () => enrollmentService.getMyEnrollments(1, 100, "class"),
    enabled: Boolean(user?.userId && user?.role === "STUDENT"),
  });
  const enrollments = useMemo(() => enrollmentsData?.items || [], [enrollmentsData]);

  const { data: classItem, isLoading: isLoadingClass, isError: isClassError } = useQuery<ClassDiscoveryItem | null>({
    queryKey: ["classDetail", classId],
    queryFn: () => (classId ? classDiscoveryService.fetchClassById(classId) : null),
    enabled: Boolean(classId),
  });

  const version = classItem?.scheduleVersion ?? 0;
  const classEnrollments = enrollments.filter(
    (e) => e.classId === classId && (e.enrollmentStatus === "CONFIRMED" || e.enrollmentStatus === "COMPLETED")
  );
  const hasAccess = classEnrollments.some((e) => version === 0 || e.scheduleVersion === version);

  const { data: rawSessions, isLoading: isLoadingSessions, isError: isSessionsError } = useQuery<SessionEntity[]>({
    queryKey: ["classSessions", classId],
    queryFn: () => (classId ? classDiscoveryService.fetchSessionsByClassId(classId) : []),
    enabled: Boolean(classId && hasAccess),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  const sortedSessions = useMemo(() => {
    if (!rawSessions || rawSessions.length === 0) return [];
    return [...rawSessions]
      .sort((a, b) => new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime())
      .map((s, idx) => ({ ...s, sessionNumber: idx + 1 }));
  }, [rawSessions]);

  const session = sortedSessions.find((s) => s._id === sessionId);
  const ended = session?.status === "COMPLETED" || session?.roomState === "ENDED";

  const attendance = useQuery({
    queryKey: [...sessionKeys.myAttendance(session?._id), user?.userId],
    queryFn: () => sessionService.getMyAttendance(session!._id),
    enabled: Boolean(session && ended && activeTab === "attendance"),
  });

  const handleWatchRecording = async () => {
    if (!session) return;
    const hide = message.loading("Đang mở bản ghi...", 0);
    try {
      const recording = await sessionService.getSessionRecording(session._id);
      if (recording.status === "AVAILABLE" && recording.playbackUrl) {
        window.open(recording.playbackUrl, "_blank", "noopener,noreferrer");
      } else if (recording.status === "FAILED") {
        message.error("Bản ghi của buổi học này bị lỗi và không thể phát.");
      } else {
        message.info("Bản ghi đang được xử lý, vui lòng quay lại sau.");
      }
    } catch (err) {
      message.error((err as Error)?.message || "Không thể mở bản ghi buổi học.");
    } finally {
      hide();
    }
  };

  if (isLoadingEnrollments || isLoadingClass || (hasAccess && isLoadingSessions)) {
    return (
      <div className="max-w-6xl mx-auto py-6">
        <Skeleton active paragraph={{ rows: 10 }} />
      </div>
    );
  }

  if (isClassError || isSessionsError || !classItem) {
    return (
      <div className="max-w-4xl mx-auto py-10">
        <Alert
          type="error"
          showIcon
          message="Không tìm thấy lớp học"
          description="Lớp học không tồn tại hoặc bạn không có quyền truy cập."
          action={
            <Link to={ROUTES.STUDENT.HOME}>
              <Button type="primary">Quay lại Học tập của tôi</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (!hasAccess || !session) {
    return (
      <div className="max-w-4xl mx-auto py-10">
        <Alert
          type="error"
          showIcon
          message="Không tìm thấy buổi học"
          description={
            hasAccess
              ? "Buổi học không thuộc lớp này hoặc không tồn tại."
              : "Bạn cần ghi danh hợp lệ vào lớp học để xem chi tiết buổi học."
          }
          action={
            <Link to={`/student/classes/${classItem.id}?tab=classes`}>
              <Button type="primary">Quay lại lớp học</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const heading = formatSessionHeading(session.sessionNumber, session.title);
  const timing = formatSessionTimeRange(session.startDatetime, session.endDatetime);
  const overdueNotHosted = isSessionOverdueNotHosted(session, now);
  const canEnterLive = hasAccess && isSessionLive(session);
  const isRecordingAvailable = Boolean(session.recording && session.recording.status === "AVAILABLE");

  return (
    <div className="max-w-6xl mx-auto space-y-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Breadcrumb
          items={[
            { title: <Link to={ROUTES.STUDENT.HOME}>Học tập của tôi</Link> },
            { title: <Link to={`/student/classes/${classItem.id}?tab=classes`}>{classItem.className}</Link> },
            { title: `Buổi ${session.sessionNumber}` },
          ]}
        />
        <Button
          icon={<ArrowLeftOutlined />}
          onClick={() => navigate(`/student/classes/${classItem.id}?tab=classes`)}
          className="rounded-lg"
        >
          Quay lại danh sách buổi học
        </Button>
      </div>

      <Card className="rounded-2xl border-teal-100 shadow-2xs bg-white" styles={{ body: { padding: "16px 20px" } }}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <Text className="text-xs font-semibold uppercase tracking-wide text-teal-700 block mb-1">
              {classItem.className}
            </Text>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800 border border-teal-100">
                Buổi {session.sessionNumber}
              </span>
              {heading && (
                <Title level={3} className="!m-0 !text-lg sm:!text-xl text-slate-900 break-words">
                  {heading}
                </Title>
              )}
              <Tag
                className="!m-0"
                color={
                  session.status === "COMPLETED"
                    ? "green"
                    : session.status === "IN_PROGRESS"
                      ? "processing"
                      : session.status === "CANCELLED"
                        ? "red"
                        : overdueNotHosted
                          ? "volcano"
                          : "default"
                }
              >
                {session.status === "COMPLETED"
                  ? "Hoàn thành"
                  : session.status === "IN_PROGRESS"
                    ? "Đang diễn ra"
                    : session.status === "CANCELLED"
                      ? "Đã hủy"
                      : overdueNotHosted
                        ? "Quá giờ — chưa tổ chức"
                        : "Sắp diễn ra"}
              </Tag>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-600">
              {classItem.teacherName && (
                <span className="inline-flex items-center gap-1.5">
                  <UserOutlined className="text-teal-600" />
                  {classItem.teacherName}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <CalendarOutlined className="text-teal-600" />
                {session.startDatetime ? new Date(session.startDatetime).toLocaleDateString("vi-VN") : "Chưa có lịch"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ClockCircleOutlined className="text-teal-600" />
                {timing}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canEnterLive && (
              <Link
                to={`/classroom/${session._id}`}
                className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 hover:text-white transition-colors"
              >
                Vào lớp học
              </Link>
            )}
            {isRecordingAvailable && (
              <Button
                icon={<CaretRightOutlined />}
                onClick={handleWatchRecording}
                className="rounded-lg border-teal-200 text-teal-800"
              >
                Xem bản ghi
              </Button>
            )}
          </div>
        </div>
      </Card>

      {session.status === "CANCELLED" ? (
        <Alert type="info" showIcon title="Buổi học này đã bị hủy." />
      ) : (
        <Card className="rounded-2xl border-teal-100 shadow-2xs bg-white" styles={{ body: { padding: "12px 20px 20px" } }}>
          <SessionTabs
            activeKey={activeTab}
            onChange={(key) => {
              const next = new URLSearchParams(params);
              next.set("tab", key);
              setParams(next, { replace: true });
            }}
            items={[
              { key: "content", label: "Nội dung", children: <SessionLearningPanel sessionId={session._id} /> },
              { key: "materials", label: "Tài liệu", children: <SessionMaterials sessionId={session._id} /> },
              {
                key: "assignments",
                label: "Bài tập",
                children: <StudentAssignmentsPanel classId={classItem.id} sessionId={session._id} />,
              },
              {
                key: "assessments",
                label: "Kiểm tra",
                children: (
                  <StudentAssessmentsPanel
                    classId={classItem.id}
                    sessionId={session._id}
                    title="Bài kiểm tra buổi học"
                  />
                ),
              },
              {
                key: "attendance",
                label: "Điểm danh",
                children: ended ? (
                  <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <div className="text-sm font-semibold text-slate-800">Điểm danh của bạn</div>
                    {attendance.isLoading && <span className="text-sm text-slate-500">Đang tải kết quả điểm danh…</span>}
                    {attendance.isError && (
                      <Alert
                        type="error"
                        showIcon
                        title="Không thể tải điểm danh."
                        action={
                          <Button size="small" onClick={() => attendance.refetch()}>
                            Thử lại
                          </Button>
                        }
                      />
                    )}
                    {attendance.isSuccess && !attendance.data && (
                      <span className="text-sm text-slate-500">Chưa có kết quả điểm danh.</span>
                    )}
                    {attendance.data && (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Tag color="cyan">{ATTENDANCE_STATUS_LABELS[attendance.data.attendanceStatus]}</Tag>
                        {attendance.data.correction && (
                          <Tag>{ATTENDANCE_CORRECTION_STATUS_LABELS[attendance.data.correction.status]}</Tag>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <Alert type="info" showIcon title="Điểm danh cá nhân hiển thị sau khi buổi học kết thúc." />
                ),
              },
              {
                key: "evaluation",
                label: "Đánh giá",
                children: ended ? (
                  <StudentSessionEvaluationCard sessionId={session._id} />
                ) : (
                  <Alert type="info" showIcon title="Đánh giá của giáo viên hiển thị sau khi buổi học kết thúc và được công bố." />
                ),
              },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
