import { useMemo, useState } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Collapse,
  Empty,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  SaveOutlined,
  SendOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  ATTITUDE_LABELS,
  ATTITUDE_NEW_LEVELS,
  EVALUATION_STATUS_COLORS,
  MASTERY_COLORS,
  MASTERY_LABELS,
  MASTERY_NEW_LEVELS,
  evaluationKeys,
  sessionEvaluationApi,
  type AttitudeLevel,
  type ClassEvaluationSummarySession,
  type MasteryLevel,
  type StaffEvaluationRow,
} from "./sessionEvaluationApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Text } = Typography;

const COMMENT_TEMPLATES = [
  {
    label: "Tiếp thu rất tốt & rất tích cực",
    masteryLevel: "VERY_GOOD" as MasteryLevel,
    attitudeLevel: "VERY_ACTIVE" as AttitudeLevel,
    comment: "Nắm chắc kiến thức trọng tâm buổi học, chủ động phát biểu và hoàn thành rất tốt các bài luyện tập trên lớp.",
    practice: "Ôn lại lý thuyết và làm thêm bài tập vận dụng nâng cao trước buổi sau.",
  },
  {
    label: "Tiếp thu tốt & tích cực",
    masteryLevel: "GOOD_UNDERSTANDING" as MasteryLevel,
    attitudeLevel: "ACTIVE" as AttitudeLevel,
    comment: "Hiểu được nội dung chính của buổi học, làm được các dạng bài cơ bản và tích cực tham gia trao đổi.",
    practice: "Làm lại các ví dụ trọng tâm và hoàn thành bài tập về nhà đúng hạn.",
  },
  {
    label: "Cần củng cố kiến thức",
    masteryLevel: "NEEDS_CONSOLIDATION" as MasteryLevel,
    attitudeLevel: "MEETS_REQUIREMENTS" as AttitudeLevel,
    comment: "Còn lúng túng ở một số bước biến đổi và cần ôn lại kiến thức nền trước khi sang chuyên đề mới.",
    practice: "Xem lại ghi chú buổi học, làm lại 3 bài mẫu cơ bản và hỏi giáo viên nếu gặp vướng mắc.",
  },
];

interface DraftRowState {
  masteryLevel: MasteryLevel | null;
  attitudeLevel: AttitudeLevel | null;
  notEvaluatedReason: string;
  personalComment: string;
  nextPracticeContent: string;
  editReason: string;
}

function buildInitialDraft(row: StaffEvaluationRow): DraftRowState {
  const ev = row.evaluation;
  const src = ev.draftRevision ?? ev;
  return {
    masteryLevel: (src.masteryLevel as MasteryLevel | null) ?? null,
    attitudeLevel: (src.attitudeLevel as AttitudeLevel | null) ?? null,
    notEvaluatedReason: src.notEvaluatedReason ?? "",
    personalComment: src.personalComment ?? "",
    nextPracticeContent: src.nextPracticeContent ?? "",
    editReason: "",
  };
}

export default function TeacherEvaluationsTab({
  classId,
  canManage = true,
  initialSessionId,
}: {
  classId: string;
  canManage?: boolean;
  initialSessionId?: string | null;
}) {
  const queryClient = useQueryClient();
  const [activeSessionId, setActiveSessionId] = useState<string | null>(initialSessionId ?? null);

  const summaryQuery = useQuery({
    queryKey: [...evaluationKeys, "teacher-summary", classId],
    queryFn: () => sessionEvaluationApi.getClassSummary(classId, "teacher"),
    retry: false,
  });

  const data = summaryQuery.data;
  const summary = data?.summary;
  const sessions = data?.sessions ?? [];

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Text className="font-semibold text-slate-800 text-base">Đánh giá học sinh sau từng buổi học</Text>
          {summary && (
            <>
              <Tag color="teal">Buổi đã kết thúc: {summary.completedSessionsCount}</Tag>
              <Tag color="green">Tỷ lệ hoàn thành: {summary.completionRate}%</Tag>
              {summary.totalMissing > 0 && <Tag color="gold">Còn thiếu: {summary.totalMissing} lượt</Tag>}
              {summary.overdueSessionsCount > 0 && (
                <Tag color="red" icon={<ExclamationCircleOutlined />}>
                  Quá hạn 24 giờ: {summary.overdueSessionsCount} buổi
                </Tag>
              )}
            </>
          )}
        </div>
      </div>

      {summary && summary.overdueSessionsCount > 0 && (
        <Alert
          type="warning"
          showIcon
          className="rounded-xl"
          title={`Có ${summary.overdueSessionsCount} buổi học đã kết thúc quá 24 giờ nhưng chưa hoàn thành công bố nhận xét cho toàn bộ học sinh.`}
          description="Vui lòng hoàn thành đánh giá để học sinh và phụ huynh kịp thời nắm bắt nội dung cần ôn tập."
        />
      )}

      {summaryQuery.isError && (
        <Alert
          type="error"
          showIcon
          title={getFriendlyErrorMessage(summaryQuery.error, "Không tải được danh sách đánh giá buổi học.")}
        />
      )}

      {summaryQuery.isPending ? (
        <Card loading className="rounded-2xl" />
      ) : sessions.length === 0 ? (
        <Card className="rounded-2xl border-slate-200 text-center py-10">
          <Empty description="Chưa có buổi học nào kết thúc để thực hiện đánh giá." />
        </Card>
      ) : (
        <Card className="rounded-2xl border-slate-200 overflow-hidden p-0 shadow-2xs">
          <Table
            rowKey="sessionId"
            dataSource={sessions}
            pagination={{ pageSize: 10 }}
            scroll={{ x: 760 }}
            columns={[
              {
                title: "Buổi học",
                key: "session",
                render: (_, s: ClassEvaluationSummarySession) => (
                  <div>
                    <div className="font-semibold text-slate-900">
                      {s.sessionNumber ? `Buổi ${s.sessionNumber}: ` : ""}
                      {s.title}
                    </div>
                    <div className="text-xs text-slate-500">
                      Kết thúc: {s.endedAt ? dayjs(s.endedAt).format("DD/MM/YYYY HH:mm") : "—"}
                    </div>
                  </div>
                ),
              },
              {
                title: "Tiến độ đánh giá",
                key: "progress",
                render: (_, s: ClassEvaluationSummarySession) => (
                  <Space wrap size="small">
                    <Tag color="green">
                      Đã công bố: {s.evaluatedCount}/{s.eligibleCount}
                    </Tag>
                    {s.missingCount > 0 && <Tag color="gold">Còn thiếu: {s.missingCount}</Tag>}
                    {s.absentCount > 0 && <Tag>Vắng: {s.absentCount}</Tag>}
                    {s.needsReviewCount > 0 && <Tag color="orange">Cần rà soát: {s.needsReviewCount}</Tag>}
                  </Space>
                ),
              },
              {
                title: "Trạng thái",
                key: "status",
                render: (_, s: ClassEvaluationSummarySession) =>
                  s.completed ? (
                    <Tag color="green" icon={<CheckCircleOutlined />}>
                      Hoàn thành
                    </Tag>
                  ) : s.overdue24h ? (
                    <Tag color="red" icon={<ClockCircleOutlined />}>
                      Quá hạn 24 giờ
                    </Tag>
                  ) : (
                    <Tag color="blue">Đang chờ đánh giá</Tag>
                  ),
              },
              {
                title: "Thao tác",
                key: "action",
                render: (_, s: ClassEvaluationSummarySession) => (
                  <Button
                    type="primary"
                    size="small"
                    icon={<EditOutlined />}
                    className="bg-teal-600 border-none rounded-lg"
                    onClick={() => setActiveSessionId(s.sessionId)}
                  >
                    {s.completed ? "Xem / Cập nhật" : "Đánh giá học sinh"}
                  </Button>
                ),
              },
            ]}
          />
        </Card>
      )}

      {activeSessionId && (
        <SessionEvaluationWorkspaceModal
          sessionId={activeSessionId}
          canManage={canManage}
          onClose={() => {
            setActiveSessionId(null);
            void queryClient.invalidateQueries({ queryKey: evaluationKeys });
          }}
        />
      )}
    </div>
  );
}

export function SessionEvaluationWorkspaceModal({
  sessionId,
  canManage = true,
  onClose,
}: {
  sessionId: string;
  canManage?: boolean;
  onClose?: () => void;
}) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [filterMode, setFilterMode] = useState<"ALL" | "INCOMPLETE" | "NEEDS_REVIEW">("ALL");
  const [drafts, setDrafts] = useState<Record<string, DraftRowState>>({});

  const workspaceQuery = useQuery({
    queryKey: [...evaluationKeys, "workspace", sessionId],
    queryFn: () => sessionEvaluationApi.getSessionWorkspace(sessionId, "teacher"),
    retry: false,
  });

  const data = workspaceQuery.data;
  const items = useMemo(() => data?.items ?? [], [data?.items]);

  const getRowDraft = (row: StaffEvaluationRow): DraftRowState => {
    return drafts[row.student.id] ?? buildInitialDraft(row);
  };

  const patchRowDraft = (row: StaffEvaluationRow, patch: Partial<DraftRowState>) => {
    setDrafts((prev) => ({
      ...prev,
      [row.student.id]: {
        ...(prev[row.student.id] ?? buildInitialDraft(row)),
        ...patch,
      },
    }));
  };

  const buildPayloadRow = (row: StaffEvaluationRow) => {
    const d = getRowDraft(row);
    return {
      studentId: row.student.id,
      masteryLevel: d.masteryLevel,
      attitudeLevel: d.attitudeLevel,
      notEvaluatedReason: d.notEvaluatedReason,
      personalComment: d.personalComment,
      nextPracticeContent: d.nextPracticeContent,
      editReason: d.editReason || undefined,
    };
  };

  const upsertMutation = useMutation({
    mutationFn: (payload: { action: "SAVE_DRAFT" | "PUBLISH"; evaluations: Array<Record<string, unknown>> }) =>
      sessionEvaluationApi.upsertSessionEvaluations(sessionId, payload),
    onSuccess: async (res, vars) => {
      if (vars.action === "SAVE_DRAFT") {
        message.success(`Đã lưu nháp cho ${res.updatedCount} học viên.`);
      } else {
        const skippedMsg =
          res.skippedIncomplete.length > 0
            ? ` (${res.skippedIncomplete.length} học viên chưa đủ nội dung nên giữ nguyên nháp)`
            : "";
        message.success(`Đã công bố nhận xét cho ${res.publishedCount} học viên${skippedMsg}.`);
      }
      setDrafts({});
      await Promise.all([queryClient.invalidateQueries({ queryKey: evaluationKeys }),
        queryClient.invalidateQueries({ queryKey: ["learning-progress"] })]);
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu đánh giá buổi học.")),
  });

  const filteredItems = useMemo(() => {
    if (filterMode === "INCOMPLETE") {
      return items.filter(
        (i) => i.evaluation.status !== "PUBLISHED" && i.evaluation.status !== "NOT_EVALUATED_ABSENT"
      );
    }
    if (filterMode === "NEEDS_REVIEW") {
      return items.filter((i) => i.evaluation.needsReview);
    }
    return items;
  }, [items, filterMode]);

  const nonAbsentItems = useMemo(
    () => items.filter((i) => i.evaluation.status !== "NOT_EVALUATED_ABSENT"),
    [items]
  );

  const masteryOptions = [...MASTERY_NEW_LEVELS, "NOT_EVALUATED" as MasteryLevel].map((k) => ({
    value: k,
    label: MASTERY_LABELS[k],
  }));

  const attitudeOptions = ATTITUDE_NEW_LEVELS.map((k) => ({
    value: k,
    label: ATTITUDE_LABELS[k],
  }));

  const workspace = (
    <>
      {workspaceQuery.isPending ? (
        <Card loading />
      ) : workspaceQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title={getFriendlyErrorMessage(workspaceQuery.error, "Không tải được màn hình đánh giá buổi học.")}
        />
      ) : data ? (
        <div className="space-y-4">
          {/* Header summary & bulk actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-teal-50/70 border border-teal-100 p-3">
            <Space wrap>
              <Tag color="teal">Cần đánh giá: {data.stats.eligible}</Tag>
              <Tag color="green">Đã công bố: {data.stats.evaluated}</Tag>
              <Tag color="blue">Đang lưu nháp: {data.stats.draft}</Tag>
              <Tag color="gold">Chưa đánh giá: {data.stats.pending}</Tag>
              {data.stats.absent > 0 && <Tag>Vắng – chưa đánh giá: {data.stats.absent}</Tag>}
              {data.stats.needsReview > 0 && <Tag color="orange">Cần rà soát: {data.stats.needsReview}</Tag>}
            </Space>
            <Space wrap>
              <Select
                aria-label="Lọc danh sách học sinh đánh giá"
                value={filterMode}
                onChange={setFilterMode}
                style={{ width: 190 }}
                options={[
                  { value: "ALL", label: "Tất cả học viên" },
                  { value: "INCOMPLETE", label: "Chưa công bố đánh giá" },
                  { value: "NEEDS_REVIEW", label: "Cần rà soát lại" },
                ]}
              />
              {canManage && nonAbsentItems.length > 0 && (
                <>
                  <Button
                    icon={<SaveOutlined />}
                    loading={upsertMutation.isPending}
                    onClick={() =>
                      upsertMutation.mutate({
                        action: "SAVE_DRAFT",
                        evaluations: nonAbsentItems.map(buildPayloadRow),
                      })
                    }
                  >
                    Lưu nháp cả lớp
                  </Button>
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    className="bg-emerald-600 border-none"
                    loading={upsertMutation.isPending}
                    onClick={() =>
                      upsertMutation.mutate({
                        action: "PUBLISH",
                        evaluations: nonAbsentItems.map(buildPayloadRow),
                      })
                    }
                  >
                    Công bố hàng loạt
                  </Button>
                </>
              )}
            </Space>
          </div>

          {data.academicContext.curriculumUnitTitle && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1">
              <div>
                <strong>Chuyên đề buổi học:</strong>{" "}
                {[data.academicContext.curriculumChapter, data.academicContext.curriculumUnitTitle]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {data.academicContext.objectives.length > 0 && (
                <div>
                  <strong>Mục tiêu kiến thức:</strong>{" "}
                  {data.academicContext.objectives.map((o) => o.title).join("; ")}
                </div>
              )}
            </div>
          )}

          {filteredItems.length === 0 ? (
            <Empty description="Không có học viên nào khớp bộ lọc." />
          ) : (
            <div className="space-y-3">
              {filteredItems.map((row) => {
                const ev = row.evaluation;
                const isAbsent = ev.status === "NOT_EVALUATED_ABSENT";
                const isPublished = ev.status === "PUBLISHED";
                const d = getRowDraft(row);

                return (
                  <Card key={row.student.id} size="small" className="rounded-xl border-slate-200">
                    <div className="space-y-3">
                      {/* Student header + attendance + evidence */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-slate-900">{row.student.fullName}</strong>
                          <Tag color={EVALUATION_STATUS_COLORS[ev.status]}>{ev.statusLabel}</Tag>
                          <Tag color={isAbsent ? "default" : "cyan"}>
                            Điểm danh: {ev.attendanceLabel}
                            {ev.attendancePercentageSnapshot !== null ? ` (${ev.attendancePercentageSnapshot}%)` : ""}
                          </Tag>
                          {ev.hasDraftRevision && <Tag color="blue">Có bản sửa nháp chưa công bố</Tag>}
                          {ev.needsReview && <Tag color="orange">Cần rà soát điểm danh</Tag>}
                        </div>
                        {!isAbsent && canManage && (
                          <Space size="small">
                            <Select
                              placeholder="Mẫu nhận xét nhanh"
                              size="small"
                              style={{ width: 175 }}
                              value={undefined}
                              options={COMMENT_TEMPLATES.map((t, idx) => ({ value: idx, label: t.label }))}
                              onChange={(idx: number) => {
                                const tpl = COMMENT_TEMPLATES[idx];
                                if (!tpl) return;
                                patchRowDraft(row, {
                                  masteryLevel: tpl.masteryLevel,
                                  attitudeLevel: tpl.attitudeLevel,
                                  personalComment: tpl.comment,
                                  nextPracticeContent: tpl.practice,
                                });
                              }}
                            />
                            <Button
                              size="small"
                              icon={<SaveOutlined />}
                              loading={upsertMutation.isPending}
                              onClick={() =>
                                upsertMutation.mutate({
                                  action: "SAVE_DRAFT",
                                  evaluations: [buildPayloadRow(row)],
                                })
                              }
                            >
                              Lưu nháp
                            </Button>
                            <Button
                              size="small"
                              type="primary"
                              className="bg-emerald-600 border-none"
                              loading={upsertMutation.isPending}
                              onClick={() =>
                                upsertMutation.mutate({
                                  action: "PUBLISH",
                                  evaluations: [buildPayloadRow(row)],
                                })
                              }
                            >
                              {isPublished ? "Cập nhật công bố" : "Công bố"}
                            </Button>
                          </Space>
                        )}
                      </div>

                      {ev.needsReview && ev.needsReviewReason && (
                        <Alert type="warning" showIcon title={ev.needsReviewReason} />
                      )}

                      {/* Learning Evidence from Prompt 06 & 07 */}
                      {(row.evidence.assignments.length > 0 || row.evidence.assessments.length > 0) && (
                        <div className="flex flex-wrap gap-2 text-xs">
                          {row.evidence.assignments.map((a) => (
                            <Tag key={a.assignmentId} color={a.publishedScore !== null ? "green" : "default"}>
                              Bài tập "{a.title}":{" "}
                              {a.publishedScore !== null
                                ? `${a.publishedScore}/${a.maxScore} (Thang 10: ${a.normalizedScore10})`
                                : a.isDraft && a.draftScore !== null
                                  ? `${a.draftScore}/${a.maxScore} (nháp chưa công bố)`
                                  : a.stateLabel}
                            </Tag>
                          ))}
                          {row.evidence.assessments.map((t) => (
                            <Tag key={t.assessmentId} color={t.publishedScore !== null ? "blue" : "default"}>
                              Kiểm tra "{t.title}":{" "}
                              {t.publishedScore !== null
                                ? `${t.publishedScore}/${t.maxScore} (Thang 10: ${t.normalizedScore10})`
                                : t.isDraft && t.draftScore !== null
                                  ? `${t.draftScore}/${t.maxScore} (nháp chưa công bố)`
                                  : t.stateLabel}
                            </Tag>
                          ))}
                        </div>
                      )}

                      {isAbsent ? (
                        <div className="text-sm text-slate-600 bg-slate-50 rounded-lg p-2.5">
                          Học sinh vắng mặt buổi này — hệ thống tự động ghi nhận{" "}
                          <strong>Vắng – chưa đánh giá</strong> và không gán điểm 0 hoặc mức Chưa đạt.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Mức độ tiếp thu kiến thức *
                              </label>
                              <Select
                                aria-label={`Mức độ tiếp thu của ${row.student.fullName}`}
                                className="w-full"
                                placeholder="Chọn mức độ"
                                value={d.masteryLevel ?? undefined}
                                options={
                                  d.masteryLevel && !MASTERY_NEW_LEVELS.includes(d.masteryLevel) && d.masteryLevel !== "NOT_EVALUATED"
                                    ? [{ value: d.masteryLevel, label: `${MASTERY_LABELS[d.masteryLevel]} (lịch sử)` }, ...masteryOptions]
                                    : masteryOptions
                                }
                                disabled={!canManage}
                                onChange={(val: MasteryLevel) => patchRowDraft(row, { masteryLevel: val })}
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Ý thức & thái độ học tập
                              </label>
                              <Select
                                aria-label={`Ý thức thái độ của ${row.student.fullName}`}
                                className="w-full"
                                allowClear
                                placeholder="Chọn mức độ"
                                value={d.attitudeLevel ?? undefined}
                                options={
                                  d.attitudeLevel && !ATTITUDE_NEW_LEVELS.includes(d.attitudeLevel)
                                    ? [{ value: d.attitudeLevel, label: `${ATTITUDE_LABELS[d.attitudeLevel]} (lịch sử)` }, ...attitudeOptions]
                                    : attitudeOptions
                                }
                                disabled={!canManage}
                                onChange={(val: AttitudeLevel | undefined) =>
                                  patchRowDraft(row, { attitudeLevel: val ?? null })
                                }
                              />
                            </div>
                          </div>

                          {d.masteryLevel === "NOT_EVALUATED" ? (
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                Lý do chưa đủ căn cứ đánh giá *
                              </label>
                              <Input
                                aria-label={`Lý do chưa đánh giá ${row.student.fullName}`}
                                maxLength={500}
                                disabled={!canManage}
                                value={d.notEvaluatedReason}
                                placeholder="VD: Học sinh gặp sự cố mạng, chưa kịp tham gia phần thực hành"
                                onChange={(e) => patchRowDraft(row, { notEvaluatedReason: e.target.value })}
                              />
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                  Nhận xét của giáo viên *
                                </label>
                                <Input.TextArea
                                  aria-label={`Nhận xét của giáo viên cho ${row.student.fullName}`}
                                  rows={2}
                                  maxLength={2000}
                                  disabled={!canManage}
                                  value={d.personalComment}
                                  placeholder="Nhận xét về mức độ hiểu bài, điểm mạnh, sự tập trung và những nội dung học sinh cần cải thiện..."
                                  onChange={(e) => patchRowDraft(row, { personalComment: e.target.value })}
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                  Hướng dẫn luyện tập trước buổi sau *
                                </label>
                                <Input.TextArea
                                  aria-label={`Hướng dẫn luyện tập cho ${row.student.fullName}`}
                                  rows={2}
                                  maxLength={1000}
                                  disabled={!canManage}
                                  value={d.nextPracticeContent}
                                  placeholder="Nội dung cần ôn tập hoặc luyện thêm trước buổi học tiếp theo..."
                                  onChange={(e) => patchRowDraft(row, { nextPracticeContent: e.target.value })}
                                />
                              </div>
                            </div>
                          )}

                          {isPublished && canManage && (
                            <div>
                              <label className="block text-xs font-semibold text-amber-800 mb-1">
                                Lý do chỉnh sửa nhận xét đã công bố (bắt buộc khi cập nhật công bố)
                              </label>
                              <Input
                                aria-label={`Lý do chỉnh sửa cho ${row.student.fullName}`}
                                maxLength={500}
                                value={d.editReason}
                                placeholder="VD: Bổ sung góp ý sau khi rà soát điểm danh và bài tập"
                                onChange={(e) => patchRowDraft(row, { editReason: e.target.value })}
                              />
                            </div>
                          )}

                          {ev.editHistory.length > 0 && (
                            <Collapse
                              size="small"
                              items={[
                                {
                                  key: "history",
                                  label: `Lịch sử chỉnh sửa nhận xét (${ev.editHistory.length})`,
                                  children: (
                                    <div className="space-y-1.5 text-xs text-slate-600">
                                      {ev.editHistory.map((h, i) => (
                                        <div key={i} className="rounded bg-slate-50 p-2 border border-slate-100">
                                          <div>
                                            <strong>{dayjs(h.editedAt).format("DD/MM/YYYY HH:mm")}</strong> — Lý do:{" "}
                                            <strong>{h.reason}</strong>
                                          </div>
                                          <div>
                                            Mức độ:{" "}
                                            <Tag color={h.previousMasteryLevel ? MASTERY_COLORS[h.previousMasteryLevel as MasteryLevel] : "default"}>
                                              {h.previousMasteryLevel ? MASTERY_LABELS[h.previousMasteryLevel as MasteryLevel] : "—"}
                                            </Tag>
                                            →{" "}
                                            <Tag color={h.newMasteryLevel ? MASTERY_COLORS[h.newMasteryLevel as MasteryLevel] : "default"}>
                                              {h.newMasteryLevel ? MASTERY_LABELS[h.newMasteryLevel as MasteryLevel] : "—"}
                                            </Tag>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  ),
                                },
                              ]}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </>
  );
  return onClose ? (
    <Modal open title={data ? `Đánh giá buổi học — ${data.session.title}` : "Đánh giá học sinh sau buổi học"}
      onCancel={onClose} footer={<Button onClick={onClose}>Đóng</Button>} width={1060}>{workspace}</Modal>
  ) : workspace;
}
