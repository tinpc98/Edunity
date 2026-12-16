import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Collapse, Empty, Modal, Progress, Select, Table, Tag, Typography } from "antd";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { ArrowRightOutlined, CalendarOutlined, ClockCircleOutlined, CommentOutlined, ExclamationCircleOutlined } from "@ant-design/icons";
import ParentChildScoreBySessionChart from "../family/ParentChildScoreBySessionChart";
import { AttendanceDonutSvg } from "../family/ParentChildDashboard";
import SessionEvaluationCard from "./SessionEvaluationCard";
import {
  ATTITUDE_LABELS,
  ATTITUDE_NEW_LEVELS,
  MASTERY_LABELS,
  MASTERY_NEW_LEVELS,
  evaluationKeys,
  sessionEvaluationApi,
  type LearnerEvaluationItem,
} from "./sessionEvaluationApi";
import { FetchError } from "../../api/apiClient";
import { usePermissions } from "../family/permissions";
import { purgeParentLearningCache } from "../family/parentLearningCache";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { formatVND } from "../../types/payment";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { CurriculumOverviewPanel } from "./CurriculumPanel";
import SessionLearningPanel from "./SessionLearningPanel";
import SessionTabs from "./SessionTabs";
import ParentAssignmentsSection from "./ParentAssignmentsSection";
import ParentAssessmentsSection from "./ParentAssessmentsSection";
import ParentEvaluationsSection from "./ParentEvaluationsSection";
import SessionMaterials from "../../components/common/SessionMaterials";
import { progressApi, type Completion, type CostAmounts, type LearningClass, type LearningStatus,
  type LearningTask, type RatingLevel, type RatingSeries, type Review } from "./progressApi";

const panel = "min-w-0 rounded-2xl border-teal-100 shadow-sm";
const textLink = "text-sm font-semibold text-teal-800 hover:underline";
const statusLabels: Record<LearningStatus, string> = { UPCOMING: "Sắp học", ACTIVE: "Đang học", COMPLETED: "Đã hoàn thành" };
const taskLabels: Record<LearningTask["state"], string> = {
  OVERDUE: "Quá hạn", UPCOMING: "Sắp mở", TO_DO: "Chưa hoàn thành", REVISION: "Cần làm lại", IN_PROGRESS: "Đang làm",
};
const levelLabels: Record<RatingLevel, string> = {
  GOOD: "Tốt", ACHIEVED: "Đạt", PARTIAL: "Đạt một phần", NOT_ACHIEVED: "Chưa đạt", NOT_EVALUATED: "Chưa đánh giá",
  VERY_GOOD: "Rất tốt", GOOD_UNDERSTANDING: "Tiếp thu tốt", AVERAGE: "Trung bình", NEEDS_CONSOLIDATION: "Cần củng cố", NEEDS_SUPPORT: "Cần hỗ trợ",
  VERY_ACTIVE: "Rất tích cực", ACTIVE: "Tích cực", MEETS_REQUIREMENTS: "Đạt yêu cầu", NEEDS_IMPROVEMENT: "Cần cải thiện", NEEDS_MORE_PRACTICE: "Cần rèn luyện",
};
const trendLabels: Record<RatingSeries["trend"], string> = {
  IMPROVING: "Có tiến bộ", STABLE: "Ổn định", NEEDS_ATTENTION: "Cần theo dõi", INSUFFICIENT_DATA: "Chưa đủ mẫu để nhận định xu hướng",
};
const currencyFields: [keyof CostAmounts, string][] = [
  ["listedTuition", "Học phí niêm yết"], ["paidCash", "Tiền đã thanh toán"], ["scholarshipSupported", "Học bổng hỗ trợ"],
  ["refunded", "Đã hoàn thành công"], ["pendingRefund", "Đang chờ hoàn"], ["netPaidCost", "Chi phí thực trả ròng"],
];
const dateOnly = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const dateTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
const dateLabel = (date: string, withTime = false) => date && !Number.isNaN(+new Date(date))
  ? (withTime ? dateTime : dateOnly).format(new Date(date)) : "Chưa có ngày";
const score = (value: number | null | undefined) => value == null ? "Chưa có điểm" : `${value.toLocaleString("vi-VN")}/10`;
const classUrl = (classId: string) => ROUTES.STUDENT.CLASS_SESSIONS.replace(":classId", encodeURIComponent(classId));

function ReviewText({ review }: { review: Review }) {
  return <div className="space-y-1.5 text-sm text-slate-700">
    {review.text && <p className="m-0 whitespace-pre-wrap">{review.text}</p>}
    {review.mastery && <p className="m-0">Mức độ tiếp thu · {levelLabels[review.mastery]}</p>}
    {[["Kiến thức", review.knowledge], ["Hoàn thành nhiệm vụ", review.tasks], ["Thái độ", review.attitude],
      ["Tiến bộ", review.progress], ["Điểm mạnh", review.strengths?.join(", ")], ["Cần cải thiện", review.improvements?.join(", ")],
      ["Luyện tập tiếp", review.practice]].map(([title, value]) => value && (
        <p key={title} className="m-0 whitespace-pre-wrap"><strong>{title}</strong> · {value}</p>
      ))}
  </div>;
}

function CompletionBar({ label, value }: { label: string; value: Completion }) {
  return <div className="min-w-0">
    <div className="flex justify-between gap-2 text-sm"><span>{label}</span><strong>{value.completed}/{value.total}</strong></div>
    {value.rate === null ? <p className="m-0 text-xs text-slate-500">Chưa có dữ liệu</p>
      : <Progress aria-label={label} percent={value.rate} strokeColor="#0f766e" size="small" />}
  </div>;
}

function ScoreChart({ points }: { points: LearningClass["scorePoints"] }) {
  const [listOpen, setListOpen] = useState(false);
  if (!points.length) return <p className="m-0 text-sm text-slate-500">Chưa có điểm được công bố trong khoảng đã chọn.</p>;
  const first = +new Date(points[0].date);
  const last = +new Date(points.at(-1)!.date);
  return <div>
    <div className="flex flex-wrap gap-x-4 text-xs text-slate-600"><span>● Bài tập</span><span className="text-blue-700">◆ Kiểm tra</span></div>
    <div className="relative ml-6 mr-3 mt-4 h-36 border-b border-l border-slate-200">
      {[0, 5, 10].map((value) => <div key={value} className="absolute -left-1 right-0 border-t border-slate-100" style={{ bottom: `${value * 10}%` }}>
        <span className="absolute right-full mr-2 -translate-y-1/2 text-xs tabular-nums text-slate-500">{value}</span>
      </div>)}
      {points.map((point) => {
        const label = `${point.title} · ${score(point.value)} · ${dateLabel(point.date)}`;
        return <span key={`${point.kind}:${point.id}`} role="img" aria-label={label} tabIndex={0} title={label}
          className={`absolute size-3 -translate-x-1/2 translate-y-1/2 ring-1 ring-white focus-visible:outline-2 ${point.kind === "ASSIGNMENT" ? "rounded-full bg-teal-700" : "rotate-45 rounded-sm bg-blue-600"}`}
          style={{ bottom: `${point.value * 10}%`, left: `${first === last ? 50 : 100 * (+new Date(point.date) - first) / (last - first)}%` }} />;
      })}
    </div>
    <div className="ml-6 mt-1 flex justify-between gap-2 text-xs text-slate-500"><span>{dateLabel(points[0].date)}</span>
      {first !== last && <span>{dateLabel(points.at(-1)!.date)}</span>}</div>
    <details className="mt-2 text-sm" onToggle={(event) => setListOpen(event.currentTarget.open)}><summary className="cursor-pointer font-medium text-teal-800">Điểm đã công bố ({points.length})</summary>
      {listOpen && <ul className="mt-2 max-h-52 space-y-1 overflow-auto pl-5 text-slate-700">
        {points.map((point) => <li key={`${point.kind}:${point.id}`}>{dateLabel(point.date)} · {point.title} · {score(point.value)}</li>)}
      </ul>}
    </details>
  </div>;
}

function Ratings({ title, series }: { title: string; series: RatingSeries[] }) {
  return <div className="min-w-0 space-y-2">
    <h4 className="m-0 font-semibold text-slate-800">{title}</h4>
    {!series.length && <p className="m-0 text-sm text-slate-500">Chưa có đánh giá được công bố.</p>}
    {series.map((item) => <div key={item.id} className="rounded-lg border border-slate-100 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1"><strong>{item.label}</strong><Tag color="cyan">{trendLabels[item.trend]}</Tag></div>
      <ol className="mb-0 mt-2 flex list-none flex-wrap gap-2 p-0 text-xs">
        {item.samples.map((sample, index) => <li key={`${sample.date}:${index}`} className="rounded-md bg-teal-50 px-2 py-1 text-teal-950">
          {dateLabel(sample.date)} · {levelLabels[sample.level]}
        </li>)}
      </ol>
    </div>)}
  </div>;
}

function LevelDistribution({ title, values, levels }: { title: string; values: Record<string, number> | null; levels: string[] }) {
  return <div className="rounded-xl border border-teal-100 bg-white p-3">
    <h4 className="m-0 mb-2 text-sm font-semibold text-teal-950">{title}</h4>
    {!values ? <p className="m-0 text-xs text-slate-500">Chưa có đánh giá được công bố.</p> : <div className="space-y-1.5">
      {levels.map((level) => <div key={level} className="grid grid-cols-[1fr_2fr_24px] items-center gap-2 text-xs">
        <span>{levelLabels[level as RatingLevel]}</span><div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-teal-600" style={{ width: `${Math.min(100, values[level] / Math.max(1, ...Object.values(values)) * 100)}%` }} /></div><strong>{values[level]}</strong>
      </div>)}
    </div>}
  </div>;
}

function ClassCard({ cls, studentId, onLesson }: {
  cls: LearningClass; studentId?: string; onLesson: (id: string, title: string) => void;
}) {
  const { scores, official, attendance } = cls;
  return <Card className={panel} title={<span className="whitespace-normal">{cls.name}</span>} extra={<Tag color="cyan">{statusLabels[cls.status]}</Tag>}>
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[["Bài tập", score(scores.assignment)], ["Kiểm tra", score(scores.assessment)],
          [scores.provisional ? "Điểm tạm tính" : "Điểm hiện tại", score(scores.current)],
          ["Chuyên cần", attendance.attendanceRate == null ? "Chưa có dữ liệu" : `${attendance.attendanceRate}%`]].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-teal-50/80 p-3"><div className="text-xs text-slate-600">{label}</div><strong>{value}</strong></div>
        ))}
      </div>
      {scores.reason && <p className="m-0 text-sm text-slate-600">{scores.reason}</p>}
      {official && <section className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5">
        <div className="flex flex-wrap items-center gap-2"><strong>Tổng kết chính thức</strong><Tag color="green">{score(official.snapshot?.score)}</Tag></div>
        {official.needsUpdate && <Alert showIcon type="warning" title="Tổng kết đang chờ cập nhật. Đây là kết quả đã công bố gần nhất." />}
        <ReviewText review={official} />
      </section>}
      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        <CompletionBar label="Tiến độ chương trình" value={cls.program} />
        <CompletionBar label="Hoàn thành bài tập" value={cls.assignment} />
        <CompletionBar label="Hoàn thành kiểm tra" value={cls.assessment} />
        <div>
          <span className="text-sm">Điểm danh · {attendance.sessionsCompleted} buổi đã diễn ra</span>
          {attendance.attendanceRate !== null && <Progress aria-label="Chuyên cần" percent={attendance.attendanceRate} strokeColor="#0f766e" size="small" />}
          <div className="flex flex-wrap gap-x-2 text-xs text-slate-600"><span>Có mặt {attendance.present}</span><span>Muộn {attendance.late}</span><span>Tham gia một phần {attendance.partial}</span><span>Vắng {attendance.absent}</span><span>Có phép {attendance.excused}</span><span>Chưa ghi nhận {attendance.unrecorded}</span></div>
        </div>
      </div>
      <section className="space-y-2"><h4 className="m-0 font-semibold">Xu hướng điểm theo thời gian</h4><ScoreChart points={cls.scorePoints} /></section>
      <details className="rounded-xl border border-slate-100 p-3">
        <summary className="cursor-pointer font-semibold text-teal-900">Kiến thức và kỹ năng</summary>
        <div className="mt-3 grid gap-4 lg:grid-cols-2"><Ratings title="Mục tiêu kiến thức" series={cls.objectives} /><Ratings title="Kỹ năng" series={cls.skills} /></div>
      </details>
      <div className="grid gap-3 md:grid-cols-2">
        <LevelDistribution title="Phân bố mức độ tiếp thu" values={cls.masteryDistribution} levels={["VERY_GOOD", "GOOD_UNDERSTANDING", "AVERAGE", "NEEDS_CONSOLIDATION", "NEEDS_SUPPORT"]} />
        <LevelDistribution title="Phân bố ý thức và thái độ" values={cls.attitudeDistribution} levels={["VERY_ACTIVE", "ACTIVE", "MEETS_REQUIREMENTS", "NEEDS_IMPROVEMENT", "NEEDS_MORE_PRACTICE"]} />
      </div>
      {cls.comments.length > 0 && <section className="space-y-2">
        <h4 className="m-0 font-semibold">Nhận xét gần đây</h4>
        {cls.comments.map((review, index) => <details key={review.id} open={index === 0} className="rounded-lg border border-slate-100 px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold">{review.label} · {dateLabel(review.publishedAt)}</summary>
          <div className="mt-2"><ReviewText review={review} />
            {review.sessionId && (studentId ? <Button type="link" className="!px-0" onClick={() => onLesson(review.sessionId!, review.label)}>Chi tiết buổi học</Button>
              : <Link className={textLink} to={`${classUrl(cls.id)}?sessionId=${encodeURIComponent(review.sessionId)}`}>Chi tiết buổi học</Link>)}
          </div>
        </details>)}
      </section>}
      {studentId ? <CurriculumOverviewPanel classId={cls.id} studentId={studentId} openLesson={onLesson} />
        : <Link className={textLink} to={`${classUrl(cls.id)}#ket-qua`}>Xem kết quả chi tiết</Link>}
      {official && cls.status === "COMPLETED" && <Link className={textLink} to={studentId
        ? `/parent/children/${encodeURIComponent(studentId)}/classes/${encodeURIComponent(cls.id)}?tab=final-review`
        : `${classUrl(cls.id)}?tab=final-review`}>Xem báo cáo cuối khóa</Link>}
    </div>
  </Card>;
}

export default function LearningProgressDashboard({ studentId }: { studentId?: string }) {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const client = useQueryClient();
  const userId = useAuthStore((state) => state.user?.userId);
  const { can } = usePermissions();
  const [subject, setSubject] = useState<string>();
  const [status, setStatus] = useState<LearningStatus>();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [lesson, setLesson] = useState<{ id: string; title: string }>();
  const classId = params.get("classId") || undefined;
  const newClass = (id?: string | null) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set("classId", id); else next.delete("classId");
    next.delete("sessionId");
    return next;
  }, { replace: true });
  const resultsOnly = !studentId && params.get("view") === "results";
  const validRange = !from || !to || from <= to;
  const dates = validRange ? { from, to } : {};
  const query = useQuery({ queryKey: ["learning-progress", userId, studentId, dates],
    queryFn: () => progressApi.overview(dates, studentId), retry: false, refetchInterval: studentId ? 10_000 : false });
  const showCosts = Boolean(studentId && query.isSuccess && can("parent.children") && can("parent.learning") && can("parent.payment"));
  const costs = useQuery({ queryKey: ["learning-costs", userId, studentId, dates],
    queryFn: () => progressApi.costs(studentId!, dates), enabled: showCosts, retry: false, refetchInterval: 10_000 });
  const revoked = Boolean(studentId && query.error instanceof FetchError && query.error.status === 404);
  useEffect(() => {
    if (revoked && studentId) purgeParentLearningCache(client, userId, studentId);
  }, [client, revoked, studentId, userId]);
  useEffect(() => {
    if (showCosts && costs.isSuccess && hash === "#chi-phi") document.getElementById("chi-phi")?.scrollIntoView({ block: "start" });
  }, [costs.isSuccess, hash, showCosts]);
  const data = query.isError ? undefined : query.data;
  const subjects = useMemo(
    () =>
      (data?.subjects ?? [])
        .filter((group) => !subject || group.id === subject)
        .map((group) => ({
          ...group,
          classes: group.classes.filter((cls) => (!classId || cls.id === classId) && (!status || cls.status === status)),
        }))
        .filter((group) => group.classes.length > 0),
    [classId, data?.subjects, status, subject]
  );
  const classes = useMemo(() => subjects.flatMap((group) => group.classes), [subjects]);
  const deepSession = params.get("sessionId");
  const review = deepSession ? classes.flatMap((cls) => cls.comments).find((item) => item.sessionId === deepSession) : undefined;
  const selectedLesson = lesson || (review?.sessionId ? { id: review.sessionId, title: review.label } : undefined);
  const pending = useMemo(
    () =>
      classes
        .flatMap((cls) => cls.pending.map((task) => ({ ...task, className: cls.name })))
        .sort((a, b) => +new Date(a.due) - +new Date(b.due)),
    [classes]
  );
  const upcoming = classes.flatMap((cls) => cls.upcoming.map((entry) => ({ ...entry, cls })))
    .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt));

  const [showAllEvaluations, setShowAllEvaluations] = useState(false);
  const studentEvalQueries = useQueries({
    queries: !studentId
      ? classes.map((cls) => ({
          queryKey: [...evaluationKeys, "student-class", cls.id, userId],
          queryFn: () => sessionEvaluationApi.listStudentClassEvaluations(cls.id, { pageSize: 50 }),
          enabled: Boolean(userId && !studentId),
          retry: false,
        }))
      : [],
  });

  const allStudentEvaluations = useMemo<LearnerEvaluationItem[]>(() => {
    if (studentId) return [];
    const merged: LearnerEvaluationItem[] = [];
    for (const q of studentEvalQueries) {
      if (q.data?.items) merged.push(...q.data.items);
    }
    return merged.sort((a, b) => {
      const ta = a.publishedAt ? +new Date(a.publishedAt) : 0;
      const tb = b.publishedAt ? +new Date(b.publishedAt) : 0;
      return tb - ta;
    });
  }, [studentEvalQueries, studentId]);

  const evaluatedStudentList = useMemo(
    () =>
      allStudentEvaluations.filter(
        (i) => i.status !== "NOT_EVALUATED_ABSENT" && i.masteryLevel && i.masteryLevel !== "NOT_EVALUATED"
      ),
    [allStudentEvaluations]
  );

  const classesWithSubject = useMemo(
    () => subjects.flatMap((s) => s.classes.map((c) => ({ ...c, subjectName: s.name }))),
    [subjects]
  );

  const studentAttendanceTotals = useMemo(() => {
    let present = 0;
    let late = 0;
    let partial = 0;
    let absent = 0;
    let excused = 0;
    let unrecorded = 0;
    for (const c of classes) {
      present += c.attendance.present;
      late += c.attendance.late;
      partial += c.attendance.partial;
      absent += c.attendance.absent;
      excused += c.attendance.excused;
      unrecorded += c.attendance.unrecorded;
    }
    return { present, late, partial, absent, excused, unrecorded };
  }, [classes]);

  const overdueTasks = useMemo(() => pending.filter((t) => t.state === "OVERDUE"), [pending]);

  const practiceGuidanceItems = useMemo(
    () =>
      allStudentEvaluations
        .filter((ev) => ev.nextPracticeContent || ev.improvementAreas.length > 0)
        .slice(0, 8),
    [allStudentEvaluations]
  );

  if (revoked) {
    return <Navigate replace to={ROUTES.PARENT.HOME} state={{ unavailableStudentId: studentId }} />;
  }

  return <div className="space-y-5">
    <header><Typography.Title level={2} className="!mb-1">{studentId ? "Tiến độ học tập" : resultsOnly ? "Kết quả học tập" : "Tổng quan học tập"}</Typography.Title>
      {data?.student && <p className="m-0 text-slate-600">{data.student.fullName}</p>}
    </header>
    <Card size="small" className={panel}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <Select allowClear placeholder="Tất cả môn học" aria-label="Môn học" value={subject} onChange={(next) => { setSubject(next); newClass(); }}
          options={data?.availableSubjects.map(({ id, name }) => ({ value: id, label: name }))} />
        <Select allowClear placeholder="Tất cả lớp" aria-label="Lớp học" value={classId} onChange={newClass}
          options={data?.availableClasses.filter((cls) => !subject || cls.subjectId === subject).map(({ id, name }) => ({ value: id, label: name }))} />
        <Select allowClear placeholder="Tất cả trạng thái" aria-label="Trạng thái học tập" value={status} onChange={setStatus}
          options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))} />
        <label className="flex items-center justify-between gap-2 text-xs">Từ ngày<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="min-w-0 rounded-md border border-slate-200 p-1.5" /></label>
        <label className="flex items-center justify-between gap-2 text-xs">Đến ngày<input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="min-w-0 rounded-md border border-slate-200 p-1.5" /></label>
      </div>
      {!validRange && <Alert className="mt-3" type="warning" title="Ngày kết thúc phải từ ngày bắt đầu trở đi." />}
      {(from || to) && validRange && <p className="mb-0 mt-2 text-xs text-slate-600">Khoảng ngày lọc lịch, nhiệm vụ, điểm đã công bố và nhận xét. Chỉ số mỗi lớp tính trên toàn bộ thời gian ghi danh.</p>}
    </Card>
    {query.isPending && <Card className={panel} loading />}
    {query.isError && <Alert showIcon type="error" title={getFriendlyErrorMessage(query.error, "Không tải được tiến độ học tập.")}
      action={<Button onClick={() => void query.refetch()}>Thử lại</Button>} />}
    {data && !studentId && !resultsOnly && (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Môn học", subjects.length],
            ["Lớp đang học", classes.filter((cls) => cls.status === "ACTIVE").length],
            ["Lớp đã hoàn thành", classes.filter((cls) => cls.status === "COMPLETED").length],
            ["Nhiệm vụ quá hạn", overdueTasks.length],
          ].map(([label, value]) => (
            <Card key={label} size="small" className={panel}>
              <p className="m-0 text-xs text-slate-600">{label}</p>
              <strong className="text-2xl text-teal-800">{value}</strong>
            </Card>
          ))}
        </div>

        {/* Row 1: Upcoming Sessions & Pending Tasks */}
        <div className="grid items-stretch gap-4 lg:grid-cols-2">
          <Card size="small" className={`${panel} h-full`} title={<><CalendarOutlined className="text-teal-600" /> Lịch học sắp tới</>}>
            {!upcoming.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có buổi học sắp tới." /> : (
              <ul className="m-0 max-h-72 list-none divide-y divide-slate-100 overflow-auto p-0">
                {upcoming.map(({ id, title, startsAt, cls }) => (
                  <li key={id} className="py-2 text-sm">
                    <Link className={textLink} to={`/student/classes/${encodeURIComponent(cls.id)}/sessions/${encodeURIComponent(id)}`}>
                      {title}
                    </Link>
                    <div className="text-xs text-slate-600">{cls.name} · {dateLabel(startsAt, true)}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card size="small" className={`${panel} h-full`} title={<><ClockCircleOutlined className="text-teal-600" /> Nhiệm vụ cần hoàn thành</>}>
            {!pending.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có nhiệm vụ cần hoàn thành." /> : (
              <ul className="m-0 max-h-72 list-none divide-y divide-slate-100 overflow-auto p-0">
                {pending.map((task) => (
                  <li key={`${task.kind}:${task.id}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <div>
                      <Link
                        className={textLink}
                        to={task.kind === "ASSIGNMENT"
                          ? `${ROUTES.STUDENT.ASSIGNMENTS}?assignmentId=${encodeURIComponent(task.id)}`
                          : `${ROUTES.STUDENT.ASSESSMENTS}?assessmentId=${encodeURIComponent(task.id)}`}
                      >
                        {task.title}
                      </Link>
                      <div className="text-xs text-slate-600">
                        {task.kind === "ASSIGNMENT" ? "Bài tập" : "Kiểm tra"} · {task.className} ·{" "}
                        {task.state === "UPCOMING" && task.opensAt ? dateLabel(task.opensAt, true) : dateLabel(task.due, true)}
                      </div>
                    </div>
                    <Tag color={task.state === "OVERDUE" ? "red" : "cyan"}>{taskLabels[task.state]}</Tag>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Row 2: Overdue Tasks & Latest Teacher Comments */}
        <div className="grid items-stretch gap-4 lg:grid-cols-2">
          <Card size="small" className={`${panel} h-full`} title={<><ExclamationCircleOutlined className="text-rose-600" /> Nhiệm vụ quá hạn</>}>
            {!overdueTasks.length ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có nhiệm vụ quá hạn." />
            ) : (
              <ul className="m-0 max-h-72 list-none divide-y divide-slate-100 overflow-auto p-0">
                {overdueTasks.map((task) => (
                  <li key={`od-${task.kind}:${task.id}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <div>
                      <Link
                        className={textLink}
                        to={task.kind === "ASSIGNMENT"
                          ? `${ROUTES.STUDENT.ASSIGNMENTS}?assignmentId=${encodeURIComponent(task.id)}`
                          : `${ROUTES.STUDENT.ASSESSMENTS}?assessmentId=${encodeURIComponent(task.id)}`}
                      >
                        {task.title}
                      </Link>
                      <div className="text-xs text-slate-600">
                        {task.kind === "ASSIGNMENT" ? "Bài tập" : "Kiểm tra"} · {task.className} · Hạn {dateLabel(task.due, true)}
                      </div>
                    </div>
                    <Tag color="red">Quá hạn</Tag>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            size="small"
            className={`${panel} h-full`}
            title={<><CommentOutlined className="text-teal-600" /> Nhận xét mới nhất của giáo viên</>}
            extra={
              <Link to={`${ROUTES.STUDENT.LEARNING}?view=results`} className="text-xs font-semibold text-teal-700">
                Kết quả học tập <ArrowRightOutlined />
              </Link>
            }
          >
            {allStudentEvaluations.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có nhận xét nào được công bố." />
            ) : (
              <div className="space-y-2.5">
                {allStudentEvaluations.slice(0, 4).map((ev) => (
                  <SessionEvaluationCard key={ev.id} evaluation={ev} mode="compact" />
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    )}

    {data && !studentId && resultsOnly && (
      <div className="space-y-4">
        {/* B. 4 Summary Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Tổng số môn học", subjects.length],
            ["Số lớp đang học", classes.filter((cls) => cls.status === "ACTIVE").length],
            ["Số lớp đã hoàn thành", classes.filter((cls) => cls.status === "COMPLETED").length],
            ["Số buổi đã được đánh giá", evaluatedStudentList.length],
          ].map(([label, value]) => (
            <Card key={label} size="small" className={panel}>
              <p className="m-0 text-xs text-slate-600">{label}</p>
              <strong className="text-2xl text-teal-800">{value}</strong>
            </Card>
          ))}
        </div>

        {/* C. 2-Column Charts: Score by Session (50%) & Attendance Donut (50%) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          <div className="min-w-0 h-full">
            <ParentChildScoreBySessionChart classes={classesWithSubject} defaultClassId={classId} />
          </div>
          <Card className="rounded-2xl border-[#D6E5E2] shadow-2xs h-full" title="Chuyên cần">
            <AttendanceDonutSvg
              present={studentAttendanceTotals.present}
              late={studentAttendanceTotals.late}
              partial={studentAttendanceTotals.partial}
              absent={studentAttendanceTotals.absent}
              excused={studentAttendanceTotals.excused}
              unrecorded={studentAttendanceTotals.unrecorded}
            />
          </Card>
        </div>

        {/* D. Unified Gradebook Summary Table */}
        <Card className={panel} title="Bảng điểm tổng hợp">
          <p className="mt-0 mb-3 text-xs text-slate-500">
            Mỗi lớp sử dụng trọng số riêng do giáo viên thiết lập. Hệ thống không gộp điểm trung bình giữa các môn học.
          </p>
          <Table
            rowKey="id"
            dataSource={classesWithSubject}
            pagination={false}
            scroll={{ x: 760 }}
            locale={{ emptyText: <Empty description="Chưa có lớp học phù hợp." /> }}
            columns={[
              { title: "Môn học", dataIndex: "subjectName", key: "subjectName" },
              { title: "Tên lớp", dataIndex: "name", key: "name", render: (v: string) => <strong>{v}</strong> },
              {
                title: "TB Bài tập",
                key: "bt",
                render: (_: unknown, c: LearningClass) => (c.scores.assignment != null ? c.scores.assignment : "Chưa có điểm"),
              },
              {
                title: "TB Kiểm tra",
                key: "kt",
                render: (_: unknown, c: LearningClass) => (c.scores.assessment != null ? c.scores.assessment : "Chưa có điểm"),
              },
              {
                title: "Điểm tổng hợp",
                key: "total",
                render: (_: unknown, c: LearningClass) =>
                  c.official?.snapshot?.score != null ? (
                    <Tag color="green" className="!m-0">{c.official.snapshot.score} (Chính thức)</Tag>
                  ) : c.scores.current != null ? (
                    <Tag color="blue" className="!m-0">
                      {c.scores.current} {c.scores.provisional ? "(Tạm tính)" : ""}
                    </Tag>
                  ) : (
                    <span className="text-slate-400">Chưa có điểm</span>
                  ),
              },
              {
                title: "Chuyên cần",
                key: "att",
                render: (_: unknown, c: LearningClass) =>
                  c.attendance.attendanceRate != null ? `${c.attendance.attendanceRate}%` : "Chưa có dữ liệu",
              },
              {
                title: "Trạng thái",
                key: "status",
                render: (_: unknown, c: LearningClass) => <Tag color="cyan">{statusLabels[c.status]}</Tag>,
              },
              {
                title: "",
                key: "action",
                render: (_: unknown, c: LearningClass) => (
                  <Link
                    to={`/student/classes/${encodeURIComponent(c.id)}?tab=gradebook`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700"
                  >
                    Xem chi tiết <ArrowRightOutlined />
                  </Link>
                ),
              },
            ]}
          />
        </Card>

        {/* E. Teacher Evaluations & Qualitative Distribution */}
        {evaluatedStudentList.length > 0 && (() => {
          const masteryCounts = MASTERY_NEW_LEVELS.map((lvl) => ({
            level: lvl,
            label: MASTERY_LABELS[lvl],
            count: evaluatedStudentList.filter((i) => i.masteryLevel === lvl).length,
          }));
          const attitudeCounts = ATTITUDE_NEW_LEVELS.map((lvl) => ({
            level: lvl,
            label: ATTITUDE_LABELS[lvl],
            count: evaluatedStudentList.filter((i) => i.attitudeLevel === lvl).length,
          }));
          const maxCount = Math.max(1, ...masteryCounts.map((c) => c.count), ...attitudeCounts.map((c) => c.count));
          return (
            <Card size="small" className={panel} title={`Phân bố đánh giá sau buổi học (${evaluatedStudentList.length} buổi)`}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 mb-2">Mức độ tiếp thu kiến thức</div>
                  {masteryCounts.map((row) => (
                    <div key={row.level} className="space-y-0.5 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>{row.label}</span>
                        <strong className="text-slate-900">{row.count}</strong>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-teal-600" style={{ width: `${(row.count / maxCount) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 mb-2">Ý thức & thái độ học tập</div>
                  {attitudeCounts.map((row) => (
                    <div key={row.level} className="space-y-0.5 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>{row.label}</span>
                        <strong className="text-slate-900">{row.count}</strong>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-blue-600" style={{ width: `${(row.count / maxCount) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          );
        })()}

        <Card
          className={panel}
          title={`Nhận xét và đánh giá của giáo viên (${allStudentEvaluations.length})`}
          extra={
            allStudentEvaluations.length > 5 && (
              <Button size="small" type="link" onClick={() => setShowAllEvaluations(!showAllEvaluations)}>
                {showAllEvaluations ? "Thu gọn" : `Xem tất cả (${allStudentEvaluations.length})`}
              </Button>
            )
          }
        >
          {allStudentEvaluations.length === 0 ? (
            <Empty description="Chưa có nhận xét nào được giáo viên công bố." image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            <div className="space-y-3">
              {(showAllEvaluations ? allStudentEvaluations : allStudentEvaluations.slice(0, 5)).map((ev) => (
                <SessionEvaluationCard key={ev.id} evaluation={ev} mode="full" />
              ))}
            </div>
          )}
        </Card>

        {/* F. Practice & Improvement Guidance */}
        <Card className={panel} title="Nội dung cần cải thiện và hướng dẫn luyện tập">
          {practiceGuidanceItems.length === 0 ? (
            <Empty description="Chưa có hướng dẫn luyện tập nào từ giáo viên." image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            <div className="space-y-2.5">
              {practiceGuidanceItems.map((ev) => (
                <div key={`guide-${ev.id}`} className="rounded-xl border border-teal-100 bg-teal-50/30 p-3 text-xs space-y-1">
                  <div className="font-semibold text-slate-900">
                    {ev.className} · {ev.sessionNumber ? `Buổi ${ev.sessionNumber}` : ev.sessionTitle || "Buổi học"}
                  </div>
                  {ev.nextPracticeContent && (
                    <div className="text-teal-900">
                      <strong>Hướng dẫn luyện tập:</strong> {ev.nextPracticeContent}
                    </div>
                  )}
                  {ev.improvementAreas.length > 0 && (
                    <div className="text-amber-900">
                      <strong>Cần cải thiện:</strong> {ev.improvementAreas.join(", ")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    )}

    {data && studentId && <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[["Môn học", subjects.length], ["Lớp đang học", classes.filter((cls) => cls.status === "ACTIVE").length],
          ["Lớp đã hoàn thành", classes.filter((cls) => cls.status === "COMPLETED").length], ["Nhiệm vụ quá hạn", pending.filter(({ state }) => state === "OVERDUE").length]].map(([label, value]) =>
          <Card key={label} size="small" className={panel}><p className="m-0 text-xs text-slate-600">{label}</p><strong className="text-2xl text-teal-800">{value}</strong></Card>)}
      </div>
      {!resultsOnly && <div className="grid items-start gap-3 lg:grid-cols-2">
        <Card size="small" className={panel} title={<><CalendarOutlined /> Lịch học sắp tới</>}>
          {!upcoming.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có buổi học sắp tới." /> : <ul className="m-0 max-h-72 list-none divide-y divide-slate-100 overflow-auto p-0">
            {upcoming.map(({ id, title, startsAt, cls }) => <li key={id} className="py-2 text-sm">
              {studentId ? <Button aria-label={`Chi tiết lịch ${title}`} type="link" className="!h-auto !p-0" onClick={() => setLesson({ id, title })}>{title}</Button>
                : <Link className={textLink} to={`${classUrl(cls.id)}?sessionId=${encodeURIComponent(id)}`}>{title}</Link>}
              <div className="text-xs text-slate-600">{cls.name} · {dateLabel(startsAt, true)}</div>
            </li>)}
          </ul>}
        </Card>
        <Card size="small" className={panel} title={<><ClockCircleOutlined /> Nhiệm vụ cần hoàn thành</>}>
          {!pending.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có nhiệm vụ trong bộ lọc này." /> : <ul className="m-0 max-h-72 list-none divide-y divide-slate-100 overflow-auto p-0">
            {pending.map((task) => <li key={`${task.kind}:${task.id}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
              <div>{studentId ? <strong>{task.title}</strong> : <Link className={textLink} to={task.kind === "ASSIGNMENT"
                ? `${ROUTES.STUDENT.ASSIGNMENTS}?assignmentId=${encodeURIComponent(task.id)}`
                : `${ROUTES.STUDENT.ASSESSMENTS}?assessmentId=${encodeURIComponent(task.id)}`}>{task.title}</Link>}
                <div className="text-xs text-slate-600">{task.kind === "ASSIGNMENT" ? "Bài tập" : "Kiểm tra"} · {task.className} · {task.state === "UPCOMING" && task.opensAt ? dateLabel(task.opensAt, true) : dateLabel(task.due, true)}</div>
              </div><Tag color={task.state === "OVERDUE" ? "red" : "cyan"}>{taskLabels[task.state]}</Tag>
            </li>)}
          </ul>}
        </Card>
      </div>}
      {!subjects.length && <Card className={panel}><Empty description="Chưa có lớp phù hợp với bộ lọc." /></Card>}
      {subjects.map((group) => <section key={group.id ?? "other"} className="space-y-3">
        <h3 className="m-0 text-lg font-semibold text-teal-950">{group.name}</h3>
        {group.classes.map((cls) => <ClassCard key={cls.id} cls={cls} studentId={studentId} onLesson={(id, title) => setLesson({ id, title })} />)}
      </section>)}
    </>}
    {data && studentId && (!subject || classId) && !status && !from && !to && <>
      <ParentAssignmentsSection studentId={studentId} classId={classId} />
      <ParentAssessmentsSection studentId={studentId} classId={classId} />
    </>}
    {showCosts && <Card id="chi-phi" className={`${panel} scroll-mt-4`} title="Chi phí học tập" loading={costs.isPending}>
      {costs.isError && <Alert type="warning" showIcon title={getFriendlyErrorMessage(costs.error, "Không tải được chi phí học tập.")} />}
      {!costs.isError && costs.data && <>
        <dl className="m-0 grid grid-cols-2 gap-2 lg:grid-cols-3">{currencyFields.map(([key, label]) => <div className="rounded-lg bg-teal-50 p-3" key={key}>
          <dt className="text-xs text-slate-600">{label}</dt><dd className="m-0 break-words font-semibold">{formatVND(costs.data.totals[key])}</dd>
        </div>)}</dl>
        {(from || to) && validRange && <p className="mb-0 mt-2 text-xs text-slate-600">Chi phí lọc theo ngày ghi danh gốc.</p>}
        {costs.data.rowsByEnrollment.length > 0 && <Collapse className="mt-3" destroyOnHidden items={[{ key: "classes", label: "Chi phí từng lớp",
          children: <ul className="pl-4 text-sm">{costs.data.rowsByEnrollment.map((row) => <li className="my-2" key={row.enrollmentId}>
            <strong>{row.className}</strong>{row.transferred ? <span> · Đã chuyển lớp (0đ cộng trùng)</span>
              : <p className="m-0 text-slate-600">{currencyFields.map(([key, label]) => `${label} ${formatVND(row[key])}`).join(" · ")}</p>}
          </li>)}</ul> }]} />}
      </>}
    </Card>}
    {data && studentId && selectedLesson && <Modal open title={selectedLesson.title} footer={null} width={760} onCancel={() => { setLesson(undefined); if (deepSession) newClass(classId); }}>
      <SessionTabs key={selectedLesson.id} items={[
        { key: "content", label: "Nội dung", children: <SessionLearningPanel sessionId={selectedLesson.id} studentId={studentId} /> },
        { key: "materials", label: "Tài liệu", children: <SessionMaterials sessionId={selectedLesson.id} studentId={studentId} /> },
        { key: "assignments", label: "Bài tập", children: <ParentAssignmentsSection studentId={studentId} sessionId={selectedLesson.id} /> },
        { key: "assessments", label: "Kiểm tra", children: <ParentAssessmentsSection studentId={studentId} sessionId={selectedLesson.id} /> },
        { key: "evaluation", label: "Nhận xét", children: <ParentEvaluationsSection studentId={studentId} sessionId={selectedLesson.id} /> },
      ]} />
    </Modal>}
  </div>;
}
