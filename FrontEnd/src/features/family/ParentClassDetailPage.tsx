import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, Card, Empty, Skeleton, Tabs, Tag } from "antd";
import {
  ArrowLeftOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  DownOutlined,
  RightOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { formatScheduleEntries } from "../../api/classAdapters";
import { isSessionOverdueNotHosted } from "../../api/sessionAdapters";
import { useNow } from "../../hooks/useNow";
import { classDiscoveryService } from "../../services/classDiscovery.service";
import type { ClassDiscoveryItem, SessionEntity } from "../../types/classDiscovery";
import { learningApi, learningKeys } from "../learning/learningApi";
import ParentAssignmentsSection from "../learning/ParentAssignmentsSection";
import ParentAssessmentsSection from "../learning/ParentAssessmentsSection";
import ParentClassGradebookCard from "../learning/ParentClassGradebookCard";
import FinalReviewReportCard from "../learning/FinalReviewReportCard";
import ParentEvaluationsSection from "../learning/ParentEvaluationsSection";
import { gradebookApi, gradebookKeys } from "../learning/gradebookApi";
import { progressApi } from "../learning/progressApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, familyKeys } from "./familyApi";
import { formatSessionHeading, partitionSessionEntities } from "../teacher/classes/detail/sessionListHelpers";
import ReviewAction from "../reviews/components/ReviewAction";

const TAB_KEYS = ["classes", "assignments", "assessments", "gradebook", "attendance", "evaluations", "final-review", "progress"] as const;

function formatDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("vi-VN");
}

function formatTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export default function ParentClassDetailPage() {
  const { studentId = "", classId = "" } = useParams<{ studentId: string; classId: string }>();
  const [params, setParams] = useSearchParams();
  const viewerId = useAuthStore((state) => state.user?.userId);
  const [historyExpanded, setHistoryExpanded] = useState<boolean | null>(null);
  const now = useNow(30_000);

  const rawTab = params.get("tab");
  const activeTab = rawTab && (TAB_KEYS as readonly string[]).includes(rawTab) ? rawTab : "classes";
  const handleTabChange = (key: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("tab", key);
      return next;
    }, { replace: true });
  };

  // Verify parent link & child access via backend endpoint
  const childOverviewQuery = useQuery({
    queryKey: [...familyKeys, viewerId, "child", studentId],
    queryFn: () => familyApi.child(studentId),
    enabled: Boolean(studentId),
    retry: false,
    refetchInterval: 10_000,
  });

  const classQuery = useQuery<ClassDiscoveryItem | null>({
    queryKey: ["parentClassDetail", viewerId, studentId, classId],
    queryFn: () => classDiscoveryService.fetchClassById(classId),
    enabled: Boolean(classId && childOverviewQuery.isSuccess),
    retry: false,
  });

  const sessionsQuery = useQuery<SessionEntity[]>({
    queryKey: ["parentClassSessions", viewerId, studentId, classId],
    queryFn: () => classDiscoveryService.fetchSessionsByClassId(classId),
    enabled: Boolean(classId && childOverviewQuery.isSuccess),
    retry: false,
  });

  const sortedSessions = useMemo(() => {
    const raw = sessionsQuery.data ?? [];
    return [...raw]
      .sort((a, b) => new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime())
      .map((s, idx) => ({ ...s, sessionNumber: idx + 1 }));
  }, [sessionsQuery.data]);

  const sessionSummariesQuery = useQuery({
    queryKey: [...learningKeys, "parent-session-summaries", viewerId, studentId, classId],
    queryFn: () => learningApi.sessionSummaries(classId, studentId),
    enabled: Boolean(classId && studentId && childOverviewQuery.isSuccess && activeTab === "classes"),
    retry: false,
  });

  const summariesById = useMemo(
    () => new Map((sessionSummariesQuery.data?.sessions ?? []).map((s) => [s.id, s])),
    [sessionSummariesQuery.data?.sessions]
  );

  const { upcoming: upcomingSessions, history: historySessions, nearestUpcomingId } = useMemo(
    () => partitionSessionEntities(sortedSessions, now),
    [sortedSessions, now]
  );
  const showHistory = historyExpanded ?? (upcomingSessions.length === 0 || historySessions.length <= 3);

  const validSessions = sortedSessions.filter((s) => s.status !== "CANCELLED");
  const completedCount = validSessions.filter((s) => s.status === "COMPLETED").length;
  const progressPercent = validSessions.length > 0 ? Math.round((completedCount / validSessions.length) * 100) : 0;

  if (childOverviewQuery.isPending || classQuery.isPending) {
    return (
      <div className="max-w-6xl mx-auto space-y-4">
        <Skeleton active paragraph={{ rows: 3 }} />
      </div>
    );
  }

  if (childOverviewQuery.isError) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không có quyền truy cập thông tin học sinh này"
        description={getFriendlyErrorMessage(childOverviewQuery.error, "Liên kết gia đình có thể đã bị thu hồi hoặc không tồn tại.")}
      />
    );
  }

  const childSummaryClass = childOverviewQuery.data.classes.find((c) => c._id === classId);
  const cls = classQuery.data;
  const className = cls?.className || childSummaryClass?.className || "Chi tiết lớp học";

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <Link
          to={ROUTES.PARENT.CHILD.replace(":studentId", encodeURIComponent(studentId))}
          className="inline-flex items-center gap-1.5 font-medium text-teal-700 hover:text-teal-800"
        >
          <ArrowLeftOutlined /> Quay lại lớp học của con
        </Link>
        <Tag color="teal" className="!m-0">Chế độ theo dõi (Chỉ đọc)</Tag>
      </div>

      {/* Header Summary Card */}
      <div className="bg-white rounded-2xl border border-teal-100 p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="min-w-0 flex-1 space-y-1.5">
          {cls?.courseTitle && (
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-600 block">{cls.courseTitle}</span>
          )}
          <h1 className="m-0 text-xl sm:text-2xl font-bold text-slate-900 truncate">{className}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            {cls?.teacherName && (
              <span className="inline-flex items-center gap-1">
                <UserOutlined /> {cls.teacherName}
              </span>
            )}
            {cls?.startDate && (
              <span className="inline-flex items-center gap-1">
                <CalendarOutlined /> {cls.startDate} – {cls.formattedEndDate || "Đang cập nhật"}
              </span>
            )}
            {cls?.schedule && (
              <span className="inline-flex items-center gap-1">
                <ClockCircleOutlined /> {formatScheduleEntries(cls.schedule).join(", ") || "Lịch học đang cập nhật"}
              </span>
            )}
          </div>
        </div>

        <div className="bg-teal-50/70 border border-teal-100 rounded-2xl p-4 sm:w-60 shrink-0">
          <div className="text-xs font-semibold text-slate-500 mb-1">Tiến độ lớp học</div>
          <div className="text-sm font-bold text-slate-900">
            {completedCount}/{validSessions.length} buổi ({progressPercent}%)
          </div>
          <div className="h-1.5 w-full bg-teal-100 rounded-full overflow-hidden mt-2">
            <div className="h-full bg-teal-600 rounded-full" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      </div>

      {cls?.status === "COMPLETED" && (
        <ReviewAction classId={classId} className={className} studentId={studentId} eligible />
      )}

      {/* 7 Read-only Tabs */}
      <Tabs
        activeKey={activeTab}
        onChange={handleTabChange}
        className="font-medium"
        items={[
          {
            key: "classes",
            label: `Lớp học (${sortedSessions.length})`,
            children: sortedSessions.length === 0 ? (
              <Card className="rounded-2xl border-teal-100">
                <Empty description="Chưa có buổi học nào được tạo." />
              </Card>
            ) : (
              <div className="space-y-5 pt-2">
                {(() => {
                  const renderParentSessionCard = (session: SessionEntity, sessionNumber: number) => {
                    const isCompleted = session.status === "COMPLETED";
                    const isInProgress = session.status === "IN_PROGRESS";
                    const isCancelled = session.status === "CANCELLED";
                    const overdueNotHosted = isSessionOverdueNotHosted(session, now);
                    const isNearest = session._id === nearestUpcomingId;
                    const heading = formatSessionHeading(sessionNumber, session.title);
                    const summary = summariesById.get(session._id);
                    const detailHref = `/parent/children/${encodeURIComponent(studentId)}/classes/${encodeURIComponent(classId)}/sessions/${session._id}`;

                    return (
                      <Card
                        key={session._id}
                        size="small"
                        className={`rounded-2xl shadow-2xs transition-colors ${
                          isInProgress
                            ? "border-teal-400 bg-teal-50/30"
                            : isNearest
                              ? "border-teal-300 bg-teal-50/15"
                              : "border-teal-100 bg-white"
                        }`}
                        styles={{ body: { padding: "14px 16px" } }}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="rounded-md bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800 border border-teal-100">
                                Buổi {sessionNumber}
                              </span>
                              {heading && (
                                <span className="font-semibold text-slate-900 text-sm sm:text-[15px] break-words">
                                  {heading}
                                </span>
                              )}
                              <Tag
                                className="!m-0"
                                color={
                                  isCompleted
                                    ? "green"
                                    : isInProgress
                                      ? "processing"
                                      : isCancelled
                                        ? "red"
                                        : overdueNotHosted
                                          ? "volcano"
                                          : "default"
                                }
                              >
                                {isCompleted
                                  ? "Hoàn thành"
                                  : isInProgress
                                    ? "Đang diễn ra"
                                    : isCancelled
                                      ? "Đã hủy"
                                      : overdueNotHosted
                                        ? "Quá giờ — chưa tổ chức"
                                        : "Sắp diễn ra"}
                              </Tag>
                              {isNearest && !isInProgress && (
                                <Tag className="!m-0 border-teal-200 bg-teal-50 text-teal-700">Buổi gần nhất</Tag>
                              )}
                            </div>
                            <div className="text-xs sm:text-sm text-slate-600 mt-1">
                              {formatDate(session.startDatetime)} · {formatTime(session.startDatetime)}–{formatTime(session.endDatetime)}
                            </div>
                          </div>
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Tag className="!m-0 border-teal-100 bg-teal-50/50 text-teal-800">
                              {summary?.materialsCount ?? 0} tài liệu
                            </Tag>
                            <Tag className="!m-0 border-slate-200 bg-slate-50 text-slate-700">
                              {summary?.assignmentsCount ?? 0} bài tập
                            </Tag>
                            <Tag className="!m-0 border-slate-200 bg-slate-50 text-slate-700">
                              {summary?.assessmentsCount ?? 0} bài kiểm tra
                            </Tag>
                          </div>
                          <Link
                            to={detailHref}
                            className="inline-flex items-center rounded-lg border border-teal-200 bg-white px-3 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50 transition-colors"
                          >
                            Xem chi tiết
                          </Link>
                        </div>
                      </Card>
                    );
                  };

                  return (
                    <>
                      <div className="flex flex-col gap-3">
                        <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                          Buổi học hiện tại và sắp tới ({upcomingSessions.length})
                        </div>
                        {upcomingSessions.length === 0 ? (
                          <Card size="small" className="rounded-2xl border-dashed border-slate-200 bg-slate-50/50 text-center py-4">
                            <span className="text-sm text-slate-500">Không còn buổi học nào sắp diễn ra.</span>
                          </Card>
                        ) : (
                          <div className="flex flex-col gap-3">
                            {upcomingSessions.map(({ session, sessionNumber }) =>
                              renderParentSessionCard(session, sessionNumber)
                            )}
                          </div>
                        )}
                      </div>

                      {historySessions.length > 0 && (
                        <div className="flex flex-col gap-3">
                          <button
                            type="button"
                            onClick={() => setHistoryExpanded(!showHistory)}
                            aria-expanded={showHistory}
                            className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-left hover:bg-slate-100/80 transition-colors cursor-pointer"
                          >
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                              Lịch sử buổi học ({historySessions.length})
                            </span>
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700">
                              {showHistory ? (
                                <>Thu gọn <DownOutlined /></>
                              ) : (
                                <>Mở rộng <RightOutlined /></>
                              )}
                            </span>
                          </button>
                          {showHistory && (
                            <div className="flex flex-col gap-3">
                              {historySessions.map(({ session, sessionNumber }) =>
                                renderParentSessionCard(session, sessionNumber)
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            ),
          },
          {
            key: "assignments",
            label: "Bài tập",
            children: (
              <div className="pt-2">
                <ParentAssignmentsSection studentId={studentId} classId={classId} />
              </div>
            ),
          },
          {
            key: "assessments",
            label: "Bài kiểm tra",
            children: (
              <div className="pt-2">
                <ParentAssessmentsSection studentId={studentId} classId={classId} />
              </div>
            ),
          },
          {
            key: "gradebook",
            label: "Bảng điểm",
            children: (
              <div className="pt-2">
                <ParentClassGradebookCard studentId={studentId} classId={classId} />
              </div>
            ),
          },
          {
            key: "attendance",
            label: "Điểm danh",
            children: <ParentClassAttendanceTab studentId={studentId} classId={classId} sessions={sortedSessions} />,
          },
          {
            key: "evaluations",
            label: "Đánh giá sau buổi học",
            children: (
              <div className="pt-2">
                <ParentEvaluationsSection studentId={studentId} classId={classId} />
              </div>
            ),
          },
          {
            key: "final-review",
            label: "Nhận xét cuối khóa",
            children: <div className="pt-2"><FinalReviewReportCard studentId={studentId} classId={classId} /></div>,
          },
          {
            key: "progress",
            label: "Tiến độ",
            children: <ParentSingleClassProgressTab studentId={studentId} classId={classId} />,
          },
        ]}
      />
    </div>
  );
}

function ParentSingleClassProgressTab({ studentId, classId }: { studentId: string; classId: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: ["parent-class-progress", viewerId, studentId, classId],
    queryFn: () => progressApi.overview({ classId }, studentId),
    retry: false,
  });

  if (query.isPending) return <Card loading className="mt-2 rounded-2xl border-teal-100" />;
  if (query.isError) {
    return (
      <Alert
        className="mt-2"
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Chưa tải được tiến độ lớp học.")}
      />
    );
  }

  const cls = (query.data?.subjects ?? []).flatMap((s) => s.classes).find((c) => c.id === classId);
  if (!cls) {
    return (
      <Card className="mt-2 rounded-2xl border-teal-100">
        <Empty description="Chưa có dữ liệu tiến độ cho lớp học này." />
      </Card>
    );
  }

  return (
    <div className="space-y-4 pt-2">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card size="small" className="rounded-2xl border-teal-100">
          <div className="text-xs text-slate-500">Tiến độ chương trình</div>
          <div className="text-lg font-bold text-slate-900">{cls.program.completed}/{cls.program.total} buổi</div>
        </Card>
        <Card size="small" className="rounded-2xl border-teal-100">
          <div className="text-xs text-slate-500">Hoàn thành bài tập</div>
          <div className="text-lg font-bold text-slate-900">{cls.assignment.completed}/{cls.assignment.total}</div>
        </Card>
        <Card size="small" className="rounded-2xl border-teal-100">
          <div className="text-xs text-slate-500">Hoàn thành kiểm tra</div>
          <div className="text-lg font-bold text-slate-900">{cls.assessment.completed}/{cls.assessment.total}</div>
        </Card>
        <Card size="small" className="rounded-2xl border-teal-100">
          <div className="text-xs text-slate-500">Chuyên cần</div>
          <div className="text-lg font-bold text-teal-800">{cls.attendance.attendanceRate != null ? `${cls.attendance.attendanceRate}%` : "—"}</div>
        </Card>
      </div>

      <Card className="rounded-2xl border-teal-100 shadow-2xs" title="Điểm số trong lớp">
        <div className="flex flex-wrap gap-3 text-sm">
          <Tag color="blue">Bài tập: {cls.scores.assignment ?? "Chưa có"}</Tag>
          <Tag color="purple">Kiểm tra: {cls.scores.assessment ?? "Chưa có"}</Tag>
          <Tag color="teal">Điểm tổng hợp: {cls.scores.current ?? "Chưa có"}</Tag>
          {cls.scores.provisional && <Tag color="gold">Tạm tính</Tag>}
        </div>
        {cls.scorePoints.length > 0 && (
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {cls.scorePoints.map((pt) => (
              <div key={pt.id} className="flex items-center justify-between py-2">
                <span className="text-slate-800">{pt.title}</span>
                <strong className="text-teal-800">{pt.value}/10</strong>
              </div>
            ))}
          </div>
        )}
      </Card>

      {(cls.skills.length > 0 || cls.objectives.length > 0) && (
        <Card className="rounded-2xl border-teal-100 shadow-2xs" title="Tiến bộ kỹ năng & mục tiêu">
          <div className="flex flex-wrap gap-2">
            {[...cls.skills, ...cls.objectives].map((item) => (
              <Tag key={item.id} color={item.trend === "IMPROVING" ? "green" : item.trend === "NEEDS_ATTENTION" ? "orange" : "default"}>
                {item.label}: {item.trend === "IMPROVING" ? "Tiến bộ" : item.trend === "STABLE" ? "Ổn định" : item.trend === "NEEDS_ATTENTION" ? "Cần chú ý" : "Chưa đủ dữ liệu"}
              </Tag>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function ParentClassAttendanceTab({
  studentId,
  classId,
  sessions,
}: {
  studentId: string;
  classId: string;
  sessions: Array<SessionEntity & { sessionNumber: number }>;
}) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...gradebookKeys, "parent-class", viewerId, studentId, classId],
    queryFn: () => gradebookApi.getParentChildClassGrades(studentId, classId),
    retry: false,
    refetchInterval: 10_000,
  });

  const att = query.data?.attendance;

  return (
    <div className="space-y-4 pt-2">
      {query.isPending ? (
        <Card loading className="rounded-2xl border-teal-100" />
      ) : query.isError ? (
        <Alert type="warning" showIcon title={getFriendlyErrorMessage(query.error, "Chưa tải được dữ liệu chuyên cần.")} />
      ) : (
        <Card className="rounded-2xl border-teal-100 shadow-2xs" title="Tổng quan chuyên cần của con">
          <div className="flex flex-wrap gap-2 text-xs">
            <Tag color="teal">Tỷ lệ chuyên cần: {att?.attendanceRate != null ? `${att.attendanceRate}%` : "Chưa đủ dữ liệu"}</Tag>
            <Tag color="green">Có mặt: {att?.present ?? 0}</Tag>
            <Tag color="gold">Đi muộn: {att?.late ?? 0}</Tag>
            <Tag color="blue">Một phần: {att?.partial ?? 0}</Tag>
            <Tag color="red">Vắng: {att?.absent ?? 0}</Tag>
            <Tag>Chưa ghi nhận: {att?.unrecorded ?? 0}</Tag>
          </div>
          <p className="mt-2 mb-0 text-xs text-slate-500">
            Buổi học chưa diễn ra hoặc chưa có dữ liệu điểm danh không được tính là vắng mặt.
          </p>
        </Card>
      )}

      <Card className="rounded-2xl border-teal-100 shadow-2xs" title={`Danh sách buổi học (${sessions.length})`}>
        {sessions.length === 0 ? (
          <Empty description="Chưa có buổi học nào." />
        ) : (
          <div className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <div key={s._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <span className="font-semibold text-slate-900">Buổi {s.sessionNumber}</span>
                  {s.title && <span className="ml-2 text-slate-700">{s.title}</span>}
                  <div className="text-xs text-slate-500">
                    {formatDate(s.startDatetime)} · {formatTime(s.startDatetime)}–{formatTime(s.endDatetime)}
                  </div>
                </div>
                <Tag
                  color={
                    s.status === "COMPLETED"
                      ? "green"
                      : s.status === "IN_PROGRESS"
                        ? "processing"
                        : s.status === "CANCELLED"
                          ? "red"
                          : "default"
                  }
                >
                  {s.status === "COMPLETED"
                    ? "Đã diễn ra"
                    : s.status === "IN_PROGRESS"
                      ? "Đang diễn ra"
                      : s.status === "CANCELLED"
                        ? "Đã hủy"
                        : "Chưa diễn ra"}
                </Tag>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
