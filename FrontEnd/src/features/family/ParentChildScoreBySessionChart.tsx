import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Empty, Select, Spin, Tag, Tooltip } from "antd";
import { useAuthStore } from "../../stores/auth.store";
import { assignmentApi, assignmentKeys } from "../learning/assignmentApi";
import { assessmentApi, assessmentKeys } from "../learning/assessmentApi";

interface ClassOption {
  id: string;
  name: string;
  subjectName?: string;
}

interface SessionScoreBucket {
  key: string;
  label: string;
  sortOrder: number;
  assignmentScore: number | null;
  assignmentTitles: string[];
  assessmentScore: number | null;
  assessmentTitles: string[];
}

export interface SessionScorePoint {
  sessionId?: string | null;
  sessionNumber?: number | null;
  title: string;
  score: number;
  kind: "ASSIGNMENT" | "ASSESSMENT";
}

const fmtVi = (n: number) => n.toFixed(1).replace(".", ",");

export default function ParentChildScoreBySessionChart({
  studentId,
  classes,
  defaultClassId,
  points,
}: {
  studentId?: string;
  classes: ClassOption[];
  defaultClassId?: string;
  points?: SessionScorePoint[];
}) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const [pickedClassId, setPickedClassId] = useState<string | undefined>(defaultClassId);

  const activeClassId = useMemo(() => {
    if (pickedClassId && classes.some((c) => c.id === pickedClassId)) return pickedClassId;
    if (defaultClassId && classes.some((c) => c.id === defaultClassId)) return defaultClassId;
    return classes[0]?.id ?? "";
  }, [classes, defaultClassId, pickedClassId]);

  const assignmentsQuery = useQuery({
    queryKey: [...assignmentKeys, studentId ? "parent-session-chart" : "student-session-chart", viewerId, studentId, activeClassId],
    queryFn: async (): Promise<
      Array<{ sessionId: string | null; sessionNumber: number | null; title: string; score: number }>
    > => {
      if (studentId) {
        const res = await assignmentApi.listParentChildAssignments(studentId, {
          classId: activeClassId || undefined,
          pageSize: 50,
          compact: true,
        });
        return (res.items ?? []).flatMap((item) => {
          if (!item.assignment.sessionId && !item.assignment.sessionNumber) return [];
          if (item.displayState.code !== "PUBLISHED") return [];
          const score = item.submission?.normalizedScore10;
          if (score === null || score === undefined) return [];
          return [
            {
              sessionId: item.assignment.sessionId,
              sessionNumber: item.assignment.sessionNumber,
              title: item.assignment.title,
              score: Number(score),
            },
          ];
        });
      }
      const res = await assignmentApi.listStudentAssignments({
        classId: activeClassId || undefined,
        pageSize: 50,
      });
      return (res.items ?? []).flatMap((item) => {
        if (!item.assignment.sessionId && !item.assignment.sessionNumber) return [];
        if (item.myDisplayState.code !== "PUBLISHED") return [];
        const score = item.myNormalizedScore10;
        if (score === null || score === undefined) return [];
        return [
          {
            sessionId: item.assignment.sessionId,
            sessionNumber: item.assignment.sessionNumber,
            title: item.assignment.title,
            score: Number(score),
          },
        ];
      });
    },
    enabled: Boolean(activeClassId && !points),
    retry: false,
  });

  const assessmentsQuery = useQuery({
    queryKey: [...assessmentKeys, studentId ? "parent-session-chart" : "student-session-chart", viewerId, studentId, activeClassId],
    queryFn: async (): Promise<
      Array<{ sessionId: string | null; sessionNumber: number | null; title: string; score: number }>
    > => {
      if (studentId) {
        const res = await assessmentApi.listParentChildAssessments(studentId, {
          classId: activeClassId || undefined,
          pageSize: 50,
        });
        return (res.items ?? []).flatMap((item) => {
          if (!item.assessment.sessionId && !item.assessment.sessionNumber) return [];
          const score = item.officialResult?.normalizedScore10;
          if (score === null || score === undefined) return [];
          return [
            {
              sessionId: item.assessment.sessionId,
              sessionNumber: item.assessment.sessionNumber,
              title: item.assessment.title,
              score: Number(score),
            },
          ];
        });
      }
      const res = await assessmentApi.listStudentAssessments({
        classId: activeClassId || undefined,
        pageSize: 50,
      });
      return (res.items ?? []).flatMap((item) => {
        if (!item.assessment.sessionId && !item.assessment.sessionNumber) return [];
        const score = item.officialNormalizedScore10;
        if (score === null || score === undefined) return [];
        return [
          {
            sessionId: item.assessment.sessionId,
            sessionNumber: item.assessment.sessionNumber,
            title: item.assessment.title,
            score: Number(score),
          },
        ];
      });
    },
    enabled: Boolean(activeClassId && !points),
    retry: false,
  });

  const { buckets, average } = useMemo(() => {
    const map = new Map<
      string,
      {
        label: string;
        sortOrder: number;
        assignmentValues: number[];
        assignmentTitles: string[];
        assessmentValues: number[];
        assessmentTitles: string[];
      }
    >();

    const ensureBucket = (sessionNumber: number | null, sessionId: string | null, fallbackIndex: number) => {
      const hasNum = typeof sessionNumber === "number" && Number.isFinite(sessionNumber) && sessionNumber > 0;
      const key = hasNum ? `num-${sessionNumber}` : sessionId ? `id-${sessionId}` : `other-${fallbackIndex}`;
      const label = hasNum ? `Buổi ${sessionNumber}` : `Bài ${fallbackIndex}`;
      const sortOrder = hasNum ? sessionNumber : 1000 + fallbackIndex;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          label,
          sortOrder,
          assignmentValues: [],
          assignmentTitles: [],
          assessmentValues: [],
          assessmentTitles: [],
        };
        map.set(key, bucket);
      }
      return bucket;
    };

    let fallbackIdx = 0;
    const assignmentItems = points ? points.filter((point) => point.kind === "ASSIGNMENT") : assignmentsQuery.data ?? [];
    const assessmentItems = points ? points.filter((point) => point.kind === "ASSESSMENT") : assessmentsQuery.data ?? [];

    for (const item of assignmentItems) {
      fallbackIdx += 1;
      const bucket = ensureBucket(item.sessionNumber ?? null, item.sessionId ?? null, fallbackIdx);
      bucket.assignmentValues.push(item.score);
      bucket.assignmentTitles.push(item.title);
    }

    for (const item of assessmentItems) {
      fallbackIdx += 1;
      const bucket = ensureBucket(item.sessionNumber ?? null, item.sessionId ?? null, fallbackIdx);
      bucket.assessmentValues.push(item.score);
      bucket.assessmentTitles.push(item.title);
    }

    const avgOf = (vals: number[]) =>
      vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;

    const list: SessionScoreBucket[] = [...map.entries()]
      .map(([key, b]) => ({
        key,
        label: b.label,
        sortOrder: b.sortOrder,
        assignmentScore: avgOf(b.assignmentValues),
        assignmentTitles: b.assignmentTitles,
        assessmentScore: avgOf(b.assessmentValues),
        assessmentTitles: b.assessmentTitles,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const allValues = list.flatMap((b) => [
      ...(b.assignmentScore !== null ? [b.assignmentScore] : []),
      ...(b.assessmentScore !== null ? [b.assessmentScore] : []),
    ]);
    const overallAvg =
      allValues.length > 0
        ? Math.round((allValues.reduce((a, b) => a + b, 0) / allValues.length) * 10) / 10
        : null;

    return { buckets: list, average: overallAvg };
  }, [assignmentsQuery.data, assessmentsQuery.data, points]);

  const isLoading = !points && (assignmentsQuery.isPending || assessmentsQuery.isPending);

  return (
    <Card
      className="rounded-2xl border-[#D6E5E2] shadow-2xs h-full"
      title={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-base font-bold text-slate-900">Điểm theo từng buổi học</span>
            {average !== null && (
              <Tag color="orange" className="!m-0 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                Trung bình {fmtVi(average)} / 10
              </Tag>
            )}
          </div>
          {classes.length > 0 && (
            <Select
              aria-label="Chọn lớp học"
              value={activeClassId}
              onChange={setPickedClassId}
              style={{ minWidth: 190 }}
              options={classes.map((c) => ({
                value: c.id,
                label: c.name,
              }))}
            />
          )}
        </div>
      }
    >
      {classes.length === 0 ? (
        <Empty description="Chưa có dữ liệu điểm để hiển thị" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : isLoading ? (
        <div className="py-12 text-center">
          <Spin />
        </div>
      ) : buckets.length === 0 ? (
        <Empty description="Chưa có dữ liệu điểm để hiển thị" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        <div className="space-y-3">
          <GroupedBarSvg buckets={buckets} average={average} />
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-teal-600" />
              Bài tập
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm bg-blue-600" />
              Kiểm tra
            </span>
            {average !== null && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0 w-5 border-t-2 border-dashed border-orange-500" />
                Trung bình ({fmtVi(average)})
              </span>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function GroupedBarSvg({ buckets, average }: { buckets: SessionScoreBucket[]; average: number | null }) {
  const groupW = 92;
  const pad = { l: 38, r: 52, t: 28, b: 36 };
  const plotW = Math.max(460, buckets.length * groupW);
  const W = plotW + pad.l + pad.r;
  const H = 260;
  const plotH = H - pad.t - pad.b;

  const yOf = (val: number) => pad.t + (1 - Math.max(0, Math.min(10, val)) / 10) * plotH;
  const baseLineY = yOf(0);
  const barW = 24;
  const barGap = 6;
  const stepW = plotW / buckets.length;

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[460px] max-h-[290px]">
        {/* Y-axis gridlines 0 -> 10 */}
        {[0, 2, 4, 6, 8, 10].map((tick) => (
          <g key={tick}>
            <line
              x1={pad.l}
              x2={pad.l + plotW}
              y1={yOf(tick)}
              y2={yOf(tick)}
              stroke={tick === 0 ? "#cbd5e1" : "#e2e8f0"}
              strokeDasharray={tick === 0 ? undefined : "3 3"}
            />
            <text x={pad.l - 10} y={yOf(tick) + 4} textAnchor="end" fontSize={11} fill="#64748b">
              {tick}
            </text>
          </g>
        ))}

        {/* Grouped Bars */}
        {buckets.map((bucket, idx) => {
          const cx = pad.l + idx * stepW + stepW / 2;
          const hasAssign = bucket.assignmentScore !== null;
          const hasAssess = bucket.assessmentScore !== null;
          const totalBarsWidth = hasAssign && hasAssess ? barW * 2 + barGap : barW;
          const startX = cx - totalBarsWidth / 2;
          const assignX = startX;
          const assessX = hasAssign ? startX + barW + barGap : startX;

          return (
            <g key={bucket.key}>
              {hasAssign && (
                <Tooltip
                  title={`${bucket.label} · Bài tập: ${fmtVi(bucket.assignmentScore!)} / 10${
                    bucket.assignmentTitles.length ? ` (${bucket.assignmentTitles.join(", ")})` : ""
                  }`}
                >
                  <g className="cursor-pointer">
                    <rect
                      x={assignX}
                      y={yOf(bucket.assignmentScore!)}
                      width={barW}
                      height={Math.max(2, baseLineY - yOf(bucket.assignmentScore!))}
                      rx={5}
                      fill="#0d9488"
                    />
                    <text
                      x={assignX + barW / 2}
                      y={Math.max(14, yOf(bucket.assignmentScore!) - 6)}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill="#0f766e"
                    >
                      {fmtVi(bucket.assignmentScore!)}
                    </text>
                  </g>
                </Tooltip>
              )}

              {hasAssess && (
                <Tooltip
                  title={`${bucket.label} · Kiểm tra: ${fmtVi(bucket.assessmentScore!)} / 10${
                    bucket.assessmentTitles.length ? ` (${bucket.assessmentTitles.join(", ")})` : ""
                  }`}
                >
                  <g className="cursor-pointer">
                    <rect
                      x={assessX}
                      y={yOf(bucket.assessmentScore!)}
                      width={barW}
                      height={Math.max(2, baseLineY - yOf(bucket.assessmentScore!))}
                      rx={5}
                      fill="#2563eb"
                    />
                    <text
                      x={assessX + barW / 2}
                      y={Math.max(14, yOf(bucket.assessmentScore!) - 6)}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill="#1d4ed8"
                    >
                      {fmtVi(bucket.assessmentScore!)}
                    </text>
                  </g>
                </Tooltip>
              )}

              <text x={cx} y={H - 12} textAnchor="middle" fontSize={11} fontWeight={600} fill="#334155">
                {bucket.label}
              </text>
            </g>
          );
        })}

        {/* Dashed Orange Average Line */}
        {average !== null && (
          <g>
            <line
              x1={pad.l}
              x2={pad.l + plotW}
              y1={yOf(average)}
              y2={yOf(average)}
              stroke="#f97316"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
            <text
              x={pad.l + plotW + 6}
              y={yOf(average) + 4}
              fontSize={11}
              fontWeight={700}
              fill="#ea580c"
            >
              {fmtVi(average)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
