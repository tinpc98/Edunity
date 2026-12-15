import { useState } from "react";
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
  CopyOutlined,
  EditOutlined,
  InboxOutlined,
  PlusOutlined,
  SearchOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DIFFICULTY_COLORS,
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  formatAnswerOptionText,
  questionBankApi,
  questionBankKeys,
  type BankQuestionItem,
  type QuestionDifficulty,
  type QuestionType,
} from "./assessmentApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Title, Text } = Typography;

export function QuestionBankFormModal({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: BankQuestionItem | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm();
  const questionType = Form.useWatch<QuestionType>("questionType", form) || initial?.questionType || "SINGLE_CHOICE";

  const mutation = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const type = String(values.questionType || "SINGLE_CHOICE") as QuestionType;
      const payload: Record<string, unknown> = {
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
      width={680}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{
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

        <Form.Item name="prompt" label="Nội dung câu hỏi" rules={[{ required: true, whitespace: true, message: "Nhập nội dung câu hỏi." }]}>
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

export function QuestionBankPickerModal({
  open,
  onClose,
  onConfirm,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (items: Array<{ questionId: string; points: number }>) => void;
  loading?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<string>("ALL");
  const [questionType, setQuestionType] = useState<string>("ALL");
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>({});

  const query = useQuery({
    queryKey: [...questionBankKeys, "picker", search, difficulty, questionType],
    queryFn: () =>
      questionBankApi.list({
        search: search.trim() || undefined,
        difficulty: difficulty === "ALL" ? undefined : difficulty,
        questionType: questionType === "ALL" ? undefined : questionType,
        archived: "false",
        pageSize: 100,
      }),
    enabled: open,
  });

  const selectedIds = Object.keys(selectedMap);
  const items = query.data?.items ?? [];

  const toggleItem = (q: BankQuestionItem, checked: boolean) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (checked) next[q.id] = q.suggestedPoints;
      else delete next[q.id];
      return next;
    });
  };

  return (
    <Modal
      open={open}
      onCancel={() => {
        setSelectedMap({});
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
        onConfirm(selectedIds.map((id) => ({ questionId: id, points: selectedMap[id] })));
        setSelectedMap({});
      }}
      width={860}
      zIndex={1150}
      destroyOnHidden
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Input
            prefix={<SearchOutlined />}
            placeholder="Tìm theo nội dung câu hỏi..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-[200px]"
            allowClear
          />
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
          <Empty description="Chưa có câu hỏi phù hợp trong ngân hàng của bạn." />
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
                  <Checkbox checked={checked} onChange={(e) => toggleItem(q, e.target.checked)} className="mt-0.5" />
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
                  {checked && (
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
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<string>("ALL");
  const [questionType, setQuestionType] = useState<string>("ALL");
  const [archived, setArchived] = useState<string>("false");
  const [editing, setEditing] = useState<BankQuestionItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const query = useQuery({
    queryKey: [...questionBankKeys, search, difficulty, questionType, archived],
    queryFn: () =>
      questionBankApi.list({
        search: search.trim() || undefined,
        difficulty: difficulty === "ALL" ? undefined : difficulty,
        questionType: questionType === "ALL" ? undefined : questionType,
        archived,
        pageSize: 50,
      }),
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: questionBankKeys });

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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title level={3} className="!m-0 text-slate-900">Ngân hàng câu hỏi</Title>
          <Text className="text-sm text-slate-500">
            Kho câu hỏi riêng của bạn để tái sử dụng nhanh khi tạo đề kiểm tra giữa các lớp.
          </Text>
        </div>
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
      </div>

      <Card className="rounded-2xl border-teal-100 shadow-2xs">
        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            prefix={<SearchOutlined />}
            placeholder="Tìm kiếm nội dung câu hỏi..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-[220px]"
            allowClear
          />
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
          <Select
            value={questionType}
            onChange={setQuestionType}
            style={{ width: 200 }}
            options={[
              { value: "ALL", label: "Mọi loại câu hỏi" },
              { value: "SINGLE_CHOICE", label: QUESTION_TYPE_LABELS.SINGLE_CHOICE },
              { value: "TRUE_FALSE", label: QUESTION_TYPE_LABELS.TRUE_FALSE },
              { value: "SHORT_ANSWER", label: QUESTION_TYPE_LABELS.SHORT_ANSWER },
            ]}
          />
          <Select
            value={archived}
            onChange={setArchived}
            style={{ width: 160 }}
            options={[
              { value: "false", label: "Đang sử dụng" },
              { value: "true", label: "Đã lưu trữ" },
              { value: "all", label: "Tất cả" },
            ]}
          />
        </div>

        {query.isError && (
          <Alert type="error" showIcon className="mb-3" title={getFriendlyErrorMessage(query.error, "Không tải được ngân hàng câu hỏi.")} />
        )}

        <Table
          rowKey="id"
          loading={query.isPending}
          dataSource={items}
          pagination={{ pageSize: 10, showTotal: (t) => `Tổng ${t} câu hỏi` }}
          locale={{ emptyText: <Empty description="Chưa có câu hỏi nào trong ngân hàng." /> }}
          scroll={{ x: 760 }}
          columns={[
            {
              title: "Nội dung câu hỏi",
              dataIndex: "prompt",
              key: "prompt",
              render: (text: string, record) => (
                <div className="space-y-1 max-w-[420px]">
                  <div className="font-medium text-slate-900 whitespace-pre-wrap">{text}</div>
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
              width: 170,
              render: (t: QuestionType) => <Tag>{QUESTION_TYPE_LABELS[t]}</Tag>,
            },
            {
              title: "Độ khó",
              dataIndex: "difficulty",
              key: "difficulty",
              width: 120,
              render: (d: QuestionDifficulty) => <Tag color={DIFFICULTY_COLORS[d]}>{DIFFICULTY_LABELS[d]}</Tag>,
            },
            {
              title: "Điểm gợi ý",
              dataIndex: "suggestedPoints",
              key: "suggestedPoints",
              width: 100,
              render: (p: number) => <span className="font-semibold text-teal-800">{p} đ</span>,
            },
            {
              title: "Thao tác",
              key: "actions",
              width: 170,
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
          onClose={() => setModalOpen(false)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
