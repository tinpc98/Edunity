import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, Empty, Select, Skeleton, Tag, Typography } from "antd";
import {
  ArrowRightOutlined,
  BookOutlined,
  CalendarOutlined,
  CommentOutlined,
  ExclamationCircleOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { progressApi, type LearningClass } from "../learning/progressApi";
import { evaluationKeys, sessionEvaluationApi } from "../learning/sessionEvaluationApi";
import SessionEvaluationCard from "../learning/SessionEvaluationCard";
import { usePermissions } from "./permissions";
import { familyApi, familyKeys } from "./familyApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Title, Text } = Typography;

const classDetailUrl = (studentId: string, classId: string, tab?: string) => {
  const base = ROUTES.PARENT.CHILD_CLASS_DETAIL
    .replace(":studentId", encodeURIComponent(studentId))
    .replace(":classId", encodeURIComponent(classId));
  return tab ? `${base}?tab=${tab}` : base;
};

const statusLabel = (s: LearningClass["status"]) =>
  s === "ACTIVE" ? "Đang học" : s === "UPCOMING" ? "Sắp khai giảng" : "Đã hoàn thành";

const statusColor = (s: LearningClass["status"]) =>
  s === "ACTIVE" ? "teal" : s === "UPCOMING" ? "blue" : "green";

export default function ParentOverviewPage() {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const { can } = usePermissions();
  const [pickedStudentId, setPickedStudentId] = useState<string | null>(null);

  const linksQuery = useQuery({
    queryKey: [...familyKeys, viewerId, "parent"],
    queryFn: familyApi.parentLinks,
    enabled: Boolean(viewerId && can("parent.children")),
    retry: false,
    refetchInterval: 10_000,
  });

  const linkedStudents = useMemo(
    () => (linksQuery.data ?? []).filter((item) => item.status === "LINKED" && item.student),
    [linksQuery.data]
  );

  const activeStudentId = useMemo(() => {
    if (pickedStudentId && linkedStudents.some((s) => s.student?.id === pickedStudentId)) return pickedStudentId;
    return linkedStudents[0]?.student?.id ?? null;
  }, [linkedStudents, pickedStudentId]);

  const progressQuery = useQuery({
    queryKey: ["parent-overview-summary", viewerId, activeStudentId],
    queryFn: () => progressApi.overview({}, activeStudentId!),
    enabled: Boolean(activeStudentId && can("parent.learning")),
    retry: false,
  });

  const recentEvalQuery = useQuery({
    queryKey: [...evaluationKeys, "parent-overview-recent", viewerId, activeStudentId],
    queryFn: () => sessionEvaluationApi.listParentChildEvaluations(activeStudentId!, { pageSize: 20 }),
    enabled: Boolean(activeStudentId && can("parent.learning")),
    retry: false,
  });

  const allClasses = useMemo(
    () => (progressQuery.data?.subjects ?? []).flatMap((sub) => sub.classes),
    [progressQuery.data]
  );

  const activeCount = allClasses.filter((c) => c.status === "ACTIVE").length;
  const overdueTasks = useMemo(
    () => allClasses.flatMap((c) => c.pending.filter((t) => t.state === "OVERDUE").map((t) => ({ ...t, className: c.name }))),
    [allClasses]
  );
  const pendingTasks = useMemo(
    () => allClasses.flatMap((c) => c.pending.map((t) => ({ ...t, className: c.name }))).slice(0, 6),
    [allClasses]
  );
  const recentEvaluations = useMemo(() => [...(recentEvalQuery.data?.items ?? [])].sort(
    (a, b) => +new Date(b.publishedAt || b.sessionEndedAt || 0) - +new Date(a.publishedAt || a.sessionEndedAt || 0)
  ), [recentEvalQuery.data?.items]);
  const latestFinalReview = useMemo(() => allClasses
    .flatMap((cls) => cls.official ? [{ cls, review: cls.official }] : [])
    .sort((a, b) => +new Date(b.review.publishedAt) - +new Date(a.review.publishedAt))[0] ?? null, [allClasses]);
  const upcomingSessions = useMemo(
    () =>
      allClasses
        .flatMap((c) => c.upcoming.map((s) => ({ ...s, classId: c.id, className: c.name })))
        .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt))
        .slice(0, 5),
    [allClasses]
  );

  if (linksQuery.isPending) {
    return <Skeleton active paragraph={{ rows: 5 }} />;
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title level={3} className="!m-0 text-slate-900">Tổng quan học tập</Title>
          <Text className="text-sm text-slate-500">Tóm tắt nhanh tình hình học tập, chuyên cần và nhận xét của giáo viên.</Text>
        </div>
        {linkedStudents.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-600">Đang xem:</span>
            <Select
              value={activeStudentId ?? undefined}
              onChange={setPickedStudentId}
              style={{ minWidth: 200 }}
              options={linkedStudents.map((item) => ({
                value: item.student!.id,
                label: item.student!.fullName,
              }))}
            />
          </div>
        )}
      </div>

      {linkedStudents.length === 0 ? (
        <Card className="rounded-2xl border-teal-100 text-center py-8">
          <Empty description="Bạn chưa liên kết với học sinh nào.">
            <Link to={ROUTES.PARENT.CHILDREN}>
              <Button type="primary" className="bg-teal-700 border-none rounded-xl">
                Liên kết với con ngay
              </Button>
            </Link>
          </Empty>
        </Card>
      ) : (
        <>
          {/* KPI Summary Row */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <KpiCard icon={<TeamOutlined />} label="Số con" value={linkedStudents.length} tone="teal" />
            <KpiCard icon={<BookOutlined />} label="Tổng số lớp" value={allClasses.length} tone="slate" />
            <KpiCard icon={<BookOutlined />} label="Lớp đang học" value={activeCount} tone="emerald" />
            <KpiCard icon={<ExclamationCircleOutlined />} label="Nhiệm vụ quá hạn" value={overdueTasks.length} tone={overdueTasks.length > 0 ? "rose" : "slate"} />
            <KpiCard icon={<CommentOutlined />} label="Nhận xét gần đây" value={recentEvalQuery.data?.total ?? recentEvaluations.length} tone="blue" />
          </div>

          {!can("parent.learning") && (
            <Alert type="info" showIcon title="Tài khoản chưa được cấp quyền xem chi tiết học tập." />
          )}

          {progressQuery.isError && (
            <Alert type="error" showIcon title={getFriendlyErrorMessage(progressQuery.error, "Không tải được tổng quan học tập.")} />
          )}

          {progressQuery.isPending && can("parent.learning") ? (
            <Skeleton active paragraph={{ rows: 4 }} />
          ) : (
            <div className="space-y-4">
              {/* Row 1: Recent Teacher Comments (Left) & Pending Tasks (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                <Card className="h-full min-w-0 rounded-2xl border-[#D6E5E2] shadow-2xs" title="Nhận xét mới nhất của giáo viên"
                  styles={{ body: { maxHeight: 320, overflowY: "auto" } }}>
                  {recentEvalQuery.isPending ? (
                    <Skeleton active paragraph={{ rows: 3 }} />
                  ) : recentEvaluations.length === 0 ? (
                    <p className="m-0 py-2 text-sm text-slate-500">Chưa có nhận xét nào được công bố.</p>
                  ) : (
                    <div className="min-w-0 space-y-2.5">
                      {recentEvaluations.map((ev) => (
                        <SessionEvaluationCard key={ev.id} evaluation={ev} mode="compact" />
                      ))}
                    </div>
                  )}
                </Card>

                <Card className="h-full min-w-0 rounded-2xl border-[#D6E5E2] shadow-2xs" title="Nhiệm vụ cần hoàn thành"
                  styles={{ body: { maxHeight: 320, overflowY: "auto" } }}>
                  {pendingTasks.length === 0 ? (
                    <p className="m-0 py-2 text-sm text-slate-500">Con đã hoàn thành hết nhiệm vụ hiện tại.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {pendingTasks.map((t) => (
                        <Link
                          key={t.id}
                          to={classDetailUrl(activeStudentId!, t.classId, t.kind === "ASSIGNMENT" ? "assignments" : "assessments")}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs hover:text-teal-700"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 truncate">{t.title}</div>
                            <div className="text-slate-500">{t.className} · Hạn {dayjs(t.due).format("DD/MM HH:mm")}</div>
                          </div>
                          <Tag className="!m-0" color={t.state === "OVERDUE" ? "red" : t.state === "REVISION" ? "orange" : "blue"}>
                            {t.state === "OVERDUE"
                              ? "Quá hạn"
                              : t.state === "REVISION"
                                ? "Cần làm lại"
                                : t.kind === "ASSIGNMENT"
                                  ? "Bài tập"
                                  : "Kiểm tra"}
                          </Tag>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              <Card className="rounded-2xl border-emerald-200 bg-emerald-50/30 shadow-2xs" title="Nhận xét cuối khóa của giáo viên"
                extra={latestFinalReview && activeStudentId ? <Link to={classDetailUrl(activeStudentId, latestFinalReview.cls.id, "final-review")} className="text-xs font-semibold text-teal-700">Xem báo cáo đầy đủ <ArrowRightOutlined /></Link> : null}>
                {!latestFinalReview ? <Empty description="Chưa có nhận xét cuối khóa được công bố cho học sinh đang chọn." image={Empty.PRESENTED_IMAGE_SIMPLE} /> : <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><h3 className="m-0 text-base font-semibold text-slate-900">{latestFinalReview.cls.name}</h3><p className="mb-0 mt-1 text-xs text-slate-600">{latestFinalReview.cls.courseTitle} · Giáo viên: {latestFinalReview.cls.teacherName || "Chưa có thông tin"}</p></div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <Tag color="green">Điểm tổng kết: {latestFinalReview.review.snapshot?.score == null ? "Chưa có" : `${latestFinalReview.review.snapshot.score}/10`}</Tag>
                      <Tag color="blue">Chuyên cần: {latestFinalReview.review.snapshot?.attendanceRate == null ? "Chưa có" : `${latestFinalReview.review.snapshot.attendanceRate}%`}</Tag>
                      <Tag>{dayjs(latestFinalReview.review.publishedAt).format("DD/MM/YYYY HH:mm")}</Tag>
                    </div>
                  </div>
                  {latestFinalReview.review.needsUpdate && <Alert type="info" showIcon title="Đây là nhận xét đã công bố gần nhất; giáo viên đang cần cập nhật theo thay đổi điểm." />}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[["Đánh giá kết quả học tập", latestFinalReview.review.text], ["Điểm mạnh", latestFinalReview.review.strengths.join(", ")], ["Nội dung cần cải thiện", latestFinalReview.review.improvements.join(", ")], ["Định hướng học tập tiếp theo", latestFinalReview.review.practice]].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-emerald-100 bg-white p-3">
                      <div className="mb-1 text-xs font-semibold text-teal-900">{label}</div><p className="m-0 whitespace-pre-wrap text-sm text-slate-700">{value || "Chưa có nội dung."}</p>
                    </div>)}
                  </div>
                </div>}
              </Card>

              {/* Row 2: Class Results (Left) & Upcoming Sessions (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                <Card
                  className="rounded-2xl border-[#D6E5E2] shadow-2xs h-full"
                  title="Kết quả theo từng lớp"
                  extra={
                    <Link to={ROUTES.PARENT.CLASSES} className="text-xs font-semibold text-teal-700">
                      Xem tất cả <ArrowRightOutlined />
                    </Link>
                  }
                >
                  {allClasses.length === 0 ? (
                    <Empty description="Con chưa có lớp học nào." image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  ) : (
                    <div className="space-y-2.5">
                      {allClasses.slice(0, 5).map((cls) => (
                        <Link
                          key={cls.id}
                          to={classDetailUrl(activeStudentId!, cls.id)}
                          className="block rounded-xl border border-slate-100 p-3 hover:border-teal-200 hover:bg-teal-50/30 transition-colors"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <span className="font-semibold text-sm text-slate-900">{cls.name}</span>
                            <Tag className="!m-0" color={statusColor(cls.status)}>{statusLabel(cls.status)}</Tag>
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                            <span>BT: <strong>{cls.scores.assignment ?? "—"}</strong></span>
                            <span>•</span>
                            <span>KT: <strong>{cls.scores.assessment ?? "—"}</strong></span>
                            <span>•</span>
                            <span>Tổng hợp: <strong className="text-teal-800">{cls.scores.current ?? "—"}</strong></span>
                            <span>•</span>
                            <span>Chuyên cần: <strong>{cls.attendance.attendanceRate != null ? `${cls.attendance.attendanceRate}%` : "—"}</strong></span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>

                <Card
                  className="rounded-2xl border-[#D6E5E2] shadow-2xs h-full"
                  title={<span className="inline-flex items-center gap-1.5"><CalendarOutlined className="text-teal-600" /> Lịch học sắp tới</span>}
                  extra={
                    <Link to={`${ROUTES.PARENT.SCHEDULE}?studentId=${encodeURIComponent(activeStudentId!)}`} className="text-xs font-semibold text-teal-700">
                      Mở lịch học <ArrowRightOutlined />
                    </Link>
                  }
                >
                  {upcomingSessions.length === 0 ? (
                    <Empty description="Không có buổi học sắp tới." image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {upcomingSessions.map((s) => (
                        <Link
                          key={s.id}
                          to={classDetailUrl(activeStudentId!, s.classId)}
                          className="flex items-center justify-between gap-2 py-2.5 text-xs hover:text-teal-700"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 truncate">{s.className}</div>
                            <div className="text-slate-500 truncate">{s.title}</div>
                          </div>
                          <span className="shrink-0 font-medium text-teal-800">
                            {dayjs(s.startsAt).format("DD/MM HH:mm")}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone: "teal" | "slate" | "emerald" | "rose" | "blue";
}) {
  const toneClass = {
    teal: "text-teal-700 bg-teal-50 border-teal-100",
    slate: "text-slate-700 bg-slate-50 border-slate-200",
    emerald: "text-emerald-700 bg-emerald-50 border-emerald-100",
    rose: "text-rose-700 bg-rose-50 border-rose-200",
    blue: "text-blue-700 bg-blue-50 border-blue-100",
  }[tone];

  return (
    <Card size="small" className="rounded-2xl border-teal-100 shadow-2xs">
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-xl border flex items-center justify-center text-base shrink-0 ${toneClass}`}>
          {icon}
        </div>
        <div className="min-w-0">
          <div className="text-xs text-slate-500 truncate">{label}</div>
          <div className="text-xl font-bold text-slate-900">{value}</div>
        </div>
      </div>
    </Card>
  );
}
