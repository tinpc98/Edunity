import { useState, useMemo, useEffect } from "react";
import { useParams, Link, useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, Empty, Skeleton, Tabs, Tag } from "antd";
import {
  UserOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  BookOutlined,
  ArrowRightOutlined,
  DownOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { useAuthStore } from "../../../stores/auth.store";
import { enrollmentService, enrollmentKeys } from "../../../services/enrollment.service";
import { classDiscoveryService } from "../../../services/classDiscovery.service";
import { ROUTES } from "../../../routes/routePaths";
import { formatScheduleEntries } from "../../../api/classAdapters";
import { isSessionOverdueNotHosted } from "../../../api/sessionAdapters";
import { useNow } from "../../../hooks/useNow";
import type { ClassDiscoveryItem, SessionEntity } from "../../../types/classDiscovery";
import { learningApi, learningKeys } from "../../learning/learningApi";
import { StudentAssignmentsPanel } from "../../learning/StudentAssignmentsPanel";
import { StudentAssessmentsPanel } from "../../learning/StudentAssessmentsPanel";
import StudentClassGradebookCard from "../../learning/StudentClassGradebookCard";
import FinalReviewReportCard from "../../learning/FinalReviewReportCard";
import { gradebookApi, gradebookKeys } from "../../learning/gradebookApi";
import SessionEvaluationCard from "../../learning/SessionEvaluationCard";
import { sortStudentSessionEvaluations } from "../../learning/reviewHelpers";
import {
  evaluationKeys,
  sessionEvaluationApi,
} from "../../learning/sessionEvaluationApi";
import { isSessionLive } from "../../../utils/sessionLive";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import { formatSessionHeading, partitionSessionEntities } from "../../teacher/classes/detail/sessionListHelpers";
import ReviewAction from "../../reviews/components/ReviewAction";

type SessionWithNumber = SessionEntity & { sessionNumber: number };

function formatSessionDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return isoString;
  }
}

function formatSessionTime(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    const hours = String(d.getHours()).padStart(2, "0");
    const minutes = String(d.getMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
  } catch {
    return "";
  }
}

function isDateToday(isoString: string): boolean {
  try {
    const d = new Date(isoString);
    const today = new Date();
    return (
      d.getDate() === today.getDate() &&
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear()
    );
  } catch {
    return false;
  }
}

export default function StudentClassSessionsPage() {
  const { classId } = useParams<{ classId: string }>();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const { user } = useAuthStore();

  const [historyExpanded, setHistoryExpanded] = useState<boolean | null>(null);
  const now = useNow(30_000);

  const TAB_KEYS = ["classes", "assignments", "assessments", "gradebook", "attendance", "evaluations", "final-review"] as const;
  const rawTab = params.get("tab");
  const activeTab =
    rawTab && (TAB_KEYS as readonly string[]).includes(rawTab)
      ? rawTab
      : hash === "#ket-qua"
        ? "gradebook"
        : "classes";
  const handleTabChange = (key: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("tab", key);
      return next;
    }, { replace: true });
  };

  // 1. Fetch authenticated student enrollments to verify access
  const { data: enrollmentsData, isLoading: isLoadingEnrollments } = useQuery({
    queryKey: enrollmentKeys.myList(1, 100),
    queryFn: () => enrollmentService.getMyEnrollments(1, 100, "class"),
    enabled: Boolean(user?.userId && user?.role === "STUDENT"),
  });
  const enrollments = useMemo(() => enrollmentsData?.items || [], [enrollmentsData]);

  // 2. Fetch Class Details
  const {
    data: classItem,
    isLoading: isLoadingClass,
    isError: isClassError,
  } = useQuery<ClassDiscoveryItem | null>({
    queryKey: ["classDetail", classId],
    queryFn: () => (classId ? classDiscoveryService.fetchClassById(classId) : null),
    enabled: Boolean(classId),
  });
  const version = classItem?.scheduleVersion ?? 0;
  const classEnrollments = enrollments.filter((e) => e.classId === classId &&
    (e.enrollmentStatus === "CONFIRMED" || e.enrollmentStatus === "COMPLETED"));
  const hasAccess = classEnrollments.some((e) => version === 0 || e.scheduleVersion === version);
  const hasCompletedEnrollment = classEnrollments.some((e) =>
    e.enrollmentStatus === "COMPLETED" && (version === 0 || e.scheduleVersion === version),
  );
  const pendingSchedule = classEnrollments.length > 0 && !hasAccess;

  // 3. Fetch Class Sessions
  const {
    data: rawSessions,
    isLoading: isLoadingSessions,
    isError: isSessionsError,
  } = useQuery<SessionEntity[]>({
    queryKey: ["classSessions", classId],
    queryFn: () => (classId ? classDiscoveryService.fetchSessionsByClassId(classId) : []),
    enabled: Boolean(classId && hasAccess),
    // The Teacher's Start / End and the automatic end change the status: keep the LIVE badge current
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  // Sort Sessions chronologically by startDatetime ASC and derive sessionNumber
  const sortedSessions = useMemo<SessionWithNumber[]>(() => {
    if (!rawSessions || rawSessions.length === 0) return [];
    const sorted = [...rawSessions].sort(
      (a, b) => new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime()
    );
    return sorted.map((s, idx) => ({
      ...s,
      sessionNumber: idx + 1,
    }));
  }, [rawSessions]);

  const sessionSummariesQuery = useQuery({
    queryKey: [...learningKeys, "student-session-summaries", classId, user?.userId],
    queryFn: () => learningApi.sessionSummaries(classId!),
    enabled: Boolean(classId && hasAccess && activeTab === "classes"),
    retry: false,
  });

  const summariesById = useMemo(
    () => new Map((sessionSummariesQuery.data?.sessions ?? []).map((s) => [s.id, s])),
    [sessionSummariesQuery.data?.sessions]
  );

  // Derive Progress: validSessions exclude CANCELLED
  const validSessions = useMemo(
    () => sortedSessions.filter((s) => s.status !== "CANCELLED"),
    [sortedSessions]
  );

  const { upcoming: upcomingSessions, history: historySessions, nearestUpcomingId } = useMemo(
    () => partitionSessionEntities(sortedSessions, now),
    [sortedSessions, now]
  );
  const showHistory = historyExpanded ?? (upcomingSessions.length === 0 || historySessions.length <= 3);

  useEffect(() => {
    if (hash === "#ket-qua") document.getElementById("ket-qua")?.scrollIntoView({ block: "start" });
  }, [hash, classItem]);
  const completedCount = useMemo(
    () => validSessions.filter((s) => s.status === "COMPLETED").length,
    [validSessions]
  );
  const totalValidCount = validSessions.length;
  const progressPercent =
    totalValidCount > 0 ? Math.round((completedCount / totalValidCount) * 100) : 0;

  const isLoading = isLoadingEnrollments || isLoadingClass || isLoadingSessions;
  const isError = isClassError || isSessionsError;

  if (isLoading) {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <Skeleton.Input active size="small" className="!w-48 !h-4" />
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs">
          <Skeleton active paragraph={{ rows: 2 }} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-3"
            >
              <Skeleton.Button active shape="square" className="!w-12 !h-12 !rounded-xl" />
              <Skeleton active paragraph={{ rows: 2 }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isError || !classItem) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white rounded-2xl border border-rose-200 p-8 text-center shadow-2xs">
        <p className="text-base font-bold text-rose-600 mb-1">Không tìm thấy thông tin lớp học</p>
        <p className="text-xs text-slate-500 mb-6">
          Không thể tải dữ liệu lớp học hoặc lớp học không tồn tại.
        </p>
        <Link to={ROUTES.STUDENT.HOME}>
          <Button type="primary" className="bg-teal-600 hover:bg-teal-700 rounded-xl text-xs font-semibold">
            Quay lại Lớp học của tôi
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {pendingSchedule && <Alert showIcon type="warning" message="Lịch khai giảng mới đang chờ bạn xác nhận." />}
      {!hasAccess && !pendingSchedule && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BookOutlined className="text-amber-600 text-lg" />
            <div>
              <div className="font-semibold text-amber-900 text-sm">Chưa đăng ký lớp học</div>
              <div className="text-xs text-amber-700">
                Bạn đang xem đề cương các buổi học của lớp. Để tham gia các ca học trực tuyến, bạn cần đăng ký lớp học.
              </div>
            </div>
          </div>
          <Link to={ROUTES.CLASS_DETAIL.replace(':classId', classId!)}>
            <Button size="small" type="primary" className="bg-amber-600 hover:bg-amber-700 rounded-lg text-xs font-semibold">
              Xem lớp học
            </Button>
          </Link>
        </div>
      )}
      {/* ================= 6. BREADCRUMB ================= */}
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <Link
          to={ROUTES.STUDENT.HOME}
          className="hover:text-teal-600 font-medium transition-colors"
        >
          Học tập của tôi
        </Link>
        <span className="text-slate-300">/</span>
        <span className="text-slate-700 font-semibold truncate max-w-md">
          {classItem.className}
        </span>
      </div>

      {/* ================= 7. CLASS SUMMARY CARD ================= */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-6">
        {/* Left: Metadata */}
        <div className="flex-1 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-teal-600 block mb-1">
            {classItem.courseTitle}
          </span>

          <h1 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight mb-2.5 truncate" title={classItem.className}>
            {classItem.className}
          </h1>

          <div className="flex flex-wrap items-center gap-y-1.5 gap-x-2.5 text-xs text-slate-600">
            <span className="flex items-center gap-1.5 font-medium text-slate-800">
              <UserOutlined className="text-slate-400 text-xs" />
              {classItem.teacherName}
            </span>

            <span className="text-slate-300">•</span>

            <span className="flex items-center gap-1.5 text-slate-600">
              <CalendarOutlined className="text-slate-400 text-xs" />
              {classItem.startDate} – {classItem.formattedEndDate || "Đang cập nhật"}
            </span>

            <span className="text-slate-300">•</span>

            <span className="flex items-center gap-1.5 text-slate-600">
              <ClockCircleOutlined className="text-slate-400 text-xs" />
              {formatScheduleEntries(classItem.schedule).join(", ") || "Lịch học đang cập nhật"}
            </span>
          </div>
        </div>

        {/* Right: 8. CLASS PROGRESS BOX */}
        <div className="bg-teal-50/70 border border-teal-100 rounded-2xl p-4 sm:w-64 shrink-0">
          <div className="text-xs font-semibold text-slate-500 mb-1">
            Tiến độ lớp học
          </div>
          <div className="text-sm font-bold text-slate-900">
            {totalValidCount > 0 ? (
              <>
                {completedCount}/{totalValidCount} buổi ({progressPercent}%)
              </>
            ) : (
              "0/0 buổi (0%)"
            )}
          </div>
          <div className="h-1.5 w-full bg-teal-100 rounded-full overflow-hidden mt-2.5">
            <div
              className="h-full bg-teal-600 rounded-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>

      {classItem.status === "COMPLETED" && hasCompletedEnrollment && (
        <ReviewAction classId={classItem.id} className={classItem.className} eligible />
      )}

      <Tabs
        activeKey={activeTab}
        onChange={handleTabChange}
        className="font-medium"
        items={[
          {
            key: "classes",
            label: `Lớp học (${sortedSessions.length})`,
            children: (
              <div className="space-y-5 pt-2">
                {sortedSessions.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center shadow-2xs max-w-md mx-auto my-4">
                    <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center mx-auto mb-3 text-xl">
                      <CalendarOutlined />
                    </div>
                    <p className="text-sm font-bold text-slate-900 mb-1">Chưa có buổi học nào</p>
                    <p className="text-xs text-slate-500">
                      Lịch học của lớp sẽ được cập nhật khi các buổi học được tạo.
                    </p>
                  </div>
                ) : (
                  <>
                    {(() => {
                      const renderStudentSessionCard = (session: SessionEntity, sessionNumber: number) => {
                        const isCompleted = session.status === "COMPLETED";
                        const isInProgress = session.status === "IN_PROGRESS";
                        const isCancelled = session.status === "CANCELLED";
                        const formattedDate = formatSessionDate(session.startDatetime);
                        const startTime = formatSessionTime(session.startDatetime);
                        const endTime = formatSessionTime(session.endDatetime);
                        const isToday = isDateToday(session.startDatetime);
                        const canEnterLive = hasAccess && isSessionLive(session);
                        const overdueNotHosted = isSessionOverdueNotHosted(session, now);
                        const isNearest = session._id === nearestUpcomingId;
                        const heading = formatSessionHeading(sessionNumber, session.title);
                        const summary = summariesById.get(session._id);

                        return (
                          <div
                            key={session._id}
                            className={`bg-white rounded-2xl border p-4 shadow-2xs hover:shadow-md transition-all duration-200 flex flex-col justify-between h-full group ${
                              isInProgress
                                ? "border-teal-400 bg-teal-50/20"
                                : isNearest
                                  ? "border-teal-300 bg-teal-50/15"
                                  : isCompleted
                                    ? "border-slate-200/80 hover:border-emerald-300"
                                    : isCancelled
                                      ? "border-slate-200/70 opacity-80"
                                      : "border-slate-200/80 hover:border-teal-200"
                            }`}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2 mb-3">
                                <div
                                  className={`w-10 h-10 rounded-xl font-extrabold text-sm flex items-center justify-center shrink-0 ${
                                    isCompleted
                                      ? "bg-emerald-50 border border-emerald-200/80 text-emerald-600"
                                      : isInProgress
                                        ? "bg-teal-600 text-white shadow-xs"
                                        : isCancelled
                                          ? "bg-rose-50 border border-rose-200/80 text-rose-500"
                                          : "bg-teal-50 border border-teal-100 text-teal-600"
                                  }`}
                                >
                                  {sessionNumber}
                                </div>
                                <div className="flex flex-col items-end gap-1">
                                  {isCompleted && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 rounded-md">
                                      ✓ Hoàn thành
                                    </span>
                                  )}
                                  {isInProgress && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 border border-rose-200/60 px-2 py-0.5 rounded-md shadow-2xs">
                                      <span className="h-1.5 w-1.5 rounded-full bg-rose-600 animate-pulse" />
                                      Đang diễn ra
                                    </span>
                                  )}
                                  {!isCompleted && !isInProgress && !isCancelled && (
                                    <span
                                      className={`inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                        overdueNotHosted
                                          ? "text-orange-700 bg-orange-50 border-orange-200"
                                          : isNearest
                                            ? "text-teal-700 bg-teal-50 border-teal-200"
                                            : "text-slate-500 bg-slate-50 border-slate-200"
                                      }`}
                                    >
                                      {overdueNotHosted
                                        ? "Quá giờ — chưa tổ chức"
                                        : isNearest
                                          ? "Sắp diễn ra · Gần nhất"
                                          : "Sắp diễn ra"}
                                    </span>
                                  )}
                                  {isCancelled && (
                                    <span className="inline-flex items-center text-[10px] font-bold text-rose-600 bg-rose-50 border border-rose-200/60 px-2 py-0.5 rounded-md">
                                      Đã hủy
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-start gap-1.5 mb-1">
                                <span className="text-sm font-bold text-slate-800 line-clamp-2 leading-snug">
                                  Buổi {sessionNumber}
                                  {heading ? ` · ${heading}` : ""}
                                </span>
                                {isSessionLive(session) && (
                                  <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-600 text-white tracking-wider shrink-0 mt-0.5">
                                    LIVE
                                  </span>
                                )}
                              </div>

                              <div className="text-xs text-slate-500 font-medium">
                                {isInProgress && isToday ? "Hôm nay" : formattedDate}
                                {startTime && endTime ? ` • ${startTime}–${endTime}` : ""}
                              </div>

                              <div className="mt-2 text-[11px] text-slate-500">
                                {summary?.materialsCount ?? 0} tài liệu · {summary?.assignmentsCount ?? 0} bài tập ·{" "}
                                {summary?.assessmentsCount ?? 0} kiểm tra
                              </div>
                            </div>

                            <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs font-semibold">
                              {canEnterLive ? (
                                <Link
                                  to={`/classroom/${session._id}`}
                                  className="rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 hover:text-white transition-colors"
                                >
                                  Vào lớp học
                                </Link>
                              ) : (
                                <span />
                              )}
                              <Link
                                to={`/student/classes/${classItem.id}/sessions/${session._id}`}
                                className="inline-flex items-center gap-1 text-teal-600 hover:text-teal-700 transition-colors"
                              >
                                Chi tiết buổi học
                                <ArrowRightOutlined className="text-[11px] group-hover:translate-x-0.5 transition-transform" />
                              </Link>
                            </div>
                          </div>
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
                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                {upcomingSessions.map(({ session, sessionNumber }) =>
                                  renderStudentSessionCard(session, sessionNumber)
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
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                  {historySessions.map(({ session, sessionNumber }) =>
                                    renderStudentSessionCard(session, sessionNumber)
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </>
                )}
              </div>
            ),
          },
          {
            key: "assignments",
            label: "Bài tập",
            children: (
              <div className="pt-2">
                <StudentAssignmentsPanel classId={classItem.id} />
              </div>
            ),
          },
          {
            key: "assessments",
            label: "Bài kiểm tra",
            children: (
              <div className="pt-2">
                <StudentAssessmentsPanel classId={classItem.id} />
              </div>
            ),
          },
          {
            key: "gradebook",
            label: "Bảng điểm",
            children: (
              <div id="ket-qua" className="pt-2 scroll-mt-5">
                <StudentClassGradebookCard classId={classItem.id} />
              </div>
            ),
          },
          {
            key: "attendance",
            label: "Điểm danh",
            children: <StudentClassAttendanceTab classId={classItem.id} sessions={sortedSessions} />,
          },
          {
            key: "evaluations",
            label: "Đánh giá sau buổi học",
            children: <StudentClassEvaluationsTab classId={classItem.id} />,
          },
          {
            key: "final-review",
            label: "Đánh giá cuối khóa",
            children: <div className="pt-2"><FinalReviewReportCard classId={classItem.id} /></div>,
          },
        ]}
      />
    </div>
  );
}

function StudentClassAttendanceTab({
  classId,
  sessions,
}: {
  classId: string;
  sessions: SessionWithNumber[];
}) {
  const userId = useAuthStore((state) => state.user?.userId);
  const gradeQuery = useQuery({
    queryKey: [...gradebookKeys, "student-class", userId, classId],
    queryFn: () => gradebookApi.getStudentClassGrades(classId),
    retry: false,
  });

  const att = gradeQuery.data?.attendance;

  return (
    <div className="space-y-4 pt-2">
      {gradeQuery.isPending ? (
        <Card loading className="rounded-2xl border-teal-100" />
      ) : gradeQuery.isError ? (
        <Alert type="warning" showIcon title={getFriendlyErrorMessage(gradeQuery.error, "Chưa tải được dữ liệu chuyên cần.")} />
      ) : (
        <Card className="rounded-2xl border-teal-100 shadow-2xs" title="Tổng quan chuyên cần">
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
                    {formatSessionDate(s.startDatetime)} · {formatSessionTime(s.startDatetime)}–{formatSessionTime(s.endDatetime)}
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

function StudentClassEvaluationsTab({ classId }: { classId: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...evaluationKeys, "student-class", classId, viewerId],
    queryFn: () => sessionEvaluationApi.listStudentClassEvaluations(classId, { pageSize: 50 }),
    retry: false,
  });

  const items = useMemo(
    () => sortStudentSessionEvaluations(query.data?.items ?? []),
    [query.data?.items]
  );

  if (query.isPending) return <Card loading className="mt-2 rounded-2xl border-teal-100" />;
  if (query.isError) {
    return (
      <Alert
        className="mt-2"
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Chưa tải được nhận xét sau buổi học.")}
      />
    );
  }

  if (items.length === 0) {
    return (
      <Card className="mt-2 rounded-2xl border-slate-200/90">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có đánh giá sau buổi học" />
      </Card>
    );
  }

  return (
    <div className="space-y-3.5 pt-2">
      {items.map((ev) => (
        <SessionEvaluationCard key={ev.id} evaluation={ev} mode="expandable" />
      ))}
    </div>
  );
}
