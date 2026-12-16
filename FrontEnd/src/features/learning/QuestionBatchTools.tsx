import { useMemo, useState } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Checkbox,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Upload,
} from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FileExcelOutlined,
  FileTextOutlined,
  LockOutlined,
  RobotOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import {
  DIFFICULTY_COLORS,
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  formatAnswerOptionText,
  questionBankApi,
  type DraftCandidateQuestion,
  type QuestionBankSummaryResponse,
  type QuestionDifficulty,
  type QuestionType,
  type SpreadsheetImportPreviewResponse,
} from "./assessmentApi";
import { GRADE_LEVEL_LABELS, SUPPORTED_GRADE_LEVELS, type GradeLevel } from "../../types/catalog";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

function getGradeLabel(gradeLevel: GradeLevel | string | null | undefined): string {
  if (!gradeLevel) return "Chưa xác định";
  return GRADE_LEVEL_LABELS[gradeLevel as GradeLevel] || gradeLevel;
}

function getSubjectsForGrade(
  summary: QuestionBankSummaryResponse | undefined,
  gradeLevel: string | null | undefined
) {
  if (!summary) return [];
  if (!gradeLevel || !summary.allowedPairs.length) return summary.subjects;
  const allowedIds = new Set(
    summary.allowedPairs.filter((p) => p.gradeLevel === gradeLevel).map((p) => p.subjectId)
  );
  if (!allowedIds.size) return summary.subjects;
  return summary.subjects.filter((s) => allowedIds.has(s.id));
}

function getAuthorizedGrades(summary: QuestionBankSummaryResponse | undefined): GradeLevel[] {
  if (!summary) return [...SUPPORTED_GRADE_LEVELS];
  if (summary.authorizedGradeLevels.length > 0) return summary.authorizedGradeLevels;
  const fromFolders = summary.gradeFolders.filter((f) => f.authorized).map((f) => f.gradeLevel);
  return fromFolders.length > 0 ? fromFolders : [...SUPPORTED_GRADE_LEVELS];
}

interface EditableCandidate extends DraftCandidateQuestion {
  _key: string;
  _selected: boolean;
}

function CandidateEditModal({
  open,
  candidate,
  onCancel,
  onSave,
}: {
  open: boolean;
  candidate: EditableCandidate | null;
  onCancel: () => void;
  onSave: (updated: EditableCandidate) => void;
}) {
  const [form] = Form.useForm();
  const qType = Form.useWatch<QuestionType>("questionType", form) || candidate?.questionType || "SINGLE_CHOICE";
  const optMap = new Map((candidate?.options ?? []).map((o) => [o.key, o.text]));

  return (
    <Modal
      open={open}
      onCancel={onCancel}
      title="Chỉnh sửa câu hỏi xem trước"
      okText="Cập nhật"
      cancelText="Hủy"
      okButtonProps={{ className: "bg-teal-700 border-none" }}
      onOk={() => form.submit()}
      width={640}
      zIndex={1250}
      destroyOnHidden
    >
      {candidate && (
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            questionType: candidate.questionType,
            difficulty: candidate.difficulty,
            suggestedPoints: candidate.suggestedPoints,
            prompt: candidate.prompt,
            optA: optMap.get("A") || "",
            optB: optMap.get("B") || "",
            optC: optMap.get("C") || "",
            optD: optMap.get("D") || "",
            correctAnswerKey:
              candidate.correctAnswerKey || (candidate.questionType === "TRUE_FALSE" ? "TRUE" : "A"),
            sampleAnswerGuide: candidate.sampleAnswerGuide || "",
            explanation: candidate.explanation || "",
          }}
          onFinish={(values: Record<string, unknown>) => {
            const type = String(values.questionType || "SINGLE_CHOICE") as QuestionType;
            let options = candidate.options;
            let correctAnswerKey: string | null = null;
            if (type === "SINGLE_CHOICE") {
              options = [
                { key: "A", text: String(values.optA || "").trim() },
                { key: "B", text: String(values.optB || "").trim() },
                { key: "C", text: String(values.optC || "").trim() },
                { key: "D", text: String(values.optD || "").trim() },
              ].filter((o) => o.text.length > 0);
              correctAnswerKey = String(values.correctAnswerKey || "A").toUpperCase();
            } else if (type === "TRUE_FALSE") {
              options = [
                { key: "TRUE", text: "Đúng" },
                { key: "FALSE", text: "Sai" },
              ];
              correctAnswerKey = String(values.correctAnswerKey || "TRUE").toUpperCase();
            } else {
              options = [];
              correctAnswerKey = null;
            }
            onSave({
              ...candidate,
              questionType: type,
              difficulty: (values.difficulty as QuestionDifficulty) || "MEDIUM",
              suggestedPoints: Number(values.suggestedPoints || 1),
              prompt: String(values.prompt || "").trim(),
              options,
              correctAnswerKey,
              sampleAnswerGuide: String(values.sampleAnswerGuide || "").trim(),
              explanation: String(values.explanation || "").trim(),
            });
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Form.Item name="questionType" label="Loại câu hỏi" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: "SINGLE_CHOICE", label: QUESTION_TYPE_LABELS.SINGLE_CHOICE },
                  { value: "TRUE_FALSE", label: QUESTION_TYPE_LABELS.TRUE_FALSE },
                  { value: "SHORT_ANSWER", label: QUESTION_TYPE_LABELS.SHORT_ANSWER },
                ]}
              />
            </Form.Item>
            <Form.Item name="difficulty" label="Độ khó" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: "EASY", label: "Dễ" },
                  { value: "MEDIUM", label: "Trung bình" },
                  { value: "HARD", label: "Khó" },
                ]}
              />
            </Form.Item>
            <Form.Item name="suggestedPoints" label="Điểm gợi ý" rules={[{ required: true }]}>
              <InputNumber min={0.25} max={10} step={0.25} className="w-full" />
            </Form.Item>
          </div>
          <Form.Item name="prompt" label="Nội dung câu hỏi" rules={[{ required: true, whitespace: true }]}>
            <Input.TextArea rows={3} maxLength={5000} />
          </Form.Item>
          {qType === "SINGLE_CHOICE" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Form.Item name="optA" label="Phương án A" rules={[{ required: true, whitespace: true }]}>
                  <Input maxLength={2000} />
                </Form.Item>
                <Form.Item name="optB" label="Phương án B" rules={[{ required: true, whitespace: true }]}>
                  <Input maxLength={2000} />
                </Form.Item>
                <Form.Item name="optC" label="Phương án C">
                  <Input maxLength={2000} />
                </Form.Item>
                <Form.Item name="optD" label="Phương án D">
                  <Input maxLength={2000} />
                </Form.Item>
              </div>
              <Form.Item name="correctAnswerKey" label="Đáp án đúng" rules={[{ required: true }]}>
                <Radio.Group>
                  <Radio value="A">A</Radio>
                  <Radio value="B">B</Radio>
                  <Radio value="C">C</Radio>
                  <Radio value="D">D</Radio>
                </Radio.Group>
              </Form.Item>
            </>
          )}
          {qType === "TRUE_FALSE" && (
            <Form.Item name="correctAnswerKey" label="Đáp án đúng" rules={[{ required: true }]}>
              <Radio.Group>
                <Radio value="TRUE">Đúng</Radio>
                <Radio value="FALSE">Sai</Radio>
              </Radio.Group>
            </Form.Item>
          )}
          {qType === "SHORT_ANSWER" && (
            <Form.Item name="sampleAnswerGuide" label="Đáp án tham khảo / gợi ý chấm">
              <Input.TextArea rows={2} maxLength={3000} />
            </Form.Item>
          )}
          <Form.Item name="explanation" label="Lời giải">
            <Input.TextArea rows={2} maxLength={3000} />
          </Form.Item>
        </Form>
      )}
    </Modal>
  );
}

function CandidatePreviewList({
  candidates,
  onToggle,
  onToggleAll,
  onEdit,
  onDelete,
  onChangePoints,
}: {
  candidates: EditableCandidate[];
  onToggle: (key: string, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  onEdit: (item: EditableCandidate) => void;
  onDelete: (key: string) => void;
  onChangePoints: (key: string, pts: number) => void;
}) {
  const selectedCount = candidates.filter((c) => c._selected).length;
  const allSelected = candidates.length > 0 && selectedCount === candidates.length;

  if (candidates.length === 0) {
    return <Empty description="Không còn câu hỏi nào trong danh sách xem trước." />;
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
        <Checkbox checked={allSelected} onChange={(e) => onToggleAll(e.target.checked)}>
          Chọn tất cả ({selectedCount}/{candidates.length} câu)
        </Checkbox>
        <span className="text-xs text-slate-500">
          Bạn có thể sửa nội dung, chỉnh điểm hoặc xóa câu không phù hợp trước khi lưu.
        </span>
      </div>
      <div className="max-h-[42vh] overflow-auto space-y-2 pr-1">
        {candidates.map((q, idx) => (
          <div
            key={q._key}
            className={`rounded-xl border p-3 transition-colors ${
              q._selected ? "border-teal-300 bg-teal-50/40" : "border-slate-200 bg-white opacity-70"
            }`}
          >
            <div className="flex flex-wrap items-start gap-2.5">
              <Checkbox
                checked={q._selected}
                onChange={(e) => onToggle(q._key, e.target.checked)}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Tag color="teal" className="!m-0">#{idx + 1}</Tag>
                  <Tag className="!m-0">{QUESTION_TYPE_LABELS[q.questionType]}</Tag>
                  <Tag color={DIFFICULTY_COLORS[q.difficulty]} className="!m-0">
                    {DIFFICULTY_LABELS[q.difficulty]}
                  </Tag>
                  {q.rowNumber && <Tag className="!m-0">Dòng {q.rowNumber}</Tag>}
                </div>
                <p className="m-0 text-sm font-medium text-slate-900 whitespace-pre-wrap">{q.prompt}</p>
                {q.questionType === "SINGLE_CHOICE" && q.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-slate-700">
                    {q.options.map((opt) => (
                      <div
                        key={opt.key}
                        className={opt.key === q.correctAnswerKey ? "font-semibold text-teal-800" : ""}
                      >
                        {opt.key}. {opt.text}
                        {opt.key === q.correctAnswerKey ? " ✓" : ""}
                      </div>
                    ))}
                  </div>
                )}
                {q.questionType === "TRUE_FALSE" && (
                  <div className="text-xs text-slate-600">
                    Đáp án đúng: <strong>{formatAnswerOptionText("TRUE_FALSE", q.correctAnswerKey)}</strong>
                  </div>
                )}
                {q.questionType === "SHORT_ANSWER" && q.sampleAnswerGuide && (
                  <div className="text-xs text-slate-600">
                    Gợi ý đáp án: {q.sampleAnswerGuide}
                  </div>
                )}
                {q.explanation && (
                  <div className="text-xs text-slate-500">Lời giải: {q.explanation}</div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <InputNumber
                  size="small"
                  min={0.25}
                  max={10}
                  step={0.25}
                  value={q.suggestedPoints}
                  onChange={(val) => onChangePoints(q._key, Number(val) || q.suggestedPoints)}
                  style={{ width: 68 }}
                  aria-label="Điểm gợi ý"
                />
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  aria-label="Sửa câu hỏi xem trước"
                  onClick={() => onEdit(q)}
                />
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  aria-label="Xóa câu hỏi xem trước"
                  onClick={() => onDelete(q._key)}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 1. AI QUESTION GENERATOR MODAL (shared by Question Bank & Assessment Step 2)
// ============================================================================

export function AiQuestionGeneratorModal({
  open,
  mode,
  assessmentId,
  lockedGradeLevel,
  lockedSubjectName,
  summary,
  defaultGradeLevel,
  defaultSubjectId,
  onClose,
  onCommitted,
}: {
  open: boolean;
  mode: "BANK" | "ASSESSMENT";
  assessmentId?: string;
  lockedGradeLevel?: GradeLevel | null;
  lockedSubjectName?: string | null;
  summary?: QuestionBankSummaryResponse;
  defaultGradeLevel?: GradeLevel | null;
  defaultSubjectId?: string | null;
  onClose: () => void;
  onCommitted: () => void;
}) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm();
  const selectedGrade = Form.useWatch<GradeLevel | undefined>("gradeLevel", form);
  const easyCount = Form.useWatch<number>("easyCount", form) ?? 0;
  const mediumCount = Form.useWatch<number>("mediumCount", form) ?? 0;
  const hardCount = Form.useWatch<number>("hardCount", form) ?? 0;
  const totalRequested = Number(easyCount || 0) + Number(mediumCount || 0) + Number(hardCount || 0);

  const [candidates, setCandidates] = useState<EditableCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [generatedScope, setGeneratedScope] = useState<{
    gradeLevel: GradeLevel;
    subjectId: string;
    subjectName: string;
  } | null>(null);
  const [editingItem, setEditingItem] = useState<EditableCandidate | null>(null);
  const [saveToBank, setSaveToBank] = useState(true);

  const gradeOptions = useMemo(
    () => getAuthorizedGrades(summary).map((g) => ({ value: g, label: getGradeLabel(g) })),
    [summary]
  );

  const initialGrade = defaultGradeLevel ?? (gradeOptions.length === 1 ? gradeOptions[0].value : undefined);
  const subjectOptions = useMemo(() => {
    const subjects = getSubjectsForGrade(summary, selectedGrade ?? initialGrade);
    return subjects.map((s) => ({ value: s.id, label: s.name }));
  }, [summary, selectedGrade, initialGrade]);

  const initialSubject = useMemo(() => {
    const subjects = getSubjectsForGrade(summary, initialGrade);
    if (defaultSubjectId && subjects.some((s) => s.id === defaultSubjectId)) return defaultSubjectId;
    if (subjects.length === 1) return subjects[0].id;
    return undefined;
  }, [summary, initialGrade, defaultSubjectId]);

  const generateMutation = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      questionBankApi.aiGenerate({
        assessmentId: mode === "ASSESSMENT" ? assessmentId : undefined,
        gradeLevel: mode === "BANK" ? String(values.gradeLevel || "") : undefined,
        subjectId: mode === "BANK" ? String(values.subjectId || "") : undefined,
        topic: String(values.topic || "").trim(),
        questionTypes: (values.questionTypes as QuestionType[]) || ["SINGLE_CHOICE"],
        counts: {
          easy: Number(values.easyCount || 0),
          medium: Number(values.mediumCount || 0),
          hard: Number(values.hardCount || 0),
        },
        extraInstructions: String(values.extraInstructions || "").trim() || undefined,
      }),
    onSuccess: (res) => {
      setGeneratedScope(res.scope);
      setWarnings(res.warnings || []);
      setCandidates(
        res.questions.map((q, i) => ({
          ...q,
          _key: `ai-${i}-${Date.now()}`,
          _selected: true,
        }))
      );
      message.success(`AI đã tạo ${res.generatedCount} câu hỏi xem trước.`);
    },
    onError: (err) => {
      message.error(getFriendlyErrorMessage(err, "AI không thể tạo câu hỏi lúc này. Vui lòng thử lại."));
    },
  });

  const commitMutation = useMutation({
    mutationFn: () => {
      const selected = candidates.filter((c) => c._selected);
      return questionBankApi.batchCommit({
        assessmentId: mode === "ASSESSMENT" ? assessmentId : undefined,
        gradeLevel: mode === "BANK" ? generatedScope?.gradeLevel : undefined,
        subjectId: mode === "BANK" ? generatedScope?.subjectId : undefined,
        saveToBank: mode === "ASSESSMENT" ? saveToBank : true,
        questions: selected.map((c) => ({
          questionType: c.questionType,
          difficulty: c.difficulty,
          prompt: c.prompt,
          options: c.options,
          correctAnswerKey: c.correctAnswerKey,
          sampleAnswerGuide: c.sampleAnswerGuide,
          explanation: c.explanation,
          suggestedPoints: c.suggestedPoints,
        })),
      });
    },
    onSuccess: (res) => {
      const count = mode === "ASSESSMENT" ? res.addedToAssessmentCount : res.addedToBankCount;
      const dupNote = res.skippedDuplicateCount > 0 ? ` (bỏ qua ${res.skippedDuplicateCount} câu trùng)` : "";
      message.success(
        mode === "ASSESSMENT"
          ? `Đã thêm ${count} câu hỏi vào đề kiểm tra${dupNote}.`
          : `Đã lưu ${count} câu hỏi vào ngân hàng${dupNote}.`
      );
      onCommitted();
      onClose();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu câu hỏi đã chọn.")),
  });

  const selectedCount = candidates.filter((c) => c._selected).length;
  const hasPreview = candidates.length > 0;

  return (
    <>
      <Modal
        open={open}
        onCancel={onClose}
        title={
          <Space>
            <RobotOutlined className="text-teal-700" />
            <span>AI tạo câu hỏi kiểm tra</span>
          </Space>
        }
        width={880}
        zIndex={1160}
        destroyOnHidden
        footer={
          hasPreview ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button onClick={() => setCandidates([])} disabled={commitMutation.isPending}>
                Quay lại cấu hình
              </Button>
              <Space>
                <Button onClick={onClose} disabled={commitMutation.isPending}>Hủy</Button>
                <Button
                  type="primary"
                  className="bg-teal-700 hover:bg-teal-800 border-none"
                  disabled={selectedCount === 0}
                  loading={commitMutation.isPending}
                  onClick={() => commitMutation.mutate()}
                >
                  {mode === "ASSESSMENT"
                    ? `Thêm ${selectedCount} câu vào đề`
                    : `Lưu ${selectedCount} câu vào ngân hàng`}
                </Button>
              </Space>
            </div>
          ) : (
            <Space>
              <Button onClick={onClose} disabled={generateMutation.isPending}>Hủy</Button>
              <Button
                type="primary"
                icon={<RobotOutlined />}
                className="bg-teal-700 hover:bg-teal-800 border-none"
                loading={generateMutation.isPending}
                disabled={totalRequested < 1 || totalRequested > 30}
                onClick={() => form.submit()}
              >
                Tạo câu hỏi bằng AI
              </Button>
            </Space>
          )
        }
      >
        <div className="space-y-3">
          {mode === "ASSESSMENT" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs text-teal-900">
                <LockOutlined className="text-teal-700" />
                <span>
                  Phạm vi khóa theo lớp hiện tại:{" "}
                  <strong>{lockedSubjectName || "Chưa xác định"}</strong> ·{" "}
                  <strong>{getGradeLabel(lockedGradeLevel)}</strong>
                </span>
              </div>
              <Tag color="teal" className="!m-0 rounded-full text-[11px]">
                Xem trước trước khi lưu · không tự công bố đề
              </Tag>
            </div>
          )}

          {!hasPreview ? (
            <Form
              form={form}
              layout="vertical"
              initialValues={{
                gradeLevel: initialGrade,
                subjectId: initialSubject,
                questionTypes: ["SINGLE_CHOICE"],
                easyCount: 2,
                mediumCount: 2,
                hardCount: 1,
                topic: "",
                extraInstructions: "",
              }}
              onFinish={(values) => generateMutation.mutate(values)}
            >
              {mode === "BANK" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Form.Item
                    name="gradeLevel"
                    label="Khối lớp"
                    rules={[{ required: true, message: "Vui lòng chọn khối lớp." }]}
                  >
                    <Select
                      placeholder="Chọn khối lớp"
                      options={gradeOptions}
                      onChange={(nextGrade: GradeLevel) => {
                        const nextSubs = getSubjectsForGrade(summary, nextGrade);
                        const cur = form.getFieldValue("subjectId");
                        if (cur && !nextSubs.some((s) => s.id === cur)) {
                          form.setFieldValue("subjectId", nextSubs.length === 1 ? nextSubs[0].id : undefined);
                        } else if (!cur && nextSubs.length === 1) {
                          form.setFieldValue("subjectId", nextSubs[0].id);
                        }
                      }}
                    />
                  </Form.Item>
                  <Form.Item
                    name="subjectId"
                    label="Môn học"
                    rules={[{ required: true, message: "Vui lòng chọn môn học." }]}
                  >
                    <Select placeholder="Chọn môn học" options={subjectOptions} />
                  </Form.Item>
                </div>
              )}

              <Form.Item
                name="topic"
                label="Chủ đề hoặc nội dung kiến thức"
                rules={[
                  { required: true, whitespace: true, message: "Nhập chủ đề hoặc nội dung kiến thức." },
                  { min: 3, message: "Tối thiểu 3 ký tự." },
                ]}
              >
                <Input.TextArea
                  rows={2}
                  maxLength={1000}
                  placeholder="Ví dụ: Truyền thuyết Thánh Gióng, biện pháp tu từ so sánh và nhân hóa..."
                />
              </Form.Item>

              <Form.Item
                name="questionTypes"
                label="Loại câu hỏi"
                rules={[{ required: true, message: "Chọn ít nhất một loại câu hỏi." }]}
              >
                <Checkbox.Group
                  options={[
                    { value: "SINGLE_CHOICE", label: QUESTION_TYPE_LABELS.SINGLE_CHOICE },
                    { value: "TRUE_FALSE", label: QUESTION_TYPE_LABELS.TRUE_FALSE },
                    { value: "SHORT_ANSWER", label: QUESTION_TYPE_LABELS.SHORT_ANSWER },
                  ]}
                />
              </Form.Item>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 mb-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Số câu theo độ khó (tối đa 30 câu/lượt)</span>
                  <Tag color={totalRequested > 30 || totalRequested < 1 ? "red" : "teal"} className="!m-0">
                    Tổng: {totalRequested}/30 câu
                  </Tag>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Form.Item name="easyCount" label="Dễ" className="!mb-0">
                    <InputNumber min={0} max={30} precision={0} className="w-full" />
                  </Form.Item>
                  <Form.Item name="mediumCount" label="Trung bình" className="!mb-0">
                    <InputNumber min={0} max={30} precision={0} className="w-full" />
                  </Form.Item>
                  <Form.Item name="hardCount" label="Khó" className="!mb-0">
                    <InputNumber min={0} max={30} precision={0} className="w-full" />
                  </Form.Item>
                </div>
              </div>

              <Form.Item name="extraInstructions" label="Yêu cầu bổ sung (tùy chọn)">
                <Input.TextArea
                  rows={2}
                  maxLength={1000}
                  placeholder="Ví dụ: Bám sát sách Kết nối tri thức, câu hỏi ngắn gọn phù hợp kiểm tra 15 phút..."
                />
              </Form.Item>
            </Form>
          ) : (
            <div className="space-y-3">
              {warnings.length > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  title={`Một số câu AI trả về đã được lọc bỏ (${warnings.length})`}
                  description={
                    <ul className="m-0 pl-4 text-xs space-y-0.5">
                      {warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  }
                />
              )}
              <CandidatePreviewList
                candidates={candidates}
                onToggle={(key, checked) =>
                  setCandidates((prev) => prev.map((c) => (c._key === key ? { ...c, _selected: checked } : c)))
                }
                onToggleAll={(checked) =>
                  setCandidates((prev) => prev.map((c) => ({ ...c, _selected: checked })))
                }
                onEdit={(item) => setEditingItem(item)}
                onDelete={(key) => setCandidates((prev) => prev.filter((c) => c._key !== key))}
                onChangePoints={(key, pts) =>
                  setCandidates((prev) =>
                    prev.map((c) => (c._key === key ? { ...c, suggestedPoints: pts } : c))
                  )
                }
              />
              {mode === "ASSESSMENT" && (
                <Checkbox checked={saveToBank} onChange={(e) => setSaveToBank(e.target.checked)}>
                  Đồng thời lưu các câu hỏi đã chọn vào ngân hàng câu hỏi ({lockedSubjectName} ·{" "}
                  {getGradeLabel(lockedGradeLevel)})
                </Checkbox>
              )}
            </div>
          )}
        </div>
      </Modal>

      <CandidateEditModal
        open={Boolean(editingItem)}
        candidate={editingItem}
        onCancel={() => setEditingItem(null)}
        onSave={(updated) => {
          setCandidates((prev) => prev.map((c) => (c._key === updated._key ? updated : c)));
          setEditingItem(null);
        }}
      />
    </>
  );
}

// ============================================================================
// 2. SPREADSHEET CSV / EXCEL IMPORT MODAL (shared by Bank & Assessment Step 2)
// ============================================================================

export function SpreadsheetImportModal({
  open,
  mode,
  assessmentId,
  lockedGradeLevel,
  lockedSubjectName,
  summary,
  defaultGradeLevel,
  defaultSubjectId,
  onClose,
  onCommitted,
}: {
  open: boolean;
  mode: "BANK" | "ASSESSMENT";
  assessmentId?: string;
  lockedGradeLevel?: GradeLevel | null;
  lockedSubjectName?: string | null;
  summary?: QuestionBankSummaryResponse;
  defaultGradeLevel?: GradeLevel | null;
  defaultSubjectId?: string | null;
  onClose: () => void;
  onCommitted: () => void;
}) {
  const { message } = AntdApp.useApp();
  const gradeOptions = useMemo(
    () => getAuthorizedGrades(summary).map((g) => ({ value: g, label: getGradeLabel(g) })),
    [summary]
  );

  const [selectedGrade, setSelectedGrade] = useState<GradeLevel | undefined>(
    defaultGradeLevel ?? (gradeOptions.length === 1 ? gradeOptions[0].value : undefined)
  );
  const subjectOptions = useMemo(
    () => getSubjectsForGrade(summary, selectedGrade).map((s) => ({ value: s.id, label: s.name })),
    [summary, selectedGrade]
  );
  const [selectedSubject, setSelectedSubject] = useState<string | undefined>(() => {
    const subs = getSubjectsForGrade(summary, selectedGrade);
    if (defaultSubjectId && subs.some((s) => s.id === defaultSubjectId)) return defaultSubjectId;
    if (subs.length === 1) return subs[0].id;
    return undefined;
  });

  const [preview, setPreview] = useState<SpreadsheetImportPreviewResponse | null>(null);
  const [candidates, setCandidates] = useState<EditableCandidate[]>([]);
  const [editingItem, setEditingItem] = useState<EditableCandidate | null>(null);
  const [saveToBank, setSaveToBank] = useState(true);
  const [downloadingFmt, setDownloadingFmt] = useState<"csv" | "xlsx" | null>(null);

  const handleDownloadTemplate = async (format: "csv" | "xlsx") => {
    setDownloadingFmt(format);
    try {
      const blob = await questionBankApi.downloadImportTemplate(format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = format === "xlsx" ? "mau-nhap-cau-hoi-edunity.xlsx" : "mau-nhap-cau-hoi-edunity.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      message.error(getFriendlyErrorMessage(err, "Không thể tải file mẫu."));
    } finally {
      setDownloadingFmt(null);
    }
  };

  const previewMutation = useMutation({
    mutationFn: (file: File) =>
      questionBankApi.importPreview(file, {
        assessmentId: mode === "ASSESSMENT" ? assessmentId : undefined,
        gradeLevel: mode === "BANK" ? selectedGrade : undefined,
        subjectId: mode === "BANK" ? selectedSubject : undefined,
      }),
    onSuccess: (res) => {
      setPreview(res);
      setCandidates(
        res.validQuestions.map((q, i) => ({
          ...q,
          _key: `imp-${q.rowNumber ?? i}-${Date.now()}`,
          _selected: true,
        }))
      );
    },
    onError: (err) => {
      message.error(getFriendlyErrorMessage(err, "Không thể đọc file câu hỏi."));
    },
  });

  const commitMutation = useMutation({
    mutationFn: () => {
      const selected = candidates.filter((c) => c._selected);
      return questionBankApi.batchCommit({
        assessmentId: mode === "ASSESSMENT" ? assessmentId : undefined,
        gradeLevel: mode === "BANK" ? selectedGrade : undefined,
        subjectId: mode === "BANK" ? selectedSubject : undefined,
        saveToBank: mode === "ASSESSMENT" ? saveToBank : true,
        questions: selected.map((c) => ({
          questionType: c.questionType,
          difficulty: c.difficulty,
          prompt: c.prompt,
          options: c.options,
          correctAnswerKey: c.correctAnswerKey,
          sampleAnswerGuide: c.sampleAnswerGuide,
          explanation: c.explanation,
          suggestedPoints: c.suggestedPoints,
        })),
      });
    },
    onSuccess: (res) => {
      const count = mode === "ASSESSMENT" ? res.addedToAssessmentCount : res.addedToBankCount;
      const dupNote = res.skippedDuplicateCount > 0 ? ` (bỏ qua ${res.skippedDuplicateCount} câu trùng)` : "";
      message.success(
        mode === "ASSESSMENT"
          ? `Đã nhập ${count} câu hỏi vào đề kiểm tra${dupNote}.`
          : `Đã nhập ${count} câu hỏi vào ngân hàng${dupNote}.`
      );
      onCommitted();
      onClose();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể nhập câu hỏi.")),
  });

  const selectedCount = candidates.filter((c) => c._selected).length;
  const bankScopeReady = mode === "ASSESSMENT" || Boolean(selectedGrade && selectedSubject);

  return (
    <>
      <Modal
        open={open}
        onCancel={onClose}
        title={
          <Space>
            <FileExcelOutlined className="text-teal-700" />
            <span>Nhập câu hỏi từ CSV / Excel (.xlsx)</span>
          </Space>
        }
        width={900}
        zIndex={1160}
        destroyOnHidden
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Space>
              <Button
                size="small"
                icon={<FileTextOutlined />}
                loading={downloadingFmt === "csv"}
                onClick={() => void handleDownloadTemplate("csv")}
              >
                Tải mẫu CSV
              </Button>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                loading={downloadingFmt === "xlsx"}
                onClick={() => void handleDownloadTemplate("xlsx")}
              >
                Tải mẫu Excel (.xlsx)
              </Button>
            </Space>
            <Space>
              <Button onClick={onClose} disabled={commitMutation.isPending}>Hủy</Button>
              <Button
                type="primary"
                className="bg-teal-700 hover:bg-teal-800 border-none"
                disabled={selectedCount === 0 || !bankScopeReady}
                loading={commitMutation.isPending}
                onClick={() => commitMutation.mutate()}
              >
                {mode === "ASSESSMENT"
                  ? `Nhập ${selectedCount} câu hợp lệ vào đề`
                  : `Nhập ${selectedCount} câu hợp lệ vào ngân hàng`}
              </Button>
            </Space>
          </div>
        }
      >
        <div className="space-y-3.5">
          {mode === "ASSESSMENT" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs text-teal-900">
                <LockOutlined className="text-teal-700" />
                <span>
                  Khối lớp & môn học khóa theo lớp hiện tại:{" "}
                  <strong>{lockedSubjectName || "Chưa xác định"}</strong> ·{" "}
                  <strong>{getGradeLabel(lockedGradeLevel)}</strong>
                </span>
              </div>
              <Tag color="teal" className="!m-0 rounded-full text-[11px]">
                Hỗ trợ CSV UTF-8 / BOM và Excel .xlsx
              </Tag>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="mb-1 text-xs font-medium text-slate-700">Khối lớp nhập vào *</div>
                <Select
                  className="w-full"
                  placeholder="Chọn khối lớp"
                  value={selectedGrade}
                  options={gradeOptions}
                  onChange={(nextGrade: GradeLevel) => {
                    setSelectedGrade(nextGrade);
                    const nextSubs = getSubjectsForGrade(summary, nextGrade);
                    if (selectedSubject && !nextSubs.some((s) => s.id === selectedSubject)) {
                      setSelectedSubject(nextSubs.length === 1 ? nextSubs[0].id : undefined);
                    } else if (!selectedSubject && nextSubs.length === 1) {
                      setSelectedSubject(nextSubs[0].id);
                    }
                  }}
                />
              </div>
              <div>
                <div className="mb-1 text-xs font-medium text-slate-700">Môn học nhập vào *</div>
                <Select
                  className="w-full"
                  placeholder="Chọn môn học"
                  value={selectedSubject}
                  options={subjectOptions}
                  onChange={setSelectedSubject}
                />
              </div>
            </div>
          )}

          <Upload.Dragger
            accept=".csv,.xlsx"
            maxCount={1}
            showUploadList={false}
            disabled={previewMutation.isPending}
            beforeUpload={(file) => {
              previewMutation.mutate(file);
              return false;
            }}
          >
            <p className="ant-upload-drag-icon">
              <UploadOutlined className="text-teal-700" />
            </p>
            <p className="ant-upload-text text-sm font-medium text-slate-800">
              {previewMutation.isPending
                ? "Đang kiểm tra và phân tích file..."
                : preview
                  ? `Đã đọc: ${preview.fileName} — bấm hoặc kéo thả file khác để thay thế`
                  : "Kéo thả hoặc bấm để chọn file CSV (.csv) hoặc Excel (.xlsx)"}
            </p>
            <p className="ant-upload-hint text-xs text-slate-500">
              Cột chuẩn: Loại câu hỏi, Nội dung câu hỏi, Đáp án A–D, Đáp án đúng, Lời giải, Độ khó, Điểm gợi ý (tối đa 200 dòng, 5MB).
            </p>
          </Upload.Dragger>

          {preview && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Tag color="blue" className="!m-0">Tổng số dòng: {preview.totalRows}</Tag>
                <Tag color="green" className="!m-0">Hợp lệ: {preview.validCount}</Tag>
                <Tag color={preview.errorCount > 0 ? "red" : "default"} className="!m-0">
                  Lỗi / bỏ qua: {preview.errorCount}
                </Tag>
                {preview.duplicateCount > 0 && (
                  <Tag color="orange" className="!m-0">Trùng lặp: {preview.duplicateCount}</Tag>
                )}
              </div>

              {preview.errors.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-2.5">
                  <div className="mb-1.5 text-xs font-semibold text-rose-800">
                    Chi tiết dòng lỗi ({preview.errors.length} dòng sẽ không được nhập):
                  </div>
                  <Table
                    size="small"
                    rowKey="rowNumber"
                    pagination={{ pageSize: 5, hideOnSinglePage: true }}
                    dataSource={preview.errors}
                    columns={[
                      {
                        title: "Dòng",
                        dataIndex: "rowNumber",
                        width: 70,
                        render: (n: number) => <Tag color="red" className="!m-0">Dòng {n}</Tag>,
                      },
                      {
                        title: "Nội dung",
                        dataIndex: "rawPrompt",
                        width: 240,
                        render: (t: string) => <span className="text-xs text-slate-600">{t || "—"}</span>,
                      },
                      {
                        title: "Lý do lỗi",
                        dataIndex: "reasons",
                        render: (reasons: string[]) => (
                          <ul className="m-0 pl-4 text-xs text-rose-700 space-y-0.5">
                            {reasons.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        ),
                      },
                    ]}
                  />
                </div>
              )}

              <CandidatePreviewList
                candidates={candidates}
                onToggle={(key, checked) =>
                  setCandidates((prev) => prev.map((c) => (c._key === key ? { ...c, _selected: checked } : c)))
                }
                onToggleAll={(checked) =>
                  setCandidates((prev) => prev.map((c) => ({ ...c, _selected: checked })))
                }
                onEdit={(item) => setEditingItem(item)}
                onDelete={(key) => setCandidates((prev) => prev.filter((c) => c._key !== key))}
                onChangePoints={(key, pts) =>
                  setCandidates((prev) =>
                    prev.map((c) => (c._key === key ? { ...c, suggestedPoints: pts } : c))
                  )
                }
              />

              {mode === "ASSESSMENT" && candidates.length > 0 && (
                <Checkbox checked={saveToBank} onChange={(e) => setSaveToBank(e.target.checked)}>
                  Đồng thời lưu các câu hỏi hợp lệ vào ngân hàng câu hỏi ({lockedSubjectName} ·{" "}
                  {getGradeLabel(lockedGradeLevel)})
                </Checkbox>
              )}
            </div>
          )}
        </div>
      </Modal>

      <CandidateEditModal
        open={Boolean(editingItem)}
        candidate={editingItem}
        onCancel={() => setEditingItem(null)}
        onSave={(updated) => {
          setCandidates((prev) => prev.map((c) => (c._key === updated._key ? updated : c)));
          setEditingItem(null);
        }}
      />
    </>
  );
}
