import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, Card, DatePicker, Empty, Select, Skeleton, Table, Tabs, Tag } from "antd";
import { ArrowRightOutlined, WarningOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { progressApi, type RatingSeries } from "../learning/progressApi";
import ParentChildScoreBySessionChart from "./ParentChildScoreBySessionChart";
import {
  ATTITUDE_LABELS,
  ATTITUDE_NEW_LEVELS,
  MASTERY_LABELS,
  MASTERY_NEW_LEVELS,
  evaluationKeys,
  sessionEvaluationApi,
} from "../learning/sessionEvaluationApi";
import SessionEvaluationCard from "../learning/SessionEvaluationCard";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { RangePicker } = DatePicker;

const classTabUrl = (studentId: string, classId: string, tab: string) =>
  `${ROUTES.PARENT.CHILD_CLASS_DETAIL
    .replace(":studentId", encodeURIComponent(studentId))
    .replace(":classId", encodeURIComponent(classId))}?tab=${tab}`;

type DatePreset = "ALL" | "WEEK" | "MONTH" | "CUSTOM";

export default function ParentChildDashboard({ studentId }: { studentId: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const [subjectId, setSubjectId] = useState<string>("ALL");
  const [classId, setClassId] = useState<string>("ALL");
  const [datePreset, setDatePreset] = useState<DatePreset>("ALL");
  const [customRange, setCustomRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [evalClassFilter, setEvalClassFilter] = useState<string>("ALL");

  const dateFilter = useMemo(() => {
    if (datePreset === "WEEK") {
      return { from: dayjs().startOf("week").toISOString(), to: dayjs().endOf("week").toISOString() };
    }
    if (datePreset === "MONTH") {
      return { from: dayjs().startOf("month").toISOString(), to: dayjs().endOf("month").toISOString() };
    }
    if (datePreset === "CUSTOM" && customRange?.[0] && customRange?.[1]) {
      return { from: customRange[0].startOf("day").toISOString(), to: customRange[1].endOf("day").toISOString() };
    }
    return {};
  }, [datePreset, customRange]);

  const progressQuery = useQuery({
    queryKey: ["parent-child-dashboard", viewerId, studentId, subjectId, classId, dateFilter.from, dateFilter.to],
    queryFn: () =>
      progressApi.overview(
        {
          subjectId: subjectId === "ALL" ? undefined : subjectId,
          classId: classId === "ALL" ? undefined : classId,
          from: dateFilter.from,
          to: dateFilter.to,
        },
        studentId
      ),
    retry: false,
  });

  const evalQuery = useQuery({
    queryKey: [...evaluationKeys, "parent-dashboard", viewerId, studentId, evalClassFilter],
    queryFn: () =>
      sessionEvaluationApi.listParentChildEvaluations(studentId, {
        classId: evalClassFilter === "ALL" ? undefined : evalClassFilter,
        pageSize: 50,
      }),
    retry: false,
  });

  const classes = useMemo(
    () => (progressQuery.data?.subjects ?? []).flatMap((s) => s.classes.map((c) => ({ ...c, subjectName: s.name }))),
    [progressQuery.data?.subjects]
  );

  // Aggregate real KPI metrics (never averages grades across classes!)
  const kpis = useMemo(() => {
    let sessionsAttended = 0;
    let present = 0;
    let late = 0;
    let partial = 0;
    let absent = 0;
    let excused = 0;
    let unrecorded = 0;
    let assignmentDone = 0;
    let assignmentTotal = 0;
    let assessmentDone = 0;
    let assessmentTotal = 0;
    let overdueCount = 0;
    let activeClasses = 0;

    for (const c of classes) {
      if (c.status === "ACTIVE") activeClasses += 1;
      present += c.attendance.present;
      late += c.attendance.late;
      partial += c.attendance.partial;
      absent += c.attendance.absent;
      excused += c.attendance.excused;
      unrecorded += c.attendance.unrecorded;
      sessionsAttended += c.attendance.present + c.attendance.late + c.attendance.partial;
      assignmentDone += c.assignment.completed;
      assignmentTotal += c.assignment.total;
      assessmentDone += c.assessment.completed;
      assessmentTotal += c.assessment.total;
      overdueCount += c.pending.filter((t) => t.state === "OVERDUE").length;
    }

    const gradedAtt = present + late + partial + absent + excused;
    const attendanceRate = gradedAtt > 0 ? Math.round(((present + late + partial) / gradedAtt) * 100) : null;

    return {
      totalClasses: classes.length,
      activeClasses,
      sessionsAttended,
      attendanceRate,
      present,
      late,
      partial,
      absent,
      excused,
      unrecorded,
      assignmentDone,
      assignmentTotal,
      assessmentDone,
      assessmentTotal,
      overdueCount,
      commentsCount: evalQuery.data?.total ?? 0,
    };
  }, [classes, evalQuery.data?.total]);

  const attentionItems = useMemo(
    () => classes.flatMap((c) => c.pending.map((t) => ({ ...t, className: c.name }))),
    [classes]
  );

  const skillTrends = useMemo(() => {
    const all: RatingSeries[] = [];
    for (const c of classes) {
      for (const s of [...c.skills, ...c.objectives]) {
        all.push({ ...s, label: `${s.label} (${c.name})` });
      }
    }
    return all;
  }, [classes]);

  if (progressQuery.isPending) {
    return <Skeleton active paragraph={{ rows: 6 }} />;
  }

  if (progressQuery.isError) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không tải được dashboard học tập của con"
        description={getFriendlyErrorMessage(progressQuery.error, "Vui lòng thử lại sau.")}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Filters Bar */}
      <Card size="small" className="rounded-2xl border-teal-100 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={subjectId}
            onChange={(val) => {
              setSubjectId(val);
              setClassId("ALL");
            }}
            style={{ minWidth: 165 }}
            options={[
              { value: "ALL", label: "Tất cả môn học" },
              ...(progressQuery.data?.availableSubjects ?? []).map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
          <Select
            value={classId}
            onChange={setClassId}
            style={{ minWidth: 185 }}
            options={[
              { value: "ALL", label: "Tất cả lớp học" },
              ...(progressQuery.data?.availableClasses ?? [])
                .filter((c) => subjectId === "ALL" || c.subjectId === subjectId)
                .map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <Select
            value={datePreset}
            onChange={(val) => setDatePreset(val as DatePreset)}
            style={{ width: 155 }}
            options={[
              { value: "ALL", label: "Toàn bộ thời gian" },
              { value: "WEEK", label: "Tuần này" },
              { value: "MONTH", label: "Tháng này" },
              { value: "CUSTOM", label: "Tùy chỉnh ngày" },
            ]}
          />
          {datePreset === "CUSTOM" && (
            <RangePicker
              value={customRange}
              onChange={(val) => setCustomRange(val)}
              format="DD/MM/YYYY"
            />
          )}
        </div>
      </Card>

      <Tabs
        defaultActiveKey="overview"
        className="font-medium"
        items={[
          {
            key: "overview",
            label: "Tổng quan",
            children: (
              <div className="space-y-4 pt-2">
                {/* 8 KPI Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile label="Tổng lớp đã đăng ký" value={kpis.totalClasses} />
                  <StatTile label="Lớp đang học" value={kpis.activeClasses} accent="teal" />
                  <StatTile label="Buổi đã tham gia" value={kpis.sessionsAttended} />
                  <StatTile label="Tỷ lệ chuyên cần" value={kpis.attendanceRate != null ? `${kpis.attendanceRate}%` : "—"} accent="emerald" />
                  <StatTile label="Bài tập hoàn thành" value={`${kpis.assignmentDone}/${kpis.assignmentTotal}`} />
                  <StatTile label="Kiểm tra hoàn thành" value={`${kpis.assessmentDone}/${kpis.assessmentTotal}`} />
                  <StatTile label="Nhiệm vụ quá hạn" value={kpis.overdueCount} accent={kpis.overdueCount > 0 ? "rose" : undefined} />
                  <StatTile label="Nhận xét đã công bố" value={kpis.commentsCount} accent="blue" />
                </div>

                {/* 2-Column Chart Row: Score by Session (50%) & Attendance Donut (50%) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                  <div className="min-w-0 h-full">
                    <ParentChildScoreBySessionChart
                      studentId={studentId}
                      classes={classes}
                      defaultClassId={classId !== "ALL" ? classId : undefined}
                    />
                  </div>
                  <Card className="rounded-2xl border-[#D6E5E2] shadow-2xs h-full" title="Chuyên cần">
                    <AttendanceDonutSvg
                      present={kpis.present}
                      late={kpis.late}
                      partial={kpis.partial}
                      absent={kpis.absent}
                      excused={kpis.excused}
                      unrecorded={kpis.unrecorded}
                    />
                  </Card>
                </div>

                {/* Qualitative Evaluation Distribution (FIX 14) */}
                {(() => {
                  const evalItems = evalQuery.data?.items ?? [];
                  const evaluatedList = evalItems.filter(
                    (i) => i.status !== "NOT_EVALUATED_ABSENT" && i.masteryLevel && i.masteryLevel !== "NOT_EVALUATED"
                  );
                  if (evaluatedList.length === 0) return null;
                  const masteryCounts = MASTERY_NEW_LEVELS.map((lvl) => ({
                    level: lvl,
                    label: MASTERY_LABELS[lvl],
                    count: evaluatedList.filter((i) => i.masteryLevel === lvl).length,
                  }));
                  const attitudeCounts = ATTITUDE_NEW_LEVELS.map((lvl) => ({
                    level: lvl,
                    label: ATTITUDE_LABELS[lvl],
                    count: evaluatedList.filter((i) => i.attitudeLevel === lvl).length,
                  }));
                  const maxCount = Math.max(1, ...masteryCounts.map((c) => c.count), ...attitudeCounts.map((c) => c.count));
                  return (
                    <Card
                      size="small"
                      className="rounded-2xl border-[#D6E5E2] shadow-2xs"
                      title={`Thống kê đánh giá sau buổi học (${evaluatedList.length} buổi đã đánh giá)`}
                    >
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

                {/* Legacy Skill & Objective Progress (only shown if historical data exists) */}
                {skillTrends.length > 0 && (
                  <Card className="rounded-2xl border-[#D6E5E2] shadow-2xs" title="Tiến bộ kiến thức và kỹ năng (lịch sử)">
                    <div className="flex flex-wrap gap-2">
                      {skillTrends.map((s) => (
                        <Tag
                          key={s.id}
                          color={
                            s.trend === "IMPROVING"
                              ? "green"
                              : s.trend === "NEEDS_ATTENTION"
                                ? "orange"
                                : s.trend === "STABLE"
                                  ? "blue"
                                  : "default"
                          }
                        >
                          {s.label}:{" "}
                          {s.samples.length < 2
                            ? "Chưa đủ dữ liệu (cần ≥2 lần đánh giá)"
                            : s.trend === "IMPROVING"
                              ? "Đang tiến bộ"
                              : s.trend === "NEEDS_ATTENTION"
                                ? "Cần chú ý"
                                : "Ổn định"}
                        </Tag>
                      ))}
                    </div>
                  </Card>
                )}

                {/* Parent Attention Area */}
                <Card
                  className="rounded-2xl border-amber-200 bg-amber-50/30 shadow-2xs"
                  title={<span className="inline-flex items-center gap-1.5 text-amber-900"><WarningOutlined /> Phụ huynh cần quan tâm</span>}
                >
                  {attentionItems.length === 0 && kpis.absent === 0 ? (
                    <div className="text-xs text-slate-600">Không có nhiệm vụ quá hạn hoặc buổi vắng nào cần lưu ý.</div>
                  ) : (
                    <div className="space-y-2">
                      {kpis.absent > 0 && (
                        <Alert
                          type="warning"
                          showIcon
                          title={`Có ${kpis.absent} buổi học ghi nhận vắng mặt. Hãy xem chi tiết ở tab Chuyên cần.`}
                        />
                      )}
                      {attentionItems.slice(0, 8).map((t) => (
                        <Link
                          key={t.id}
                          to={classTabUrl(studentId, t.classId, t.kind === "ASSIGNMENT" ? "assignments" : "assessments")}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-100 bg-white px-3 py-2 text-xs hover:border-teal-300"
                        >
                          <div>
                            <strong className="text-slate-900">{t.title}</strong>
                            <span className="ml-2 text-slate-500">{t.className} · Hạn {dayjs(t.due).format("DD/MM HH:mm")}</span>
                          </div>
                          <Tag color={t.state === "OVERDUE" ? "red" : t.state === "REVISION" ? "orange" : "blue"} className="!m-0">
                            {t.state === "OVERDUE"
                              ? "Quá hạn"
                              : t.state === "REVISION"
                                ? "Yêu cầu làm lại"
                                : t.kind === "ASSIGNMENT"
                                  ? "Chưa nộp BT"
                                  : "Chưa làm KT"}
                          </Tag>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            ),
          },
          {
            key: "gradebook",
            label: "Bảng điểm",
            children: (
              <Card className="mt-2 rounded-2xl border-teal-100 shadow-2xs" title="Bảng điểm tổng hợp theo từng lớp">
                <p className="mt-0 mb-3 text-xs text-slate-500">
                  Mỗi lớp được tính theo trọng số riêng của giáo viên. Hệ thống không gộp điểm trung bình giữa các lớp khác nhau.
                </p>
                <Table
                  rowKey="id"
                  dataSource={classes}
                  pagination={false}
                  scroll={{ x: 760 }}
                  locale={{ emptyText: <Empty description="Chưa có lớp học nào." /> }}
                  columns={[
                    { title: "Môn học", dataIndex: "subjectName", key: "subjectName" },
                    { title: "Lớp học", dataIndex: "name", key: "name", render: (v) => <strong>{v}</strong> },
                    { title: "TB Bài tập", key: "bt", render: (_, c) => c.scores.assignment ?? "—" },
                    { title: "TB Kiểm tra", key: "kt", render: (_, c) => c.scores.assessment ?? "—" },
                    {
                      title: "Tổng hợp",
                      key: "total",
                      render: (_, c) => <strong className="text-teal-800">{c.scores.current ?? "—"}</strong>,
                    },
                    {
                      title: "Chuyên cần",
                      key: "att",
                      render: (_, c) => (c.attendance.attendanceRate != null ? `${c.attendance.attendanceRate}%` : "—"),
                    },
                    {
                      title: "Trạng thái",
                      key: "state",
                      render: (_, c) =>
                        c.official ? (
                          <Tag color="green">Chính thức</Tag>
                        ) : c.scores.provisional ? (
                          <Tag color="gold">Tạm tính</Tag>
                        ) : (
                          <Tag>Chưa có điểm</Tag>
                        ),
                    },
                    {
                      title: "",
                      key: "action",
                      render: (_, c) => (
                        <Link
                          to={classTabUrl(studentId, c.id, "gradebook")}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700"
                        >
                          Xem chi tiết <ArrowRightOutlined />
                        </Link>
                      ),
                    },
                  ]}
                />
              </Card>
            ),
          },
          {
            key: "attendance",
            label: "Chuyên cần",
            children: (
              <div className="space-y-4 pt-2">
                <Card className="rounded-2xl border-teal-100 shadow-2xs" title="Phân bố chuyên cần toàn bộ lớp đã chọn">
                  <AttendanceDonutSvg
                    present={kpis.present}
                    late={kpis.late}
                    partial={kpis.partial}
                    absent={kpis.absent}
                    excused={kpis.excused}
                    unrecorded={kpis.unrecorded}
                  />
                </Card>
                <Card className="rounded-2xl border-teal-100 shadow-2xs" title="Chuyên cần theo từng lớp">
                  <Table
                    rowKey="id"
                    dataSource={classes}
                    pagination={false}
                    scroll={{ x: 640 }}
                    columns={[
                      { title: "Lớp học", dataIndex: "name", key: "name" },
                      { title: "Có mặt", key: "p", render: (_, c) => c.attendance.present },
                      { title: "Đi muộn", key: "l", render: (_, c) => c.attendance.late },
                      { title: "Một phần", key: "pa", render: (_, c) => c.attendance.partial },
                      { title: "Vắng", key: "a", render: (_, c) => c.attendance.absent },
                      { title: "Vắng phép", key: "e", render: (_, c) => c.attendance.excused },
                      { title: "Chưa ghi nhận", key: "u", render: (_, c) => c.attendance.unrecorded },
                      {
                        title: "Tỷ lệ",
                        key: "rate",
                        render: (_, c) => (c.attendance.attendanceRate != null ? `${c.attendance.attendanceRate}%` : "—"),
                      },
                    ]}
                  />
                </Card>
              </div>
            ),
          },
          {
            key: "evaluations",
            label: "Nhận xét & Đánh giá",
            children: (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap gap-2">
                  <Select
                    value={evalClassFilter}
                    onChange={setEvalClassFilter}
                    style={{ minWidth: 200 }}
                    options={[
                      { value: "ALL", label: "Tất cả lớp học" },
                      ...classes.map((c) => ({ value: c.id, label: c.name })),
                    ]}
                  />
                </div>
                {evalQuery.isPending ? (
                  <Card loading className="rounded-2xl border-teal-100" />
                ) : (evalQuery.data?.items ?? []).length === 0 ? (
                  <Card className="rounded-2xl border-teal-100">
                    <Empty description="Chưa có nhận xét nào được giáo viên công bố." />
                  </Card>
                ) : (
                  <div className="space-y-4">
                    {(() => {
                      const evalItems = evalQuery.data!.items;
                      const evaluatedList = evalItems.filter(
                        (i) => i.status !== "NOT_EVALUATED_ABSENT" && i.masteryLevel && i.masteryLevel !== "NOT_EVALUATED"
                      );
                      const masteryCounts = MASTERY_NEW_LEVELS.map((lvl) => ({
                        level: lvl,
                        label: MASTERY_LABELS[lvl],
                        count: evaluatedList.filter((i) => i.masteryLevel === lvl).length,
                      }));
                      const attitudeCounts = ATTITUDE_NEW_LEVELS.map((lvl) => ({
                        level: lvl,
                        label: ATTITUDE_LABELS[lvl],
                        count: evaluatedList.filter((i) => i.attitudeLevel === lvl).length,
                      }));
                      const maxCount = Math.max(
                        1,
                        ...masteryCounts.map((c) => c.count),
                        ...attitudeCounts.map((c) => c.count)
                      );
                      return (
                        <Card size="small" className="rounded-2xl border-teal-100 shadow-2xs" title={`Thống kê đánh giá sau buổi học (${evaluatedList.length} buổi đã đánh giá)`}>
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
                                    <div
                                      className="h-full rounded-full bg-teal-600"
                                      style={{ width: `${(row.count / maxCount) * 100}%` }}
                                    />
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
                                    <div
                                      className="h-full rounded-full bg-blue-600"
                                      style={{ width: `${(row.count / maxCount) * 100}%` }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </Card>
                      );
                    })()}
                    <div className="space-y-3">
                      {evalQuery.data!.items.map((ev) => (
                        <SessionEvaluationCard key={ev.id} evaluation={ev} mode="full" />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}

function StatTile({ label, value, accent }: { label: string; value: string | number; accent?: "teal" | "emerald" | "rose" | "blue" }) {
  const color =
    accent === "teal"
      ? "text-teal-700"
      : accent === "emerald"
        ? "text-emerald-700"
        : accent === "rose"
          ? "text-rose-600"
          : accent === "blue"
            ? "text-blue-700"
            : "text-slate-900";
  return (
    <Card size="small" className="rounded-2xl border-teal-100 shadow-2xs">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-bold ${color}`}>{value}</div>
    </Card>
  );
}

export function AttendanceDonutSvg({
  present,
  late,
  partial,
  absent,
  excused,
  unrecorded,
}: {
  present: number;
  late: number;
  partial: number;
  absent: number;
  excused: number;
  unrecorded: number;
}) {
  const segments = [
    { label: "Có mặt", value: present, color: "#10b981" },
    { label: "Đi muộn", value: late, color: "#f59e0b" },
    { label: "Một phần", value: partial, color: "#3b82f6" },
    { label: "Vắng mặt", value: absent, color: "#ef4444" },
    { label: "Vắng có phép", value: excused, color: "#8b5cf6" },
  ];
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg width={120} height={120} viewBox="0 0 120 120" className="shrink-0">
        <circle cx={60} cy={60} r={r} fill="none" stroke="#e2e8f0" strokeWidth={16} />
        {total > 0 &&
          segments.map((seg) => {
            if (seg.value <= 0) return null;
            const len = (seg.value / total) * c;
            const node = (
              <circle
                key={seg.label}
                cx={60}
                cy={60}
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={16}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 60 60)"
              />
            );
            offset += len;
            return node;
          })}
        <text x={60} y={64} textAnchor="middle" fontSize={14} fontWeight={700} fill="#0f172a">
          {total > 0 ? `${Math.round(((present + late + partial) / total) * 100)}%` : "—"}
        </text>
      </svg>
      <div className="space-y-1.5 text-xs">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
            <span className="text-slate-600">{seg.label}:</span>
            <strong className="text-slate-900">{seg.value}</strong>
          </div>
        ))}
        {unrecorded > 0 && (
          <div className="text-slate-400">Chưa ghi nhận (không tính vắng): {unrecorded}</div>
        )}
      </div>
    </div>
  );
}
