import { useMemo } from "react";
import { Alert, Breadcrumb, Button, Card, Skeleton, Tag, Typography } from "antd";
import {
  ArrowLeftOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ROUTES } from "../../routes/routePaths";
import { useAuthStore } from "../../stores/auth.store";
import { classDiscoveryService } from "../../services/classDiscovery.service";
import type { ClassDiscoveryItem, SessionEntity } from "../../types/classDiscovery";
import { formatSessionTimeRange, isSessionOverdueNotHosted } from "../../api/sessionAdapters";
import { useNow } from "../../hooks/useNow";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, familyKeys } from "./familyApi";
import SessionMaterials from "../../components/common/SessionMaterials";
import SessionLearningPanel from "../learning/SessionLearningPanel";
import SessionTabs from "../learning/SessionTabs";
import ParentAssignmentsSection from "../learning/ParentAssignmentsSection";
import ParentAssessmentsSection from "../learning/ParentAssessmentsSection";
import ParentEvaluationsSection from "../learning/ParentEvaluationsSection";
import { learningApi } from "../learning/learningApi";
import { ATTENDANCE_STATUS_LABELS, type AttendanceStatus } from "../../types/session";
import { formatSessionHeading } from "../teacher/classes/detail/sessionListHelpers";

const { Title, Text } = Typography;

const SESSION_DETAIL_TABS = new Set([
  "content",
  "materials",
  "assignments",
  "assessments",
  "attendance",
  "evaluation",
]);

export default function ParentSessionDetailPage() {
  const { studentId = "", classId = "", sessionId = "" } = useParams<{
    studentId: string;
    classId: string;
    sessionId: string;
  }>();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const viewerId = useAuthStore((state) => state.user?.userId);
  const now = useNow(30_000);

  const rawTab = params.get("tab");
  const activeTab = rawTab && SESSION_DETAIL_TABS.has(rawTab) ? rawTab : "content";

  const childOverviewQuery = useQuery({
    queryKey: [...familyKeys, viewerId, "child", studentId],
    queryFn: () => familyApi.child(studentId),
    enabled: Boolean(studentId),
    retry: false,
  });

  const classQuery = useQuery<ClassDiscoveryItem | null>({
    queryKey: ["parent-class-detail", classId],
    queryFn: () => classDiscoveryService.fetchClassById(classId),
    enabled: Boolean(classId),
    retry: false,
  });

  const sessionsQuery = useQuery<SessionEntity[]>({
    queryKey: ["parent-class-sessions", classId],
    queryFn: () => classDiscoveryService.fetchSessionsByClassId(classId),
    enabled: Boolean(classId && childOverviewQuery.isSuccess),
    retry: false,
  });

  const lessonAttendanceQuery = useQuery({
    queryKey: ["parent-session-attendance", viewerId, studentId, sessionId],
    queryFn: () => learningApi.session(sessionId, studentId),
    enabled: Boolean(sessionId && studentId && activeTab === "attendance"),
    retry: false,
  });

  const sortedSessions = useMemo(() => {
    const raw = sessionsQuery.data ?? [];
    return [...raw]
      .sort((a, b) => new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime())
      .map((s, idx) => ({ ...s, sessionNumber: idx + 1 }));
  }, [sessionsQuery.data]);

  const session = sortedSessions.find((s) => s._id === sessionId);
  const backToClassUrl = `${ROUTES.PARENT.CHILD_CLASS_DETAIL
    .replace(":studentId", encodeURIComponent(studentId))
    .replace(":classId", encodeURIComponent(classId))}?tab=classes`;

  if (childOverviewQuery.isPending || classQuery.isPending || sessionsQuery.isPending) {
    return (
      <div className="max-w-6xl mx-auto py-6">
        <Skeleton active paragraph={{ rows: 10 }} />
      </div>
    );
  }

  if (childOverviewQuery.isError) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không có quyền truy cập thông tin học sinh này"
        description={getFriendlyErrorMessage(
          childOverviewQuery.error,
          "Liên kết gia đình có thể đã bị thu hồi hoặc không tồn tại."
        )}
      />
    );
  }

  const childSummaryClass = childOverviewQuery.data.classes.find((c) => c._id === classId);
  const cls = classQuery.data;
  const className = cls?.className || childSummaryClass?.className || "Chi tiết lớp học";

  if (!session) {
    return (
      <div className="max-w-4xl mx-auto py-10">
        <Alert
          type="error"
          showIcon
          message="Không tìm thấy buổi học"
          description="Buổi học không thuộc lớp này hoặc không tồn tại."
          action={
            <Link to={backToClassUrl}>
              <Button type="primary">Quay lại lớp học của con</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const heading = formatSessionHeading(session.sessionNumber, session.title);
  const timing = formatSessionTimeRange(session.startDatetime, session.endDatetime);
  const overdueNotHosted = isSessionOverdueNotHosted(session, now);
  const lessonAttendance = lessonAttendanceQuery.data;

  return (
    <div className="max-w-6xl mx-auto space-y-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Breadcrumb
          items={[
            {
              title: (
                <Link to={ROUTES.PARENT.CHILD.replace(":studentId", encodeURIComponent(studentId))}>
                  Lớp học của con
                </Link>
              ),
            },
            { title: <Link to={backToClassUrl}>{className}</Link> },
            { title: `Buổi ${session.sessionNumber}` },
          ]}
        />
        <div className="flex items-center gap-2">
          <Tag color="teal" className="!m-0">Chế độ theo dõi (Chỉ đọc)</Tag>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(backToClassUrl)} className="rounded-lg">
            Quay lại danh sách buổi học
          </Button>
        </div>
      </div>

      <Card className="rounded-2xl border-teal-100 shadow-2xs bg-white" styles={{ body: { padding: "16px 20px" } }}>
        <div className="min-w-0 space-y-1.5">
          <Text className="text-xs font-semibold uppercase tracking-wide text-teal-700 block">
            {className}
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
          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-600 pt-1">
            {cls?.teacherName && (
              <span className="inline-flex items-center gap-1.5">
                <UserOutlined className="text-teal-600" />
                {cls.teacherName}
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
              {
                key: "content",
                label: "Nội dung",
                children: <SessionLearningPanel sessionId={session._id} studentId={studentId} />,
              },
              {
                key: "materials",
                label: "Tài liệu",
                children: <SessionMaterials sessionId={session._id} studentId={studentId} />,
              },
              {
                key: "assignments",
                label: "Bài tập",
                children: (
                  <ParentAssignmentsSection studentId={studentId} classId={classId} sessionId={session._id} />
                ),
              },
              {
                key: "assessments",
                label: "Kiểm tra",
                children: (
                  <ParentAssessmentsSection studentId={studentId} classId={classId} sessionId={session._id} />
                ),
              },
              {
                key: "attendance",
                label: "Điểm danh",
                children: lessonAttendanceQuery.isPending ? (
                  <Card loading size="small" />
                ) : lessonAttendance ? (
                  <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <div className="text-sm font-semibold text-slate-800">Điểm danh của con trong buổi học</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag color="cyan">
                        {lessonAttendance.attendance
                          ? ATTENDANCE_STATUS_LABELS[lessonAttendance.attendance as AttendanceStatus] ||
                            lessonAttendance.attendance
                          : lessonAttendance.status === "SCHEDULED"
                            ? "Buổi học chưa diễn ra"
                            : "Chưa có dữ liệu điểm danh"}
                      </Tag>
                    </div>
                  </div>
                ) : (
                  <Alert type="info" showIcon title="Chưa có dữ liệu điểm danh cho buổi học này." />
                ),
              },
              {
                key: "evaluation",
                label: "Đánh giá",
                children: (
                  <ParentEvaluationsSection studentId={studentId} classId={classId} sessionId={session._id} />
                ),
              },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
