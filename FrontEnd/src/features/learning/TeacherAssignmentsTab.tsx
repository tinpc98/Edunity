import { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Pagination,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  Upload,
  message,
} from "antd";
import {
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  FundProjectionScreenOutlined,
  LeftOutlined,
  PlusOutlined,
  RightOutlined,
  RollbackOutlined,
  SearchOutlined,
  SendOutlined,
  StopOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useNow } from "../../hooks/useNow";
import { gradebookKeys } from "./gradebookApi";
import {
  ASSIGNMENT_STATUS_META,
  DISPLAY_STATE_COLOR,
  GRADE_HISTORY_ACTION_LABEL,
  assignmentApi,
  assignmentKeys,
  uploadPrivateAttachment,
  type AssignmentItem,
  type AssignmentStatus,
  type SubmissionRosterRow,
  type UploadedAttachmentInput,
} from "./assignmentApi";
import { learningKeys } from "./learningApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { AttachmentList } from "../../components/common/DocumentPreviewModal";

const { Text } = Typography;

interface SessionOption {
  id: string;
  title: string;
  sessionNumber?: number;
  status?: string;
}

interface TeacherAssignmentsTabProps {
  classId: string;
  classStatus: string;
  sessions: SessionOption[];
  canManage?: boolean;
  initialAssignmentId?: string | null;
  sessionId?: string;
  onPresentAssignment?: (item: AssignmentItem) => void;
}

export default function TeacherAssignmentsTab({
  classId,
  classStatus,
  sessions,
  canManage = true,
  initialAssignmentId,
  sessionId,
  onPresentAssignment,
}: TeacherAssignmentsTabProps) {
  const queryClient = useQueryClient();
  const now = useNow(60_000);
  const isSessionMode = Boolean(sessionId);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [scopeFilter, setScopeFilter] = useState<string>("ALL");
  const [searchText, setSearchText] = useState<string>("");
  const [page, setPage] = useState(1);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AssignmentItem | null>(null);
  const [gradingAssignmentId, setGradingAssignmentId] = useState<string | null>(initialAssignmentId ?? null);

  const listQuery = useQuery({
    queryKey: [...assignmentKeys, "teacher", classId, isSessionMode ? statusFilter : "OVERVIEW", sessionId, isSessionMode ? page : 1],
    queryFn: () =>
      assignmentApi.listClassAssignments(classId, {
        status: isSessionMode && statusFilter !== "ALL" ? statusFilter : undefined,
        sessionId,
        page: isSessionMode ? page : 1,
        pageSize: isSessionMode ? 50 : 100,
      }),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: assignmentKeys });
    void queryClient.invalidateQueries({ queryKey: learningKeys });
    void queryClient.invalidateQueries({ queryKey: gradebookKeys });
  };

  const transitionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "PUBLISH" | "CLOSE" | "ARCHIVE" }) =>
      assignmentApi.transitionStatus(id, action),
    onSuccess: (_, { action }) => {
      invalidate();
      message.success(
        action === "PUBLISH"
          ? "Đã công bố bài tập tới học sinh."
          : action === "CLOSE"
            ? "Đã đóng nhận bài."
            : "Đã lưu trữ bài tập."
      );
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể cập nhật trạng thái bài tập.")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => assignmentApi.deleteAssignment(id),
    onSuccess: () => {
      invalidate();
      message.success("Đã xóa bài tập nháp.");
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể xóa bài tập.")),
  });

  const editableClass = ["DRAFT", "NEED_CHANGES", "PENDING_APPROVAL", "OPEN", "IN_PROGRESS"].includes(classStatus);
  const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data?.items]);

  const sessionMap = useMemo(() => {
    const map = new Map<string, SessionOption>();
    sessions.forEach((s, idx) => {
      map.set(s.id, { ...s, sessionNumber: s.sessionNumber ?? idx + 1 });
    });
    return map;
  }, [sessions]);

  const overviewMetrics = useMemo(() => {
    let pendingGradeTotal = 0;
    let openCount = 0;
    let endedCount = 0;
    for (const item of items) {
      pendingGradeTotal += item.stats?.pendingGradeCount ?? 0;
      const expired = Boolean(item.dueAt && new Date(item.dueAt).getTime() < now);
      if (item.status === "PUBLISHED" && !expired) {
        openCount += 1;
      } else if (item.status === "CLOSED" || item.status === "ARCHIVED" || (item.status === "PUBLISHED" && expired)) {
        endedCount += 1;
      }
    }
    return {
      total: items.length,
      pendingGradeTotal,
      openCount,
      endedCount,
    };
  }, [items, now]);

  const filteredOverviewItems = useMemo(() => {
    if (isSessionMode) return items;
    const q = searchText.trim().toLowerCase();
    return items
      .filter((item) => {
        if (q && !item.title.toLowerCase().includes(q)) return false;
        if (scopeFilter === "COURSE_WIDE" && item.sessionId) return false;
        if (scopeFilter !== "ALL" && scopeFilter !== "COURSE_WIDE" && item.sessionId !== scopeFilter) return false;
        const expired = Boolean(item.dueAt && new Date(item.dueAt).getTime() < now);
        if (statusFilter === "PENDING_GRADE" && (item.stats?.pendingGradeCount ?? 0) <= 0) return false;
        if (statusFilter === "OPEN" && !(item.status === "PUBLISHED" && !expired)) return false;
        if (statusFilter === "EXPIRED" && !(item.status === "PUBLISHED" && expired)) return false;
        if (["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"].includes(statusFilter) && item.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const pendingA = a.stats?.pendingGradeCount ?? 0;
        const pendingB = b.stats?.pendingGradeCount ?? 0;
        if ((pendingA > 0) !== (pendingB > 0)) return pendingB > 0 ? 1 : -1;
        if (pendingB !== pendingA) return pendingB - pendingA;
        return new Date(b.dueAt).getTime() - new Date(a.dueAt).getTime();
      });
  }, [isSessionMode, items, now, scopeFilter, searchText, statusFilter]);

  const renderSessionScopeTag = (item: AssignmentItem) => {
    if (!item.sessionId) {
      return <Tag color="purple" className="!m-0">Toàn khóa</Tag>;
    }
    const matched = sessionMap.get(item.sessionId);
    const num = item.sessionNumber ?? matched?.sessionNumber;
    return (
      <Tag color="teal" className="!m-0">
        {num ? `Buổi ${num}` : item.sessionTitle || matched?.title || "Theo buổi"}
      </Tag>
    );
  };

  return (
    <div className={isSessionMode ? "mt-3 space-y-4" : "mt-5 space-y-4"}>
      {!isSessionMode && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card size="small" className="rounded-2xl border-teal-100 bg-white shadow-2xs">
            <div className="text-xs text-slate-500 font-medium">Tổng số bài tập</div>
            <div className="mt-1 text-xl font-bold text-slate-900">{overviewMetrics.total}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-amber-200 bg-amber-50/40 shadow-2xs">
            <div className="text-xs text-amber-800 font-medium">Bài nộp chờ chấm</div>
            <div className="mt-1 text-xl font-bold text-amber-700">{overviewMetrics.pendingGradeTotal}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-emerald-100 bg-emerald-50/30 shadow-2xs">
            <div className="text-xs text-emerald-800 font-medium">Bài tập đang mở</div>
            <div className="mt-1 text-xl font-bold text-emerald-700">{overviewMetrics.openCount}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-slate-200 bg-slate-50/50 shadow-2xs">
            <div className="text-xs text-slate-600 font-medium">Bài tập đã kết thúc</div>
            <div className="mt-1 text-xl font-bold text-slate-800">{overviewMetrics.endedCount}</div>
          </Card>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Text className="text-base font-semibold text-slate-800">
            {isSessionMode ? "Bài tập của buổi học" : "Tổng hợp bài tập toàn lớp"}
          </Text>
          {isSessionMode && listQuery.isSuccess && <Tag>{listQuery.data.total} bài tập</Tag>}
          {!isSessionMode && (
            <Input
              allowClear
              prefix={<SearchOutlined className="text-slate-400" />}
              placeholder="Tìm tên bài tập..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 210 }}
            />
          )}
          {!isSessionMode && (
            <Select
              aria-label="Lọc theo buổi học hoặc toàn khóa"
              value={scopeFilter}
              onChange={(val) => setScopeFilter(val)}
              style={{ width: 200 }}
              options={[
                { value: "ALL", label: "Tất cả buổi học" },
                { value: "COURSE_WIDE", label: "Bài tập toàn khóa" },
                ...sessions.map((s, idx) => ({
                  value: s.id,
                  label: `Buổi ${s.sessionNumber ?? idx + 1}${s.title ? ` — ${s.title}` : ""}`,
                })),
              ]}
            />
          )}
          <Select
            aria-label="Lọc trạng thái bài tập"
            value={statusFilter}
            onChange={(status) => { setStatusFilter(status); setPage(1); }}
            style={{ width: 185 }}
            options={
              isSessionMode
                ? [
                    { value: "ALL", label: "Tất cả trạng thái" },
                    { value: "DRAFT", label: "Bản nháp" },
                    { value: "PUBLISHED", label: "Đã công bố" },
                    { value: "CLOSED", label: "Đã đóng nhận bài" },
                    { value: "ARCHIVED", label: "Lưu trữ" },
                  ]
                : [
                    { value: "ALL", label: "Tất cả trạng thái" },
                    { value: "PENDING_GRADE", label: "Có bài chờ chấm" },
                    { value: "OPEN", label: "Đang mở" },
                    { value: "EXPIRED", label: "Đã hết hạn" },
                    { value: "DRAFT", label: "Bản nháp" },
                    { value: "CLOSED", label: "Đã đóng nhận bài" },
                    { value: "ARCHIVED", label: "Lưu trữ" },
                  ]
            }
          />
        </div>
        {isSessionMode && canManage && editableClass && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bg-teal-600 hover:bg-teal-700 border-none rounded-xl font-semibold"
            onClick={() => {
              setEditingItem(null);
              setEditorOpen(true);
            }}
          >
            Giao bài tập
          </Button>
        )}
      </div>

      {listQuery.isPending ? (
        <div className="py-10 text-center">
          <Spin />
        </div>
      ) : listQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title={getFriendlyErrorMessage(listQuery.error, "Không tải được danh sách bài tập.")}
        />
      ) : !isSessionMode ? (
        filteredOverviewItems.length === 0 ? (
          <Card className="rounded-2xl border border-slate-100">
            <Empty description="Không có bài tập nào phù hợp bộ lọc." />
          </Card>
        ) : (
          <Card className="rounded-2xl border-slate-200 bg-white overflow-hidden shadow-2xs" styles={{ body: { padding: 0 } }}>
            <Table
              rowKey="id"
              dataSource={filteredOverviewItems}
              pagination={{ pageSize: 15, hideOnSinglePage: true }}
              scroll={{ x: 920 }}
              columns={[
                {
                  title: "Tên bài tập",
                  dataIndex: "title",
                  key: "title",
                  render: (_: unknown, item: AssignmentItem) => (
                    <button
                      type="button"
                      onClick={() => setGradingAssignmentId(item.id)}
                      className="text-left font-semibold text-slate-900 hover:text-teal-700 cursor-pointer bg-transparent border-0 p-0"
                    >
                      {item.title}
                    </button>
                  ),
                },
                {
                  title: "Buổi học",
                  key: "session",
                  width: 120,
                  render: (_: unknown, item: AssignmentItem) => renderSessionScopeTag(item),
                },
                {
                  title: "Hạn nộp",
                  dataIndex: "dueAt",
                  key: "dueAt",
                  width: 145,
                  render: (dueAt: string) => (
                    <span className="text-xs text-slate-700">{dayjs(dueAt).format("DD/MM/YYYY HH:mm")}</span>
                  ),
                },
                {
                  title: "Đã nộp",
                  key: "submitted",
                  width: 90,
                  align: "center",
                  render: (_: unknown, item: AssignmentItem) =>
                    item.stats ? `${item.stats.submittedCount}/${item.stats.totalStudents}` : "—",
                },
                {
                  title: "Chờ chấm",
                  key: "pendingGrade",
                  width: 95,
                  align: "center",
                  render: (_: unknown, item: AssignmentItem) => {
                    const count = item.stats?.pendingGradeCount ?? 0;
                    return count > 0 ? <Tag color="gold">{count}</Tag> : <span className="text-slate-400">0</span>;
                  },
                },
                {
                  title: "Đã trả",
                  key: "published",
                  width: 85,
                  align: "center",
                  render: (_: unknown, item: AssignmentItem) => item.stats?.publishedCount ?? 0,
                },
                {
                  title: "Trạng thái",
                  key: "status",
                  width: 140,
                  render: (_: unknown, item: AssignmentItem) => {
                    const statusMeta = ASSIGNMENT_STATUS_META[item.status as AssignmentStatus] || {
                      label: item.status,
                      color: "default",
                    };
                    const expired = item.status === "PUBLISHED" && Boolean(item.dueAt && new Date(item.dueAt).getTime() < now);
                    return (
                      <Space size={4} wrap>
                        <Tag color={statusMeta.color} className="!m-0">{statusMeta.label}</Tag>
                        {expired && <Tag color="orange" className="!m-0">Hết hạn</Tag>}
                      </Space>
                    );
                  },
                },
                {
                  title: "Thao tác",
                  key: "actions",
                  width: 240,
                  render: (_: unknown, item: AssignmentItem) => (
                    <Space size={4} wrap>
                      <Button
                        type="primary"
                        ghost
                        size="small"
                        onClick={() => setGradingAssignmentId(item.id)}
                        className="rounded-lg"
                      >
                        Chấm bài
                      </Button>
                      {canManage && item.status !== "ARCHIVED" && (
                        item.sessionId ? (
                          <Tooltip title="Quản lý nội dung tại chi tiết buổi học">
                            <Link
                              to={`/teacher/classes/${classId}/sessions/${item.sessionId}?tab=assignments`}
                              className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700 hover:border-teal-500 hover:text-teal-700"
                            >
                              Mở buổi
                            </Link>
                          </Tooltip>
                        ) : (
                          <Button
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() => {
                              setEditingItem(item);
                              setEditorOpen(true);
                            }}
                            className="rounded-lg"
                          >
                            Sửa
                          </Button>
                        )
                      )}
                      {canManage && (item.status === "DRAFT" || item.status === "CLOSED") && (
                        <Button
                          size="small"
                          type="primary"
                          icon={<SendOutlined />}
                          loading={transitionMutation.isPending}
                          className="bg-emerald-600 border-none rounded-lg"
                          onClick={() => transitionMutation.mutate({ id: item.id, action: "PUBLISH" })}
                        >
                          Công bố
                        </Button>
                      )}
                      {canManage && item.status === "PUBLISHED" && (
                        <Button
                          size="small"
                          icon={<StopOutlined />}
                          loading={transitionMutation.isPending}
                          onClick={() => transitionMutation.mutate({ id: item.id, action: "CLOSE" })}
                        >
                          Đóng
                        </Button>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          </Card>
        )
      ) : items.length === 0 ? (
        <Card className="rounded-2xl border border-slate-100">
          <Empty description="Chưa có bài tập phù hợp trong buổi học này." />
        </Card>
      ) : (
        <div className="grid gap-3">
          {items.map((item) => {
            const statusMeta = ASSIGNMENT_STATUS_META[item.status as AssignmentStatus] || {
              label: item.status,
              color: "default",
            };
            const stats = item.stats;
            return (
              <Card key={item.id} className="rounded-2xl border border-slate-200/80 shadow-2xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileTextOutlined className="text-teal-600" />
                      <span className="font-semibold text-slate-900 text-base">{item.title}</span>
                      <Tag color={statusMeta.color}>{statusMeta.label}</Tag>
                      {item.lockedForEdit && <Tag color="cyan">Đã có bài nộp</Tag>}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>Hạn nộp: <strong>{dayjs(item.dueAt).format("DD/MM/YYYY HH:mm")}</strong></span>
                      <span>Điểm tối đa: <strong>{item.maxScore}</strong></span>
                      {item.sessionTitle && <span>Buổi học: <strong>{item.sessionTitle}</strong></span>}
                      {item.curriculumUnitTitle && <span>Chuyên đề: <strong>{item.curriculumUnitTitle}</strong></span>}
                      <span>{item.allowLateSubmission ? "Cho phép nộp muộn" : "Không nhận nộp muộn"}</span>
                    </div>
                    {item.targetSkills.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {item.targetSkills.map((sk) => (
                          <Tag key={sk.skillId} className="text-xs">
                            {sk.name}
                          </Tag>
                        ))}
                      </div>
                    )}
                    {stats && (
                      <div className="flex flex-wrap gap-2 pt-2 text-xs">
                        <Tag color="blue">Đã nộp: {stats.submittedCount}/{stats.totalStudents}</Tag>
                        <Tag color="default">Chưa nộp: {stats.missingCount}</Tag>
                        <Tag color="gold">Chờ chấm: {stats.pendingGradeCount}</Tag>
                        {stats.gradedDraftCount > 0 && <Tag color="cyan">Đã chấm nháp: {stats.gradedDraftCount}</Tag>}
                        <Tag color="green">Đã trả bài: {stats.publishedCount}</Tag>
                        {stats.lateCount > 0 && <Tag color="orange">Nộp muộn: {stats.lateCount}</Tag>}
                      </div>
                    )}
                  </div>
                  <Space wrap>
                    {onPresentAssignment && (
                      <Button
                        type="primary"
                        size="small"
                        icon={<FundProjectionScreenOutlined />}
                        onClick={() => onPresentAssignment(item)}
                        className="rounded-lg border-none bg-teal-600 font-semibold hover:bg-teal-700"
                      >
                        Trình chiếu / Chữa bài
                      </Button>
                    )}
                    <Button
                      type="primary"
                      ghost
                      size="small"
                      onClick={() => setGradingAssignmentId(item.id)}
                      className="rounded-lg"
                    >
                      Xem & Chấm bài
                    </Button>
                    {canManage && item.status !== "ARCHIVED" && (
                      <Button
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => {
                          setEditingItem(item);
                          setEditorOpen(true);
                        }}
                        className="rounded-lg"
                      >
                        Sửa
                      </Button>
                    )}
                    {canManage && (item.status === "DRAFT" || item.status === "CLOSED") && (
                      <Button
                        size="small"
                        type="primary"
                        icon={<SendOutlined />}
                        loading={transitionMutation.isPending}
                        className="bg-emerald-600 border-none rounded-lg"
                        onClick={() => transitionMutation.mutate({ id: item.id, action: "PUBLISH" })}
                      >
                        Công bố
                      </Button>
                    )}
                    {canManage && item.status === "PUBLISHED" && (
                      <Button
                        size="small"
                        icon={<StopOutlined />}
                        loading={transitionMutation.isPending}
                        onClick={() => transitionMutation.mutate({ id: item.id, action: "CLOSE" })}
                      >
                        Đóng nhận bài
                      </Button>
                    )}
                    {canManage && item.status !== "ARCHIVED" && (
                      <Popconfirm
                        title="Lưu trữ bài tập này?"
                        onConfirm={() => transitionMutation.mutate({ id: item.id, action: "ARCHIVE" })}
                        okText="Lưu trữ"
                        cancelText="Hủy"
                      >
                        <Button size="small">Lưu trữ</Button>
                      </Popconfirm>
                    )}
                    {canManage && !item.lockedForEdit && item.status === "DRAFT" && (
                      <Popconfirm
                        title="Xóa bài tập nháp này?"
                        onConfirm={() => deleteMutation.mutate(item.id)}
                        okText="Xóa"
                        cancelText="Hủy"
                      >
                        <Button size="small" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    )}
                  </Space>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {(listQuery.data?.total ?? 0) > 50 && <Pagination current={page} pageSize={50} showSizeChanger={false} total={listQuery.data?.total} onChange={setPage} />}
      {editorOpen && (
        <AssignmentEditorModal
          classId={classId}
          classStatus={classStatus}
          sessions={sessions}
          defaultSessionId={sessionId}
          initial={editingItem}
          onClose={() => {
            setEditorOpen(false);
            setEditingItem(null);
          }}
          onSaved={() => {
            setEditorOpen(false);
            setEditingItem(null);
            invalidate();
          }}
        />
      )}

      {gradingAssignmentId && (
        <AssignmentGradingModal
          assignmentId={gradingAssignmentId}
          canGrade={canManage}
          onClose={() => setGradingAssignmentId(null)}
        />
      )}
    </div>
  );
}

export function AssignmentEditorModal({
  classId,
  classStatus,
  sessions,
  defaultSessionId,
  initial,
  onClose,
  onSaved,
}: {
  classId: string;
  classStatus?: string;
  sessions: SessionOption[];
  defaultSessionId?: string;
  initial: AssignmentItem | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form] = Form.useForm();
  const [attachments, setAttachments] = useState<UploadedAttachmentInput[]>([]);
  const [uploading, setUploading] = useState(false);

  const saveMutation = useMutation({
    mutationFn: async ({ publishNow }: { publishNow: boolean }) => {
      const values = await form.validateFields();
      const payload: Record<string, unknown> = {
        dueAt: values.dueAt?.toISOString(),
        sessionId: defaultSessionId || initial?.sessionId || null,
      };
      if (!initial) {
        payload.allowLateSubmission = false;
        payload.allowResubmission = true;
        payload.maxAttempts = null;
      }
      if (!initial?.lockedForEdit) {
        payload.title = values.title;
        payload.description = values.description;
        payload.maxScore = values.maxScore ?? 10;
        if (attachments.length > 0) payload.attachments = attachments;
      }
      if (initial) {
        return assignmentApi.updateAssignment(initial.id, payload);
      }
      return assignmentApi.createAssignment(classId, { ...payload, publishNow });
    },
    onSuccess: (_, { publishNow }) => {
      message.success(
        initial
          ? "Đã cập nhật bài tập."
          : publishNow
            ? "Đã tạo và công bố bài tập."
            : "Đã lưu bài tập nháp."
      );
      onSaved();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu bài tập.")),
  });

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadPrivateAttachment(file, "ASSIGNMENT_ATTACHMENT");
      setAttachments((prev) => [...prev, uploaded]);
      message.success(`Đã tải lên ${file.name}`);
    } catch (err) {
      message.error(getFriendlyErrorMessage(err, "Tệp không hợp lệ hoặc vượt dung lượng cho phép."));
    } finally {
      setUploading(false);
    }
    return false;
  };

  const canPublishNow = !initial && (!classStatus || ["OPEN", "IN_PROGRESS"].includes(classStatus));

  return (
    <Modal
      open
      width={720}
      title={initial ? "Chỉnh sửa bài tập" : "Giao bài tập mới"}
      onCancel={onClose}
      footer={
        <Space>
          <Button onClick={onClose}>Hủy</Button>
          <Button
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate({ publishNow: false })}
          >
            {initial ? "Lưu thay đổi" : "Lưu nháp"}
          </Button>
          {canPublishNow && (
            <Button
              type="primary"
              className="bg-teal-600 border-none"
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate({ publishNow: true })}
            >
              Tạo & Công bố ngay
            </Button>
          )}
        </Space>
      }
    >
      {initial?.lockedForEdit && (
        <Alert
          type="info"
          showIcon
          className="mb-4"
          title="Bài tập đã có học sinh nộp bài"
          description="Để bảo toàn kết quả lịch sử, chỉ có thể điều chỉnh hạn nộp bài."
        />
      )}
      <Form
        name="assignment-editor"
        form={form}
        layout="vertical"
        initialValues={{
          title: initial?.title || "",
          description: initial?.description || "",
          maxScore: initial?.maxScore ?? 10,
          dueAt: initial?.dueAt ? dayjs(initial.dueAt) : dayjs().add(3, "day").hour(23).minute(59),
        }}
      >
        <Form.Item name="title" label="Tiêu đề bài tập" rules={[{ required: true, message: "Nhập tiêu đề bài tập." }]}>
          <Input disabled={initial?.lockedForEdit} maxLength={200} placeholder="Ví dụ: Bài tập thực hành chương 1" />
        </Form.Item>
        <Form.Item
          name="description"
          label="Nội dung và yêu cầu"
          rules={[{ required: true, message: "Nhập yêu cầu bài tập." }]}
        >
          <Input.TextArea disabled={initial?.lockedForEdit} rows={4} maxLength={10000} />
        </Form.Item>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
          <div className="flex flex-col">
            <Text className="text-xs text-slate-600 font-medium mb-2">Phạm vi bài tập</Text>
            <div>
              {defaultSessionId || initial?.sessionId ? (() => {
                const targetId = defaultSessionId || initial?.sessionId;
                const matched = sessions.find((s) => s.id === targetId);
                return (
                  <Tag color="teal" className="!m-0">
                    {matched?.sessionNumber
                      ? `Buổi ${matched.sessionNumber}${matched.title ? ` — ${matched.title}` : ""}`
                      : initial?.sessionTitle || "Buổi học hiện tại"}
                  </Tag>
                );
              })() : (
                <Tag color="purple" className="!m-0">Toàn khóa</Tag>
              )}
            </div>
          </div>
          <Form.Item name="maxScore" label="Điểm tối đa" rules={[{ required: true }]}>
            <InputNumber min={1} max={1000} className="w-full" disabled={initial?.lockedForEdit} />
          </Form.Item>
          <Form.Item name="dueAt" label="Hạn nộp" rules={[{ required: true, message: "Chọn hạn nộp." }]}>
            <DatePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
          </Form.Item>
        </div>

        {!initial?.lockedForEdit && (
          <div className="space-y-2">
            <Text strong className="text-xs text-slate-700">Tệp đính kèm đề bài (PDF, Word, PowerPoint, Ảnh — tối đa 5 tệp)</Text>
            <Upload beforeUpload={handleUpload} showUploadList={false} disabled={uploading || attachments.length >= 5}>
              <Button icon={<UploadOutlined />} loading={uploading}>
                Tải tệp đính kèm
              </Button>
            </Upload>
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <Tag
                    key={att.storageKey}
                    closable
                    onClose={() => setAttachments((prev) => prev.filter((item) => item.storageKey !== att.storageKey))}
                  >
                    {att.fileName}
                  </Tag>
                ))}
              </div>
            )}
          </div>
        )}
      </Form>
    </Modal>
  );
}

function AssignmentGradingModal({
  assignmentId,
  canGrade,
  onClose,
}: {
  assignmentId: string;
  canGrade: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("ALL");
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [score, setScore] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  const [reason, setReason] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [resubmitDueAt, setResubmitDueAt] = useState<dayjs.Dayjs | null>(null);

  const rosterQuery = useQuery({
    queryKey: [...assignmentKeys, "roster", assignmentId, filter],
    queryFn: () => assignmentApi.getSubmissionsRoster(assignmentId, filter),
  });

  const historyQuery = useQuery({
    queryKey: [...assignmentKeys, "grade-history", assignmentId],
    queryFn: () => assignmentApi.getGradeHistory(assignmentId),
  });

  const roster = rosterQuery.data?.roster ?? [];
  const assignment = rosterQuery.data?.assignment;
  const stats = rosterQuery.data?.stats;

  const selectedIndex = roster.findIndex((r) => r.student.id === selectedStudentId);
  const activeRow: SubmissionRosterRow | null = selectedIndex >= 0 ? roster[selectedIndex] : null;

  const selectStudent = (row: SubmissionRosterRow) => {
    setSelectedStudentId(row.student.id);
    setScore(row.submission?.score ?? null);
    setFeedback(row.submission?.teacherFeedback ?? "");
    setReason("");
    setReturnReason(row.submission?.returnReason ?? "");
    setResubmitDueAt(row.submission?.resubmitDueAt ? dayjs(row.submission.resubmitDueAt) : null);
  };

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: assignmentKeys });
    void queryClient.invalidateQueries({ queryKey: gradebookKeys });
    void queryClient.invalidateQueries({ queryKey: ["learning-progress"] });
  };

  const gradeMutation = useMutation({
    mutationFn: ({ action }: { action: "SAVE_DRAFT" | "PUBLISH" | "RETURN_FOR_REVISION" }) => {
      if (!activeRow?.submission) throw new Error("Học sinh chưa có bài nộp.");
      return assignmentApi.gradeSubmission(activeRow.submission.id, {
        action,
        score: action === "RETURN_FOR_REVISION" ? undefined : score,
        teacherFeedback: feedback,
        reason: reason || undefined,
        returnReason: action === "RETURN_FOR_REVISION" ? returnReason : undefined,
        resubmitDueAt: action === "RETURN_FOR_REVISION" && resubmitDueAt ? resubmitDueAt.toISOString() : undefined,
        version: activeRow.submission.version,
      });
    },
    onSuccess: (res, { action }) => {
      refresh();
      setScore(res.submission.score);
      setFeedback(res.submission.teacherFeedback);
      setReason("");
      message.success(
        action === "SAVE_DRAFT"
          ? "Đã lưu điểm nháp (học sinh chưa thấy)."
          : action === "PUBLISH"
            ? "Đã trả bài và công bố điểm."
            : "Đã gửi yêu cầu làm lại cho học sinh."
      );
    },
    onError: (err: { code?: string }) => {
      if (err?.code === "GRADE_VERSION_CONFLICT") {
        void rosterQuery.refetch();
      }
      message.error(getFriendlyErrorMessage(err, "Không thể chấm điểm bài nộp."));
    },
  });

  const bulkPublishMutation = useMutation({
    mutationFn: () => assignmentApi.bulkPublishGrades(assignmentId),
    onSuccess: (res) => {
      refresh();
      message.success(`Đã công bố điểm hàng loạt cho ${res.publishedCount} bài chấm nháp.`);
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể công bố điểm hàng loạt.")),
  });

  return (
    <Modal open width={1040} title={assignment ? `Bài nộp & Chấm điểm: ${assignment.title}` : "Chấm bài tập"} footer={null} onCancel={onClose}>
      {rosterQuery.isPending ? (
        <div className="py-10 text-center">
          <Spin />
        </div>
      ) : rosterQuery.isError ? (
        <Alert type="error" showIcon title={getFriendlyErrorMessage(rosterQuery.error, "Không tải được danh sách bài nộp.")} />
      ) : (
        <Tabs
          items={[
            {
              key: "submissions",
              label: `Danh sách bài nộp (${stats?.submittedCount ?? 0}/${stats?.totalStudents ?? 0})`,
              children: (
                <div className="space-y-4">
                  {assignment && assignment.attachments.length > 0 && (
                    <div className="rounded-xl border border-teal-100 bg-teal-50/30 p-3 space-y-1.5">
                      <div className="text-xs font-semibold text-teal-900">Tệp đính kèm đề bài</div>
                      <AttachmentList files={assignment.attachments} compact onAccessError={refresh} />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Space wrap>
                      <Select
                        value={filter}
                        onChange={setFilter}
                        style={{ width: 200 }}
                        options={[
                          { value: "ALL", label: "Tất cả học sinh" },
                          { value: "SUBMITTED", label: "Đã nộp" },
                          { value: "NOT_SUBMITTED", label: "Chưa nộp" },
                          { value: "LATE", label: "Nộp muộn" },
                          { value: "PENDING_GRADE", label: "Chờ chấm / Chấm nháp" },
                          { value: "PUBLISHED", label: "Đã trả bài" },
                          { value: "RETURNED_FOR_REVISION", label: "Yêu cầu làm lại" },
                        ]}
                      />
                      {stats && (
                        <>
                          <Tag color="blue">Đã nộp: {stats.submittedCount}</Tag>
                          <Tag color="default">Chưa nộp: {stats.notSubmittedCount}</Tag>
                          <Tag color="gold">Chấm nháp: {stats.gradedDraftCount}</Tag>
                          <Tag color="green">Đã trả bài: {stats.publishedCount}</Tag>
                        </>
                      )}
                    </Space>
                    {canGrade && (stats?.gradedDraftCount ?? 0) > 0 && (
                      <Button
                        type="primary"
                        icon={<CheckCircleOutlined />}
                        className="bg-emerald-600 border-none"
                        loading={bulkPublishMutation.isPending}
                        onClick={() => bulkPublishMutation.mutate()}
                      >
                        Công bố tất cả điểm nháp ({stats?.gradedDraftCount})
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-6">
                      <Table
                        size="small"
                        rowKey={(r) => r.student.id}
                        dataSource={roster}
                        pagination={{ pageSize: 8 }}
                        onRow={(record) => ({
                          onClick: () => selectStudent(record),
                          className: record.student.id === selectedStudentId ? "bg-teal-50 cursor-pointer" : "cursor-pointer",
                        })}
                        columns={[
                          {
                            title: "Học sinh",
                            render: (_, row) => {
                              const count = row.submission?.submissionCount ?? row.submission?.versions.length ?? 0;
                              return (
                                <div>
                                  <div className="font-medium text-slate-900 text-xs">{row.student.fullName}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {count > 0 && row.submission?.latestSubmittedAt
                                      ? `Đã nộp ${count} lần · ${dayjs(row.submission.latestSubmittedAt).format("DD/MM HH:mm")}`
                                      : "Chưa nộp bài"}
                                  </div>
                                </div>
                              );
                            },
                          },
                          {
                            title: "Số lần",
                            width: 72,
                            align: "center",
                            render: (_, row) => {
                              const count = row.submission?.submissionCount ?? row.submission?.versions.length ?? 0;
                              return count > 0 ? <Tag className="!m-0" color="teal">{count} lần</Tag> : <span className="text-slate-400">0</span>;
                            },
                          },
                          {
                            title: "Trạng thái",
                            render: (_, row) => (
                              <Space orientation="vertical" size={2}>
                                <Tag color={DISPLAY_STATE_COLOR[row.displayState.code]}>{row.displayState.label}</Tag>
                                {row.displayState.isLate && (
                                  <span className="text-[11px] text-amber-700">Muộn {row.displayState.lateMinutes} phút</span>
                                )}
                              </Space>
                            ),
                          },
                          {
                            title: "Điểm",
                            render: (_, row) =>
                              row.submission && row.submission.score !== null ? (
                                <span className="font-semibold text-teal-700">
                                  {row.submission.score}/{row.submission.maxScoreSnapshot}
                                </span>
                              ) : (
                                "—"
                              ),
                          },
                        ]}
                      />
                    </div>

                    <div className="lg:col-span-6">
                      {!activeRow ? (
                        <Card className="rounded-xl border border-dashed border-slate-200 text-center py-8">
                          <Text type="secondary">Chọn một học sinh bên trái để xem bài nộp và chấm điểm.</Text>
                        </Card>
                      ) : (
                        <Card
                          size="small"
                          className="rounded-xl border border-slate-200"
                          title={
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate">{activeRow.student.fullName}</span>
                              <Space size={4}>
                                <Button
                                  size="small"
                                  icon={<LeftOutlined />}
                                  disabled={selectedIndex <= 0}
                                  onClick={() => selectStudent(roster[selectedIndex - 1])}
                                />
                                <Button
                                  size="small"
                                  icon={<RightOutlined />}
                                  disabled={selectedIndex < 0 || selectedIndex >= roster.length - 1}
                                  onClick={() => selectStudent(roster[selectedIndex + 1])}
                                />
                              </Space>
                            </div>
                          }
                        >
                          {!activeRow.submission || activeRow.submission.activeVersionNumber === 0 ? (
                            <Alert
                              type="info"
                              showIcon
                              title={activeRow.displayState.label}
                              description="Học sinh chưa nộp bài cho bài tập này. Hệ thống không tự động ghi 0 điểm."
                            />
                          ) : (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <Tag color={DISPLAY_STATE_COLOR[activeRow.displayState.code]}>
                                  {activeRow.displayState.label}
                                </Tag>
                                <span>
                                  Đã nộp <strong>{activeRow.submission.submissionCount ?? activeRow.submission.versions.length} lần</strong> (mới nhất #{activeRow.submission.activeVersionNumber})
                                </span>
                                {activeRow.displayState.isLate && (
                                  <Tag color="orange">Nộp muộn {activeRow.displayState.lateMinutes} phút (không tự trừ điểm)</Tag>
                                )}
                              </div>

                              {activeRow.submission.gradedVersionNumber &&
                                activeRow.submission.gradedVersionNumber !== activeRow.submission.activeVersionNumber && (
                                  <Alert
                                    type="warning"
                                    showIcon
                                    title={`Học sinh đã nộp phiên bản mới (#${activeRow.submission.activeVersionNumber}) sau lần chấm ở phiên bản #${activeRow.submission.gradedVersionNumber}.`}
                                    description="Điểm cũ chưa tự động gán cho phiên bản mới. Vui lòng kiểm tra phiên bản mới nhất trước khi chấm."
                                  />
                                )}

                              {activeRow.submission.versions.slice().reverse().map((v) => {
                                const isLatest = v.versionNumber === activeRow.submission?.activeVersionNumber;
                                const isGradedVersion =
                                  v.versionNumber === activeRow.submission?.gradedVersionNumber || Boolean(v.gradeSnapshot);
                                return (
                                  <div
                                    key={v.versionNumber}
                                    className={`rounded-lg p-3 text-xs space-y-1.5 border ${
                                      isLatest ? "bg-teal-50/40 border-teal-200" : "bg-slate-50 border-slate-100"
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-700">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span>Lần nộp #{v.versionNumber}</span>
                                        {isLatest && <Tag color="teal" className="!m-0">Mới nhất</Tag>}
                                        {isGradedVersion && <Tag color="green" className="!m-0">Đã chấm điểm</Tag>}
                                        <Tag color={v.isLate ? "orange" : "default"} className="!m-0">
                                          {v.isLate ? `Quá hạn ${v.lateMinutes} phút` : "Đúng hạn"}
                                        </Tag>
                                      </div>
                                      <span>{dayjs(v.submittedAt).format("DD/MM/YYYY HH:mm")}</span>
                                    </div>
                                    {v.textContent && <p className="m-0 whitespace-pre-wrap text-slate-800">{v.textContent}</p>}
                                    {v.studentNote && <div className="text-slate-500">Ghi chú HS: {v.studentNote}</div>}
                                    {v.attachments.length > 0 && (
                                      <div className="pt-1">
                                        <AttachmentList files={v.attachments} compact onAccessError={refresh} />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              {canGrade && (
                                <div className="space-y-2 pt-2 border-t border-slate-100">
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <div className="text-xs font-medium text-slate-700 mb-1">
                                        Điểm (0 – {activeRow.submission.maxScoreSnapshot})
                                      </div>
                                      <InputNumber
                                        min={0}
                                        max={activeRow.submission.maxScoreSnapshot}
                                        step={0.25}
                                        value={score}
                                        onChange={(val) => setScore(val)}
                                        className="w-full"
                                      />
                                    </div>
                                    <div className="flex items-end text-xs text-slate-500 pb-1">
                                      Quy đổi thang 10:{" "}
                                      <strong className="ml-1 text-teal-700">
                                        {score !== null && activeRow.submission.maxScoreSnapshot > 0
                                          ? Math.round((score / activeRow.submission.maxScoreSnapshot) * 1000) / 100
                                          : "—"}
                                      </strong>
                                    </div>
                                  </div>

                                  <div>
                                    <div className="text-xs font-medium text-slate-700 mb-1">Nhận xét của giáo viên</div>
                                    <Input.TextArea
                                      rows={3}
                                      value={feedback}
                                      onChange={(e) => setFeedback(e.target.value)}
                                      placeholder="Nhập nhận xét chi tiết cho học sinh..."
                                    />
                                  </div>

                                  {activeRow.submission.workStatus === "PUBLISHED" && (
                                    <div>
                                      <div className="text-xs font-medium text-amber-700 mb-1">
                                        Lý do điều chỉnh điểm đã công bố (bắt buộc)
                                      </div>
                                      <Input
                                        value={reason}
                                        onChange={(e) => setReason(e.target.value)}
                                        placeholder="Ví dụ: Chấm bổ sung ý 2 câu b"
                                      />
                                    </div>
                                  )}

                                  <Space wrap>
                                    {activeRow.submission.workStatus !== "PUBLISHED" && (
                                      <Button
                                        loading={gradeMutation.isPending}
                                        onClick={() => gradeMutation.mutate({ action: "SAVE_DRAFT" })}
                                      >
                                        Lưu điểm nháp
                                      </Button>
                                    )}
                                    <Button
                                      type="primary"
                                      className="bg-teal-600 border-none"
                                      loading={gradeMutation.isPending}
                                      onClick={() => gradeMutation.mutate({ action: "PUBLISH" })}
                                    >
                                      {activeRow.submission.workStatus === "PUBLISHED" ? "Cập nhật điểm đã công bố" : "Trả bài & Công bố điểm"}
                                    </Button>
                                  </Space>

                                  <div className="pt-2 border-t border-slate-100 space-y-2">
                                    <div className="text-xs font-medium text-slate-700">Yêu cầu làm lại</div>
                                    <Input
                                      value={returnReason}
                                      onChange={(e) => setReturnReason(e.target.value)}
                                      placeholder="Nhập lý do yêu cầu học sinh làm lại..."
                                    />
                                    <div className="flex flex-wrap items-center gap-2">
                                      <DatePicker
                                        showTime
                                        value={resubmitDueAt}
                                        onChange={setResubmitDueAt}
                                        format="DD/MM/YYYY HH:mm"
                                        placeholder="Hạn nộp lại (tùy chọn)"
                                      />
                                      <Button
                                        danger
                                        icon={<RollbackOutlined />}
                                        loading={gradeMutation.isPending}
                                        onClick={() => gradeMutation.mutate({ action: "RETURN_FOR_REVISION" })}
                                      >
                                        Yêu cầu làm lại
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </Card>
                      )}
                    </div>
                  </div>
                </div>
              ),
            },
            {
              key: "history",
              label: `Lịch sử sửa điểm (${historyQuery.data?.items.length ?? 0})`,
              children: (
                <Table
                  size="small"
                  rowKey="id"
                  loading={historyQuery.isPending}
                  dataSource={historyQuery.data?.items ?? []}
                  pagination={{ pageSize: 8 }}
                  columns={[
                    { title: "Thời điểm", dataIndex: "createdAt", render: (v: string) => dayjs(v).format("DD/MM/YYYY HH:mm") },
                    { title: "Học sinh", dataIndex: "studentName", render: (v: string | null) => v || "—" },
                    {
                      title: "Thao tác",
                      dataIndex: "action",
                      render: (v: string) => <Tag>{GRADE_HISTORY_ACTION_LABEL[v] || v}</Tag>,
                    },
                    {
                      title: "Điểm cũ → mới",
                      render: (_, row) => {
                        const prev = (row.previousValue as { score?: number | null })?.score;
                        const next = (row.newValue as { score?: number | null })?.score;
                        return `${prev ?? "—"} → ${next ?? "—"}`;
                      },
                    },
                    { title: "Người thực hiện", dataIndex: "actorName", render: (v: string | null) => v || "—" },
                    { title: "Lý do", dataIndex: "reason", render: (v: string) => v || "—" },
                  ]}
                />
              ),
            },
          ]}
        />
      )}
    </Modal>
  );
}
