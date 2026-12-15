import { useState } from "react";
import { Alert, Button, Card, Empty, Pagination, Select, Skeleton, Tag } from "antd";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiClient } from "../../api/apiClient";
import { ROUTES } from "../../routes/routePaths";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const metricsLabels = {
  activeClasses: "Lớp đang giảng dạy",
  activeStudents: "Học sinh đang học",
  assignments: "Bài tập đã giao",
  pendingAssignments: "Bài tập chờ chấm",
  assessments: "Bài kiểm tra đã tổ chức",
  pendingAssessments: "Bài kiểm tra chờ chấm",
  incompleteEvaluations: "Buổi chưa hoàn thành đánh giá",
  overdueEvaluations: "Buổi quá hạn đánh giá 24 giờ",
  incompleteFinalizations: "Lớp chưa hoàn thành tổng kết",
  finalizationsNeedingUpdate: "Tổng kết cần cập nhật",
} as const;
type Metric = keyof typeof metricsLabels;
type Metadata = { id: string; name: string; teacherId: string; teacherName: string; subjectId: string; subjectName: string };
type Row = Metadata & {
  status: string; counts: Record<Metric, number>;
  next: { assignment: { id: string; title: string } | null; assessment: { id: string; title: string } | null;
    evaluation: { sessionId: string; title: string; overdue24h: boolean } | null };
};
type Overview = { items: Row[]; metrics: Record<Metric, number>; total: number; pageSize: number; filters: Metadata[] };
type Filters = { teacherId?: string; subjectId?: string; classId?: string; status?: string; from?: string; to?: string };
const STATUS = { OPEN: "Sắp học", IN_PROGRESS: "Đang dạy", COMPLETED: "Đã hoàn thành" } as const;
const jade = "min-w-0 rounded-2xl border-teal-100 shadow-sm";
const link = "text-sm font-semibold text-teal-800 hover:underline";
const metrics = Object.keys(metricsLabels) as Metric[];
const teacherMetrics: Metric[] = ["pendingAssignments", "pendingAssessments", "incompleteEvaluations", "overdueEvaluations", "incompleteFinalizations", "finalizationsNeedingUpdate"];

function getOverview(role: "admin" | "teacher", page: number, filters: Filters) {
  const params = new URLSearchParams({ page: String(page) });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  if (role === "admin" && !Object.values(filters).some(Boolean) && page === 1) params.set("options", "true");
  return apiClient<Overview>(`/${role}/learning/${role === "admin" ? "overview" : "work-items"}?${params}`);
}

function teacherUrl(id: string, tab: string, target?: string, targetKey?: string) {
  const params = new URLSearchParams({ tab });
  if (target && targetKey) params.set(targetKey, target);
  return `${ROUTES.TEACHER.CLASS_DETAIL.replace(":classId", id)}?${params}`;
}

const uniqueOptions = (rows: Metadata[], value: keyof Metadata, label: keyof Metadata) =>
  [...new Map(rows.map((row) => [row[value], { value: row[value], label: row[label] || "Chưa cập nhật" }])).values()];

export default function TeachingOverview({ role }: { role: "admin" | "teacher" }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(1);
  const invalidRange = Boolean(filters.from && filters.to && filters.from > filters.to);
  const overview = useQuery({ queryKey: ["teaching-overview", role, userId, page, filters],
    queryFn: () => getOverview(role, page, filters), enabled: !invalidRange, retry: false, staleTime: 20_000 });
  const filterData = useQuery({ queryKey: ["teaching-overview", role, userId, 1, {}],
    queryFn: () => getOverview(role, 1, {}), enabled: role === "admin", retry: false, staleTime: 60_000 });
  const rows = filterData.data?.filters || [];
  const set = (key: keyof Filters, value?: string) => {
    setFilters((prev) => ({ ...prev, ...(key === "teacherId" || key === "subjectId" ? { classId: undefined } : {}), [key]: value }));
    setPage(1);
  };

  return <Card className={jade} title={role === "admin" ? "Hoạt động giảng dạy và học tập" : "Công việc cần xử lý"}>
    <div className="space-y-4">
      {role === "admin" && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <Select showSearch allowClear optionFilterProp="label" placeholder="Tất cả giáo viên" aria-label="Giáo viên" value={filters.teacherId} onChange={(value) => set("teacherId", value)} options={uniqueOptions(rows, "teacherId", "teacherName")} />
        <Select showSearch allowClear optionFilterProp="label" placeholder="Tất cả môn" aria-label="Môn học" value={filters.subjectId} onChange={(value) => set("subjectId", value)} options={uniqueOptions(rows, "subjectId", "subjectName")} />
        <Select showSearch allowClear optionFilterProp="label" placeholder="Tất cả lớp" aria-label="Lớp học" value={filters.classId} onChange={(value) => set("classId", value)} options={uniqueOptions(rows.filter((row) => (!filters.teacherId || row.teacherId === filters.teacherId) && (!filters.subjectId || row.subjectId === filters.subjectId)), "id", "name")} />
        <Select allowClear placeholder="Tất cả trạng thái" aria-label="Trạng thái lớp" value={filters.status} onChange={(value) => set("status", value)} options={Object.entries(STATUS).map(([value, label]) => ({ value, label }))} />
        <label className="flex items-center justify-between gap-2 text-sm">Từ ngày<input type="date" className="rounded border border-slate-200 p-1" value={filters.from || ""} onChange={(event) => set("from", event.target.value)} /></label>
        <label className="flex items-center justify-between gap-2 text-sm">Đến ngày<input type="date" className="rounded border border-slate-200 p-1" value={filters.to || ""} onChange={(event) => set("to", event.target.value)} /></label>
      </div>}
      {invalidRange && <Alert type="warning" title="Ngày kết thúc phải từ ngày bắt đầu trở đi." />}
      {!invalidRange && overview.isPending && <Skeleton active />}
      {overview.isError && <Alert showIcon type="error" title={getFriendlyErrorMessage(overview.error, "Không tải được dữ liệu học tập.")}
        action={<Button onClick={() => void overview.refetch()}>Thử lại</Button>} />}
      {!invalidRange && overview.isSuccess && <>
        <dl className="m-0 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          {(role === "admin" ? metrics : teacherMetrics).map((key) => <div key={key} className="rounded-lg bg-teal-50 p-2.5">
            <dt className="text-xs text-slate-600">{metricsLabels[key]}</dt><dd className="m-0 text-lg font-semibold text-teal-900">{overview.data.metrics[key]}</dd>
          </div>)}
        </dl>
        {overview.data.items.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={role === "admin" ? "Chưa có lớp phù hợp." : "Chưa có công việc cần xử lý."} />}
        {overview.data.items.length > 0 && <ul className="m-0 list-none divide-y divide-slate-100 p-0">
          {overview.data.items.map((row) => {
            const adminPath = ROUTES.ADMIN.CLASS_DETAIL.replace(":classId", row.id);
            return <li key={row.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link className={link} to={role === "admin" ? adminPath : teacherUrl(row.id, "overview")}>{row.name}</Link>
                <Tag color="cyan">{STATUS[row.status as keyof typeof STATUS]}</Tag><span className="text-xs text-slate-600">{row.subjectName}{role === "admin" && row.teacherName ? ` · ${row.teacherName}` : ""}</span>
              </div>
              {role === "admin" ? <div className="flex flex-wrap gap-x-4 gap-y-2">
                <Link className={link} to={`${adminPath}#bai-tap`}>Bài tập ({row.counts.pendingAssignments} chờ chấm)</Link>
                <Link className={link} to={`${adminPath}#kiem-tra`}>Kiểm tra ({row.counts.pendingAssessments} chờ chấm)</Link>
                <Link className={link} to={`${adminPath}#danh-gia`}>Đánh giá ({row.counts.incompleteEvaluations} buổi còn thiếu)</Link>
                <Link className={link} to={`${adminPath}#bang-diem`}>Bảng điểm ({row.counts.finalizationsNeedingUpdate} cần cập nhật)</Link>
              </div> : <div className="flex flex-col items-start gap-1.5">
                {row.next.assignment && <Link className={link} to={teacherUrl(row.id, "assignments", row.next.assignment.id, "assignmentId")}>
                  Chấm bài tập · {row.next.assignment.title} ({row.counts.pendingAssignments} bài nộp trong lớp)</Link>}
                {row.next.assessment && <Link className={link} to={teacherUrl(row.id, "assessments", row.next.assessment.id, "assessmentId")}>
                  Chấm kiểm tra · {row.next.assessment.title} ({row.counts.pendingAssessments} lượt trong lớp)</Link>}
                {row.next.evaluation && <Link className={link} to={teacherUrl(row.id, "evaluations", row.next.evaluation.sessionId, "sessionId")}>
                  {row.next.evaluation.overdue24h ? "Đánh giá quá hạn" : "Hoàn thành đánh giá"} · {row.next.evaluation.title}</Link>}
                {(row.counts.incompleteFinalizations > 0 || row.counts.finalizationsNeedingUpdate > 0) && <Link className={link} to={teacherUrl(row.id, "gradebook")}>Xử lý tổng kết</Link>}
              </div>}
            </li>;
          })}
        </ul>}
        {overview.data.total > overview.data.pageSize && <Pagination current={page} total={overview.data.total} pageSize={overview.data.pageSize} showSizeChanger={false} onChange={setPage} />}
      </>}
    </div>
  </Card>;
}
