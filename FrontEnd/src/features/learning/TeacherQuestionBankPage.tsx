import { useMemo, useState } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Checkbox,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from "antd";
import {
  AppstoreOutlined,
  CopyOutlined,
  EditOutlined,
  FileExcelOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  InboxOutlined,
  LockOutlined,
  PlusOutlined,
  RobotOutlined,
  SearchOutlined,
  TagsOutlined,
  UndoOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DIFFICULTY_COLORS,
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  assessmentApi,
  formatAnswerOptionText,
  questionBankApi,
  questionBankKeys,
  type BankQuestionItem,
  type QuestionBankSummaryResponse,
  type QuestionDifficulty,
  type QuestionType,
} from "./assessmentApi";
import { GRADE_LEVEL_LABELS, SUPPORTED_GRADE_LEVELS, type GradeLevel } from "../../types/catalog";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { AiQuestionGeneratorModal, SpreadsheetImportModal } from "./QuestionBatchTools";

const { Title, Text } = Typography;

function getGradeLabel(gradeLevel: GradeLevel | string | null | undefined): string {
  if (!gradeLevel) return "Chưa phân loại";
  return GRADE_LEVEL_LABELS[gradeLevel as GradeLevel] || gradeLevel;
}

function getSubjectsForGrade(
  summary: QuestionBankSummaryResponse | undefined,
  gradeLevel: string | null | undefined
) {
  if (!summary) return [];
  if (!gradeLevel || gradeLevel === "ALL" || gradeLevel === "UNCLASSIFIED") {
    return summary.subjects;
  }
  if (!summary.allowedPairs.length) return summary.subjects;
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

export function QuestionBankFormModal({
  open,
  initial,
  summary,
  defaultGradeLevel,
  defaultSubjectId,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: BankQuestionItem | null;
  summary?: QuestionBankSummaryResponse;
  defaultGradeLevel?: GradeLevel | null;
  defaultSubjectId?: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm();
  const questionType = Form.useWatch<QuestionType>("questionType", form) || initial?.questionType || "SINGLE_CHOICE";
  const selectedGrade = Form.useWatch<GradeLevel | undefined>("gradeLevel", form);

  const gradeOptions = useMemo(() => {
    const grades = getAuthorizedGrades(summary);
    const list = new Set<GradeLevel>(grades);
    if (initial?.gradeLevel) list.add(initial.gradeLevel);
    return [...list].map((g) => ({ value: g, label: getGradeLabel(g) }));
  }, [summary, initial]);

  const effectiveInitialGrade = initial?.gradeLevel ?? defaultGradeLevel ?? (gradeOptions.length === 1 ? gradeOptions[0].value : undefined);

  const subjectOptions = useMemo(() => {
    const grade = selectedGrade ?? effectiveInitialGrade;
    const subjects = getSubjectsForGrade(summary, grade);
    const list = subjects.map((s) => ({ value: s.id, label: s.name }));
    if (initial?.subjectId && initial.subjectName && !list.some((s) => s.value === initial.subjectId)) {
      list.push({ value: initial.subjectId, label: initial.subjectName });
    }
    return list;
  }, [summary, selectedGrade, effectiveInitialGrade, initial]);

  const effectiveInitialSubject = useMemo(() => {
    if (initial?.subjectId) return initial.subjectId;
    const subjects = getSubjectsForGrade(summary, effectiveInitialGrade);
    if (defaultSubjectId && subjects.some((s) => s.id === defaultSubjectId)) return defaultSubjectId;
    if (subjects.length === 1) return subjects[0].id;
    return undefined;
  }, [initial, summary, effectiveInitialGrade, defaultSubjectId]);

  const mutation = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const type = String(values.questionType || "SINGLE_CHOICE") as QuestionType;
      const payload: Record<string, unknown> = {
        gradeLevel: values.gradeLevel,
        subjectId: values.subjectId,
        questionType: type,
        difficulty: values.difficulty || "MEDIUM",
        prompt: String(values.prompt || "").trim(),
        suggestedPoints: Number(values.suggestedPoints || 1),
        explanation: String(values.explanation || "").trim(),
        sampleAnswerGuide: String(values.sampleAnswerGuide || "").trim(),
      };
      if (type === "TRUE_FALSE") {
        payload.options = [
          { key: "TRUE", text: "Đúng" },
          { key: "FALSE", text: "Sai" },
        ];
        payload.correctAnswerKey = String(values.correctAnswerKey || "TRUE");
      } else if (type === "SINGLE_CHOICE") {
        const opts = [
          { key: "A", text: String(values.optA || "").trim() },
          { key: "B", text: String(values.optB || "").trim() },
          { key: "C", text: String(values.optC || "").trim() },
          { key: "D", text: String(values.optD || "").trim() },
        ].filter((o) => o.text.length > 0);
        payload.options = opts;
        payload.correctAnswerKey = String(values.correctAnswerKey || "A");
      }
      if (initial) return questionBankApi.update(initial.id, payload);
      return questionBankApi.create(payload);
    },
    onSuccess: () => {
      message.success(initial ? "Đã cập nhật câu hỏi trong ngân hàng." : "Đã thêm câu hỏi vào ngân hàng.");
      onSaved();
      onClose();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu câu hỏi.")),
  });

  const optMap = new Map((initial?.options || []).map((o) => [o.key, o.text]));

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={initial ? "Chỉnh sửa câu hỏi ngân hàng" : "Thêm câu hỏi vào ngân hàng"}
      okText={initial ? "Lưu thay đổi" : "Thêm câu hỏi"}
      cancelText="Hủy"
      okButtonProps={{ loading: mutation.isPending, className: "bg-teal-700 border-none" }}
      onOk={() => form.submit()}
      width={700}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          gradeLevel: effectiveInitialGrade,
          subjectId: effectiveInitialSubject,
          questionType: initial?.questionType || "SINGLE_CHOICE",
          difficulty: initial?.difficulty || "MEDIUM",
          prompt: initial?.prompt || "",
          suggestedPoints: initial?.suggestedPoints ?? 1,
          correctAnswerKey: initial?.correctAnswerKey || (initial?.questionType === "TRUE_FALSE" ? "TRUE" : "A"),
          optA: optMap.get("A") || "",
          optB: optMap.get("B") || "",
          optC: optMap.get("C") || "",
          optD: optMap.get("D") || "",
          explanation: initial?.explanation || "",
          sampleAnswerGuide: initial?.sampleAnswerGuide || "",
        }}
        onFinish={(values) => mutation.mutate(values)}
      >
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
                const nextSubjects = getSubjectsForGrade(summary, nextGrade);
                const curSub = form.getFieldValue("subjectId");
                if (curSub && !nextSubjects.some((s) => s.id === curSub)) {
                  form.setFieldValue("subjectId", nextSubjects.length === 1 ? nextSubjects[0].id : undefined);
                } else if (!curSub && nextSubjects.length === 1) {
                  form.setFieldValue("subjectId", nextSubjects[0].id);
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
          <Form.Item name="difficulty" label="Mức độ khó" rules={[{ required: true }]}>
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

        <Form.Item
          name="prompt"
          label="Nội dung câu hỏi"
          rules={[{ required: true, whitespace: true, message: "Nhập nội dung câu hỏi." }]}
        >
          <Input.TextArea rows={3} maxLength={5000} placeholder="Nhập nội dung câu hỏi..." />
        </Form.Item>

        {questionType === "SINGLE_CHOICE" && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Form.Item name="optA" label="Phương án A" rules={[{ required: true, whitespace: true, message: "Nhập phương án A." }]}>
                <Input maxLength={2000} />
              </Form.Item>
              <Form.Item name="optB" label="Phương án B" rules={[{ required: true, whitespace: true, message: "Nhập phương án B." }]}>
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

        {questionType === "TRUE_FALSE" && (
          <Form.Item name="correctAnswerKey" label="Đáp án đúng" rules={[{ required: true }]}>
            <Radio.Group>
              <Radio value="TRUE">Đúng</Radio>
              <Radio value="FALSE">Sai</Radio>
            </Radio.Group>
          </Form.Item>
        )}

        {questionType === "SHORT_ANSWER" && (
          <Form.Item name="sampleAnswerGuide" label="Đáp án tham khảo / gợi ý chấm">
            <Input.TextArea rows={2} maxLength={3000} />
          </Form.Item>
        )}

        <Form.Item name="explanation" label="Lời giải thích (tùy chọn)">
          <Input.TextArea rows={2} maxLength={3000} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function BulkClassifyModal({
  open,
  questionIds,
  summary,
  onClose,
  onSaved,
}: {
  open: boolean;
  questionIds: string[];
  summary?: QuestionBankSummaryResponse;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm();
  const selectedGrade = Form.useWatch<GradeLevel | undefined>("gradeLevel", form);

  const gradeOptions = useMemo(
    () => getAuthorizedGrades(summary).map((g) => ({ value: g, label: getGradeLabel(g) })),
    [summary]
  );

  const subjectOptions = useMemo(() => {
    const subjects = getSubjectsForGrade(summary, selectedGrade);
    return subjects.map((s) => ({ value: s.id, label: s.name }));
  }, [summary, selectedGrade]);

  const mutation = useMutation({
    mutationFn: (values: { gradeLevel: string; subjectId: string }) =>
      questionBankApi.bulkClassify({
        questionIds,
        gradeLevel: values.gradeLevel,
        subjectId: values.subjectId,
      }),
    onSuccess: (res) => {
      message.success(`Đã phân loại ${res.updatedCount} câu hỏi vào ${getGradeLabel(res.gradeLevel)}.`);
      onSaved();
      onClose();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể phân loại câu hỏi.")),
  });

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`Phân loại nhanh ${questionIds.length} câu hỏi`}
      okText="Cập nhật phân loại"
      cancelText="Hủy"
      okButtonProps={{ loading: mutation.isPending, className: "bg-teal-700 border-none" }}
      onOk={() => form.submit()}
      width={480}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) => mutation.mutate(values)}
      >
        <Alert
          type="info"
          showIcon
          className="mb-4 rounded-xl"
          title="Các câu hỏi đã chọn sẽ được gán vào khối lớp và môn học dưới đây. Đề kiểm tra đã tạo trước đó không bị ảnh hưởng."
        />
        <Form.Item
          name="gradeLevel"
          label="Khối lớp"
          rules={[{ required: true, message: "Vui lòng chọn khối lớp." }]}
        >
          <Select
            placeholder="Chọn khối lớp"
            options={gradeOptions}
            onChange={(nextGrade: GradeLevel) => {
              const nextSubjects = getSubjectsForGrade(summary, nextGrade);
              const curSub = form.getFieldValue("subjectId");
              if (curSub && !nextSubjects.some((s) => s.id === curSub)) {
                form.setFieldValue("subjectId", nextSubjects.length === 1 ? nextSubjects[0].id : undefined);
              } else if (!curSub && nextSubjects.length === 1) {
                form.setFieldValue("subjectId", nextSubjects[0].id);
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
      </Form>
    </Modal>
  );
}

export function QuestionBankPickerModal({
  open,
  assessmentId,
  classGradeLevel,
  classSubjectName,
  onClose,
  onConfirm,
  loading = false,
}: {
  open: boolean;
  assessmentId: string;
  classGradeLevel?: GradeLevel | null;
  classSubjectName?: string | null;
  onClose: () => void;
  onConfirm: (items: Array<{ questionId: string; points: number }>, autoDistributePoints: boolean) => void;
  loading?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<string>("ALL");
  const [questionType, setQuestionType] = useState<string>("ALL");
  const [mode, setMode] = useState<"QUICK" | "MANUAL">("MANUAL");
  const [quickCounts, setQuickCounts] = useState({ EASY: 0, MEDIUM: 0, HARD: 0 });
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>({});
  const [selectedQuestions, setSelectedQuestions] = useState<Record<string, BankQuestionItem>>({});
  const [quickSelectionPending, setQuickSelectionPending] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  const quickCountsQuery = useQuery({
    queryKey: [...questionBankKeys, "quick-counts", assessmentId, search.trim(), questionType],
    queryFn: async () => {
      const [easy, medium, hard] = await Promise.all((["EASY", "MEDIUM", "HARD"] as const).map((level) =>
        questionBankApi.list({
          assessmentId,
          search: search.trim() || undefined,
          questionType: questionType === "ALL" ? undefined : questionType,
          difficulty: level,
          archived: "false",
          page: 1,
          pageSize: 1,
        })
      ));
      return { EASY: easy.total, MEDIUM: medium.total, HARD: hard.total };
    },
    enabled: open && Boolean(assessmentId) && mode === "QUICK",
  });

  const assessmentDetailQuery = useQuery({
    queryKey: [...questionBankKeys, "picker-assessment", assessmentId],
    queryFn: () => assessmentApi.getAssessmentDetail(assessmentId),
    enabled: open && Boolean(assessmentId) && mode === "QUICK",
  });

  const query = useQuery({
    queryKey: [...questionBankKeys, "picker", assessmentId, search, difficulty, questionType],
    queryFn: () =>
      questionBankApi.list({
        assessmentId,
        search: search.trim() || undefined,
        difficulty: difficulty === "ALL" ? undefined : difficulty,
        questionType: questionType === "ALL" ? undefined : questionType,
        archived: "false",
        pageSize: 100,
      }),
    enabled: open && Boolean(assessmentId),
  });

  const selectedIds = Object.keys(selectedMap);
  const items = query.data?.items ?? [];
  const requestedQuickCount = quickCounts.EASY + quickCounts.MEDIUM + quickCounts.HARD;
  const existingQuestionCount = assessmentDetailQuery.data?.questionCount ?? 0;
  const lockedGrade = query.data?.lockedScope?.gradeLevel ?? classGradeLevel ?? null;
  const lockedSubjectName = query.data?.lockedScope?.subjectName ?? classSubjectName ?? null;
  const missingClassification = open && !query.isPending && (!lockedGrade || !lockedSubjectName);

  const toggleItem = (q: BankQuestionItem, checked: boolean) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (checked) next[q.id] = q.suggestedPoints;
      else delete next[q.id];
      return next;
    });
    setSelectedQuestions((prev) => {
      const next = { ...prev };
      if (checked) next[q.id] = q;
      else delete next[q.id];
      return next;
    });
  };

  const pickRandomForDifficulty = async (
    level: QuestionDifficulty,
    count: number
  ): Promise<{ questions: BankQuestionItem[]; shortage?: number }> => {
    if (count < 1) return { questions: [] };
    const pageSize = 100;
    const first = await questionBankApi.list({
      assessmentId,
      search: search.trim() || undefined,
      questionType: questionType === "ALL" ? undefined : questionType,
      difficulty: level,
      archived: "false",
      page: 1,
      pageSize,
    });
    if (first.total < count) return { questions: [], shortage: first.total };

    // Reservoir sampling selects uniformly across all pages without loading the whole bank at once.
    const sample: BankQuestionItem[] = [];
    const seenIds = new Set<string>();
    let seen = 0;
    const consumePage = (pageItems: BankQuestionItem[]) => {
      for (const item of pageItems) {
        if (seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        seen += 1;
        if (sample.length < count) sample.push(item);
        else {
          const swap = Math.floor(Math.random() * seen);
          if (swap < count) sample[swap] = item;
        }
      }
    };
    consumePage(first.items);
    const pageCount = Math.ceil(first.total / pageSize);
    for (let page = 2; page <= pageCount; page += 1) {
      const result = await questionBankApi.list({
        assessmentId,
        search: search.trim() || undefined,
        questionType: questionType === "ALL" ? undefined : questionType,
        difficulty: level,
        archived: "false",
        page,
        pageSize,
      });
      consumePage(result.items);
    }
    if (sample.length < count) return { questions: [], shortage: seenIds.size };
    return { questions: sample };
  };

  const chooseQuickQuestions = async () => {
    if (requestedQuickCount < 1) {
      setQuickError("Nhập số câu cần chọn cho ít nhất một mức độ.");
      return;
    }
    if (existingQuestionCount + requestedQuickCount > 1000) {
      setQuickError("Đề có thể có tối đa 1.000 câu để phân bổ chính xác trên thang điểm 10.");
      return;
    }
    setQuickSelectionPending(true);
    setQuickError(null);
    try {
      const [easy, medium, hard] = await Promise.all([
        pickRandomForDifficulty("EASY", quickCounts.EASY),
        pickRandomForDifficulty("MEDIUM", quickCounts.MEDIUM),
        pickRandomForDifficulty("HARD", quickCounts.HARD),
      ]);
      const shortage: string[] = [];
      if (easy.shortage !== undefined) shortage.push(`Dễ: cần ${quickCounts.EASY}, còn ${easy.shortage}`);
      if (medium.shortage !== undefined) shortage.push(`Trung bình: cần ${quickCounts.MEDIUM}, còn ${medium.shortage}`);
      if (hard.shortage !== undefined) shortage.push(`Khó: cần ${quickCounts.HARD}, còn ${hard.shortage}`);
      if (shortage.length) {
        setQuickError(`Ngân hàng chưa đủ câu hỏi — ${shortage.join("; ")}.`);
        return;
      }
      const chosen = [...easy.questions, ...medium.questions, ...hard.questions];
      setSelectedMap(Object.fromEntries(chosen.map((item) => [item.id, item.suggestedPoints])));
      setSelectedQuestions(Object.fromEntries(chosen.map((item) => [item.id, item])));
    } catch (error) {
      setQuickError(getFriendlyErrorMessage(error, "Không thể chọn câu hỏi ngẫu nhiên từ ngân hàng."));
    } finally {
      setQuickSelectionPending(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={() => {
        setSelectedMap({});
        setSelectedQuestions({});
        setQuickError(null);
        onClose();
      }}
      title={`Thêm từ ngân hàng câu hỏi (đã chọn: ${selectedIds.length})`}
      okText={`Thêm ${selectedIds.length} câu vào đề`}
      cancelText="Hủy"
      okButtonProps={{
        disabled: selectedIds.length === 0,
        loading,
        className: "bg-teal-700 border-none",
      }}
      onOk={() => {
        onConfirm(selectedIds.map((id) => ({ questionId: id, points: selectedMap[id] })), mode === "QUICK");
        setSelectedMap({});
        setSelectedQuestions({});
      }}
      width={860}
      zIndex={1150}
      destroyOnHidden
    >
      <div className="space-y-3">
        <Radio.Group
          value={mode}
          onChange={(event) => {
            setMode(event.target.value);
            setSelectedMap({});
            setSelectedQuestions({});
            if (event.target.value === "QUICK") setDifficulty("ALL");
            setQuickError(null);
          }}
          optionType="button"
          buttonStyle="solid"
          options={[
            { value: "QUICK", label: "Chọn nhanh" },
            { value: "MANUAL", label: "Chọn thủ công" },
          ]}
        />
        {mode === "QUICK" && (
          <Card size="small" className="border-teal-200 bg-teal-50/50">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(["EASY", "MEDIUM", "HARD"] as const).map((level) => (
                <label key={level} className="flex items-center justify-between gap-2 text-sm font-medium text-slate-700">
                  {DIFFICULTY_LABELS[level]}
                  <InputNumber
                    min={0}
                    max={1000}
                    precision={0}
                    value={quickCounts[level]}
                    onChange={(value) => setQuickCounts((prev) => ({ ...prev, [level]: Number(value || 0) }))}
                    aria-label={`Số câu ${DIFFICULTY_LABELS[level]}`}
                  />
                </label>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Tổng cần chọn: <strong>{requestedQuickCount}</strong> câu
                {quickCountsQuery.isPending ? " · Đang kiểm tra ngân hàng…" : ` · Có thể dùng: Dễ ${quickCountsQuery.data?.EASY ?? 0}, Trung bình ${quickCountsQuery.data?.MEDIUM ?? 0}, Khó ${quickCountsQuery.data?.HARD ?? 0}`}
              </span>
              <Button size="small" type="primary" className="bg-teal-700" loading={quickSelectionPending} onClick={() => void chooseQuickQuestions()}>
                Chọn ngẫu nhiên
              </Button>
            </div>
            {quickError && <Alert className="mt-3" type="warning" showIcon title={quickError} />}
            {existingQuestionCount + requestedQuickCount > 1000 && (
              <Alert className="mt-3" type="warning" showIcon title="Đề có thể có tối đa 1.000 câu để phân bổ chính xác trên thang điểm 10." />
            )}
          </Card>
        )}
        {selectedIds.length > 0 && (
          <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <strong>Đang xem trước {selectedIds.length} câu đã chọn</strong>
              {mode === "QUICK" && <Button size="small" onClick={() => void chooseQuickQuestions()}>Chọn lại ngẫu nhiên</Button>}
            </div>
            <ol className="mb-0 max-h-40 space-y-1 overflow-auto pl-5 text-xs text-slate-700">
              {selectedIds.map((id) => (
                <li key={id}>
                  {selectedQuestions[id] && (
                    <Tag className="!mr-1" color={DIFFICULTY_COLORS[selectedQuestions[id].difficulty]}>
                      {DIFFICULTY_LABELS[selectedQuestions[id].difficulty]}
                    </Tag>
                  )}
                  {selectedQuestions[id]?.prompt || id}
                </li>
              ))}
            </ol>
          </section>
        )}
        {lockedGrade && lockedSubjectName ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-teal-900">
              <LockOutlined className="text-teal-700" />
              <span>
                Đang lọc tự động theo lớp hiện tại:{" "}
                <strong>{lockedSubjectName}</strong> · <strong>{getGradeLabel(lockedGrade)}</strong>
              </span>
            </div>
            <Tag color="teal" className="!m-0 rounded-full text-[11px]">
              Chỉ câu đã phân loại đúng khối & môn
            </Tag>
          </div>
        ) : missingClassification ? (
          <Alert
            type="warning"
            showIcon
            title="Lớp học chưa có đầy đủ thông tin khối lớp và môn học nên không thể chọn câu hỏi từ ngân hàng."
          />
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Input
            prefix={<SearchOutlined />}
            placeholder="Tìm theo nội dung câu hỏi..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-[200px]"
            allowClear
          />
          {mode === "MANUAL" && (
            <Select
              value={difficulty}
              onChange={setDifficulty}
              style={{ width: 150 }}
              options={[
                { value: "ALL", label: "Mọi độ khó" },
                { value: "EASY", label: "Dễ" },
                { value: "MEDIUM", label: "Trung bình" },
                { value: "HARD", label: "Khó" },
              ]}
            />
          )}
          <Select
            value={questionType}
            onChange={setQuestionType}
            style={{ width: 190 }}
            options={[
              { value: "ALL", label: "Mọi loại câu" },
              { value: "SINGLE_CHOICE", label: QUESTION_TYPE_LABELS.SINGLE_CHOICE },
              { value: "TRUE_FALSE", label: QUESTION_TYPE_LABELS.TRUE_FALSE },
              { value: "SHORT_ANSWER", label: QUESTION_TYPE_LABELS.SHORT_ANSWER },
            ]}
          />
        </div>

        {query.isPending ? (
          <div className="py-10 text-center"><Spin /></div>
        ) : query.isError ? (
          <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được ngân hàng câu hỏi.")} />
        ) : items.length === 0 ? (
          <Empty
            description={
              lockedGrade && lockedSubjectName
                ? `Chưa có câu hỏi nào thuộc ${lockedSubjectName} · ${getGradeLabel(lockedGrade)} trong ngân hàng của bạn.`
                : "Chưa có câu hỏi phù hợp trong ngân hàng của bạn."
            }
          />
        ) : (
          <div className="max-h-[52vh] overflow-auto space-y-2 pr-1">
            {items.map((q) => {
              const checked = selectedMap[q.id] !== undefined;
              return (
                <div
                  key={q.id}
                  className={`flex flex-wrap items-start gap-3 rounded-xl border p-3 transition-colors ${
                    checked ? "border-teal-400 bg-teal-50/50" : "border-slate-200 bg-white"
                  }`}
                >
                  <Checkbox disabled={mode === "QUICK"} checked={checked} onChange={(e) => toggleItem(q, e.target.checked)} className="mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag className="!m-0" color={DIFFICULTY_COLORS[q.difficulty]}>
                        {DIFFICULTY_LABELS[q.difficulty]}
                      </Tag>
                      <Tag className="!m-0">{QUESTION_TYPE_LABELS[q.questionType]}</Tag>
                      <Tag className="!m-0" color="cyan">Gợi ý: {q.suggestedPoints} đ</Tag>
                    </div>
                    <p className="m-0 text-sm text-slate-900 whitespace-pre-wrap">{q.prompt}</p>
                    {q.questionType === "TRUE_FALSE" && (
                      <div className="text-xs text-slate-500">
                        Đáp án: <strong>{formatAnswerOptionText("TRUE_FALSE", q.correctAnswerKey)}</strong>
                      </div>
                    )}
                  </div>
                  {checked && mode === "MANUAL" && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs text-slate-600">Điểm:</span>
                      <InputNumber
                        size="small"
                        min={0.25}
                        max={10}
                        step={0.25}
                        value={selectedMap[q.id]}
                        onChange={(val) =>
                          setSelectedMap((prev) => ({ ...prev, [q.id]: Number(val) || q.suggestedPoints }))
                        }
                        style={{ width: 72 }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function TeacherQuestionBankPage() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [selectedGrade, setSelectedGrade] = useState<string>("ALL");
  const [subjectId, setSubjectId] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<string>("ALL");
  const [questionType, setQuestionType] = useState<string>("ALL");
  const [archived, setArchived] = useState<string>("false");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editing, setEditing] = useState<BankQuestionItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const summaryQuery = useQuery({
    queryKey: [...questionBankKeys, "summary", archived],
    queryFn: () => questionBankApi.summary({ archived }),
  });

  const summary = summaryQuery.data;
  const availableSubjects = useMemo(
    () => getSubjectsForGrade(summary, selectedGrade),
    [summary, selectedGrade]
  );

  const effectiveSubjectId =
    selectedGrade === "UNCLASSIFIED" || subjectId === "ALL" ? undefined : subjectId;

  const query = useQuery({
    queryKey: [
      ...questionBankKeys,
      "list",
      selectedGrade,
      effectiveSubjectId,
      search,
      difficulty,
      questionType,
      archived,
      page,
      pageSize,
    ],
    queryFn: () =>
      questionBankApi.list({
        gradeLevel: selectedGrade === "ALL" ? undefined : selectedGrade,
        subjectId: effectiveSubjectId,
        search: search.trim() || undefined,
        difficulty: difficulty === "ALL" ? undefined : difficulty,
        questionType: questionType === "ALL" ? undefined : questionType,
        archived,
        page,
        pageSize,
      }),
  });

  const refresh = () => {
    setSelectedRowKeys([]);
    void queryClient.invalidateQueries({ queryKey: questionBankKeys });
  };

  const handleSelectGrade = (nextGrade: string) => {
    setSelectedGrade(nextGrade);
    setPage(1);
    setSelectedRowKeys([]);
    if (nextGrade === "UNCLASSIFIED") {
      setSubjectId("ALL");
    } else if (subjectId !== "ALL") {
      const nextSubjects = getSubjectsForGrade(summary, nextGrade);
      if (!nextSubjects.some((s) => s.id === subjectId)) {
        setSubjectId("ALL");
      }
    }
  };

  const cloneMutation = useMutation({
    mutationFn: (id: string) => questionBankApi.clone(id),
    onSuccess: () => {
      message.success("Đã nhân bản câu hỏi.");
      refresh();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể nhân bản câu hỏi.")),
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, nextArchived }: { id: string; nextArchived: boolean }) =>
      questionBankApi.archive(id, nextArchived),
    onSuccess: (_, vars) => {
      message.success(vars.nextArchived ? "Đã lưu trữ câu hỏi." : "Đã khôi phục câu hỏi.");
      refresh();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể cập nhật câu hỏi.")),
  });

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  const activeFolderLabel =
    selectedGrade === "ALL"
      ? "Tất cả khối lớp"
      : selectedGrade === "UNCLASSIFIED"
        ? "Chưa phân loại"
        : getGradeLabel(selectedGrade);

  const defaultModalGrade: GradeLevel | null =
    selectedGrade !== "ALL" && selectedGrade !== "UNCLASSIFIED" ? (selectedGrade as GradeLevel) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title level={3} className="!m-0 text-slate-900">Ngân hàng câu hỏi</Title>
          <Text className="text-sm text-slate-500">
            Quản lý kho câu hỏi riêng theo từng khối lớp và môn học để tái sử dụng chính xác khi tạo đề kiểm tra.
          </Text>
        </div>
        <Space wrap size={8}>
          <Button
            icon={<RobotOutlined />}
            className="border-teal-300 text-teal-800 hover:border-teal-500 rounded-xl font-medium"
            onClick={() => setAiModalOpen(true)}
          >
            AI tạo câu hỏi
          </Button>
          <Button
            icon={<FileExcelOutlined />}
            className="border-teal-300 text-teal-800 hover:border-teal-500 rounded-xl font-medium"
            onClick={() => setImportModalOpen(true)}
          >
            Nhập CSV/Excel
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bg-teal-700 hover:bg-teal-800 border-none rounded-xl font-semibold"
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            Thêm câu hỏi
          </Button>
        </Space>
      </div>

      {/* Grade Folder Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => handleSelectGrade("ALL")}
          className={`group flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
            selectedGrade === "ALL"
              ? "border-teal-600 bg-teal-50/80 shadow-sm ring-1 ring-teal-600/20"
              : "border-slate-200/90 bg-white hover:border-teal-300 hover:bg-teal-50/30"
          }`}
        >
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              selectedGrade === "ALL"
                ? "bg-teal-700 text-white"
                : "bg-teal-50 text-teal-700 group-hover:bg-teal-100"
            }`}
          >
            <AppstoreOutlined className="text-base" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-slate-900">Tất cả khối</div>
            <div className="text-xs text-slate-500">{summary?.totalCount ?? 0} câu hỏi</div>
          </div>
        </button>

        {(summary?.gradeFolders ?? []).map((folder) => {
          const isSelected = selectedGrade === folder.gradeLevel;
          return (
            <button
              key={folder.gradeLevel}
              type="button"
              onClick={() => handleSelectGrade(folder.gradeLevel)}
              className={`group flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                isSelected
                  ? "border-teal-600 bg-teal-50/80 shadow-sm ring-1 ring-teal-600/20"
                  : "border-slate-200/90 bg-white hover:border-teal-300 hover:bg-teal-50/30"
              }`}
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  isSelected
                    ? "bg-teal-700 text-white"
                    : "bg-teal-50 text-teal-700 group-hover:bg-teal-100"
                }`}
              >
                {isSelected ? <FolderOpenOutlined className="text-base" /> : <FolderOutlined className="text-base" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-slate-900">
                  {getGradeLabel(folder.gradeLevel)}
                </div>
                <div className="text-xs text-slate-500">{folder.count} câu hỏi</div>
              </div>
            </button>
          );
        })}

        {(summary?.unclassifiedCount ?? 0) > 0 && (
          <button
            type="button"
            onClick={() => handleSelectGrade("UNCLASSIFIED")}
            className={`group flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
              selectedGrade === "UNCLASSIFIED"
                ? "border-amber-500 bg-amber-50/90 shadow-sm ring-1 ring-amber-500/20"
                : "border-amber-200 bg-amber-50/40 hover:border-amber-400 hover:bg-amber-50/70"
            }`}
          >
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                selectedGrade === "UNCLASSIFIED"
                  ? "bg-amber-600 text-white"
                  : "bg-amber-100 text-amber-700"
              }`}
            >
              <WarningOutlined className="text-base" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-amber-950">Chưa phân loại</div>
              <div className="text-xs text-amber-700">{summary?.unclassifiedCount ?? 0} câu hỏi</div>
            </div>
          </button>
        )}
      </div>

      <Card className="rounded-2xl border-teal-100 shadow-2xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-800">{activeFolderLabel}</span>
            <Tag color="teal" className="!m-0 rounded-full">{total} câu hỏi</Tag>
          </div>
          {selectedGrade === "UNCLASSIFIED" && (
            <span className="text-xs text-amber-700">
              Chọn các câu hỏi bên dưới và bấm “Phân loại khối & môn” để đưa vào đúng thư mục khối lớp.
            </span>
          )}
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            prefix={<SearchOutlined />}
            placeholder="Tìm kiếm nội dung câu hỏi..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="flex-1 min-w-[200px]"
            allowClear
          />
          {selectedGrade !== "UNCLASSIFIED" && (
            <Select
              value={subjectId}
              onChange={(val) => {
                setSubjectId(val);
                setPage(1);
              }}
              style={{ width: 180 }}
              options={[
                { value: "ALL", label: "Mọi môn học" },
                ...availableSubjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          )}
          <Select
            value={difficulty}
            onChange={(val) => {
              setDifficulty(val);
              setPage(1);
            }}
            style={{ width: 140 }}
            options={[
              { value: "ALL", label: "Mọi độ khó" },
              { value: "EASY", label: "Dễ" },
              { value: "MEDIUM", label: "Trung bình" },
              { value: "HARD", label: "Khó" },
            ]}
          />
          <Select
            value={questionType}
            onChange={(val) => {
              setQuestionType(val);
              setPage(1);
            }}
            style={{ width: 185 }}
            options={[
              { value: "ALL", label: "Mọi loại câu hỏi" },
              { value: "SINGLE_CHOICE", label: QUESTION_TYPE_LABELS.SINGLE_CHOICE },
              { value: "TRUE_FALSE", label: QUESTION_TYPE_LABELS.TRUE_FALSE },
              { value: "SHORT_ANSWER", label: QUESTION_TYPE_LABELS.SHORT_ANSWER },
            ]}
          />
          <Select
            value={archived}
            onChange={(val) => {
              setArchived(val);
              setPage(1);
            }}
            style={{ width: 150 }}
            options={[
              { value: "false", label: "Đang sử dụng" },
              { value: "true", label: "Đã lưu trữ" },
              { value: "all", label: "Tất cả" },
            ]}
          />
        </div>

        {selectedRowKeys.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2">
            <span className="text-sm font-medium text-teal-900">
              Đã chọn <strong>{selectedRowKeys.length}</strong> câu hỏi
            </span>
            <Space size={8}>
              <Button
                size="small"
                type="primary"
                icon={<TagsOutlined />}
                className="bg-teal-700 hover:bg-teal-800 border-none rounded-lg"
                onClick={() => setBulkModalOpen(true)}
              >
                Phân loại khối & môn
              </Button>
              <Button size="small" onClick={() => setSelectedRowKeys([])}>
                Bỏ chọn
              </Button>
            </Space>
          </div>
        )}

        {query.isError && (
          <Alert
            type="error"
            showIcon
            className="mb-3"
            title={getFriendlyErrorMessage(query.error, "Không tải được ngân hàng câu hỏi.")}
          />
        )}

        <Table
          rowKey="id"
          loading={query.isPending}
          dataSource={items}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys.map(String)),
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            showTotal: (t) => `Tổng ${t} câu hỏi`,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage);
              setPageSize(nextSize);
              setSelectedRowKeys([]);
            },
          }}
          locale={{
            emptyText: (
              <Empty
                description={
                  selectedGrade === "UNCLASSIFIED"
                    ? "Không có câu hỏi chưa phân loại."
                    : "Chưa có câu hỏi nào trong thư mục này."
                }
              />
            ),
          }}
          columns={[
            {
              title: "Nội dung câu hỏi",
              dataIndex: "prompt",
              key: "prompt",
              render: (text: string, record) => (
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {record.gradeLevel && record.subjectName ? (
                      <>
                        <Tag color="teal" className="!m-0 rounded-full text-[11px]">
                          {getGradeLabel(record.gradeLevel)}
                        </Tag>
                        <Tag color="cyan" className="!m-0 rounded-full text-[11px]">
                          {record.subjectName}
                        </Tag>
                      </>
                    ) : (
                      <Tag color="warning" className="!m-0 rounded-full text-[11px]">
                        Chưa phân loại
                      </Tag>
                    )}
                  </div>
                  <div className="font-medium text-slate-900 whitespace-pre-wrap break-words">{text}</div>
                  {record.questionType === "TRUE_FALSE" && (
                    <div className="text-xs text-slate-500">
                      Đáp án: <strong>{formatAnswerOptionText("TRUE_FALSE", record.correctAnswerKey)}</strong>
                    </div>
                  )}
                  {record.questionType === "SINGLE_CHOICE" && record.correctAnswerKey && (
                    <div className="text-xs text-slate-500">
                      Đáp án đúng: <strong>{record.correctAnswerKey}</strong>
                    </div>
                  )}
                </div>
              ),
            },
            {
              title: "Loại",
              dataIndex: "questionType",
              key: "questionType",
              width: 150,
              render: (t: QuestionType) => <Tag className="!m-0">{QUESTION_TYPE_LABELS[t]}</Tag>,
            },
            {
              title: "Độ khó",
              dataIndex: "difficulty",
              key: "difficulty",
              width: 108,
              render: (d: QuestionDifficulty) => (
                <Tag color={DIFFICULTY_COLORS[d]} className="!m-0">{DIFFICULTY_LABELS[d]}</Tag>
              ),
            },
            {
              title: "Điểm",
              dataIndex: "suggestedPoints",
              key: "suggestedPoints",
              width: 78,
              render: (p: number) => <span className="font-semibold text-teal-800">{p} đ</span>,
            },
            {
              title: "Thao tác",
              key: "actions",
              width: 126,
              render: (_, record) => (
                <Space size={4}>
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    aria-label="Sửa câu hỏi"
                    onClick={() => {
                      setEditing(record);
                      setModalOpen(true);
                    }}
                  />
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    aria-label="Nhân bản câu hỏi"
                    loading={cloneMutation.isPending && cloneMutation.variables === record.id}
                    onClick={() => cloneMutation.mutate(record.id)}
                  />
                  {record.archivedAt ? (
                    <Button
                      size="small"
                      icon={<UndoOutlined />}
                      aria-label="Khôi phục câu hỏi"
                      onClick={() => archiveMutation.mutate({ id: record.id, nextArchived: false })}
                    />
                  ) : (
                    <Popconfirm
                      title="Lưu trữ câu hỏi này?"
                      description="Các đề kiểm tra cũ đã sử dụng câu hỏi này không bị ảnh hưởng."
                      onConfirm={() => archiveMutation.mutate({ id: record.id, nextArchived: true })}
                      okText="Lưu trữ"
                      cancelText="Hủy"
                    >
                      <Button size="small" icon={<InboxOutlined />} aria-label="Lưu trữ câu hỏi" />
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      {modalOpen && (
        <QuestionBankFormModal
          open
          initial={editing}
          summary={summary}
          defaultGradeLevel={defaultModalGrade}
          defaultSubjectId={subjectId !== "ALL" ? subjectId : null}
          onClose={() => setModalOpen(false)}
          onSaved={refresh}
        />
      )}

      {bulkModalOpen && (
        <BulkClassifyModal
          open
          questionIds={selectedRowKeys}
          summary={summary}
          onClose={() => setBulkModalOpen(false)}
          onSaved={refresh}
        />
      )}

      {aiModalOpen && (
        <AiQuestionGeneratorModal
          open
          mode="BANK"
          summary={summary}
          defaultGradeLevel={defaultModalGrade}
          defaultSubjectId={subjectId !== "ALL" ? subjectId : null}
          onClose={() => setAiModalOpen(false)}
          onCommitted={refresh}
        />
      )}

      {importModalOpen && (
        <SpreadsheetImportModal
          open
          mode="BANK"
          summary={summary}
          defaultGradeLevel={defaultModalGrade}
          defaultSubjectId={subjectId !== "ALL" ? subjectId : null}
          onClose={() => setImportModalOpen(false)}
          onCommitted={refresh}
        />
      )}
    </div>
  );
}
