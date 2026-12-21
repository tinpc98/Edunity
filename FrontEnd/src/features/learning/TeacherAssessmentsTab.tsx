import { useMemo, useState } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Pagination,
  Popconfirm,
  Radio,
  Select,
  Space,
  Steps,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { formatSessionHeading } from "../teacher/classes/detail/sessionListHelpers";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  FileDoneOutlined,
  FileExcelOutlined,
  HistoryOutlined,
  PlusOutlined,
  RedoOutlined,
  RobotOutlined,
  SendOutlined,
  StopOutlined,
  InboxOutlined,
  UnorderedListOutlined,
  WarningOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gradebookKeys } from "./gradebookApi";
import { useNow } from "../../hooks/useNow";
import dayjs from "dayjs";
import {
  ASSESSMENT_STATUS_COLORS,
  ASSESSMENT_STATUS_LABELS,
  ASSESSMENT_TYPE_LABELS,
  ATTEMPT_DISPLAY_COLORS,
  DIFFICULTY_COLORS,
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  assessmentApi,
  assessmentKeys,
  formatAnswerOptionText,
  questionBankApi,
  questionBankKeys,
  type AssessmentItem,
  type AssessmentQuestionStaff,
  type AssessmentStatus,
  type AssessmentType,
  type QuestionType,
  type StaffAttemptRosterItem,
} from "./assessmentApi";
import { QuestionBankPickerModal } from "./TeacherQuestionBankPage";
import { AiQuestionGeneratorModal, SpreadsheetImportModal } from "./QuestionBatchTools";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import type { ClassroomAssessmentItem } from "../../types/session";

const { Text, Paragraph } = Typography;

interface SessionLite {
  id: string;
  title?: string;
  sessionNumber?: number;
  status?: string;
}

interface TeacherAssessmentsTabProps {
  classId: string;
  classStatus?: string;
  sessions: SessionLite[];
  canManage?: boolean;
  initialAssessmentId?: string | null;
  sessionId?: string;
  classroomMode?: boolean;
  classroomAssessments?: ClassroomAssessmentItem[];
  activeClassroomAssessmentId?: string | null;
  announcingAssessmentId?: string;
  onAnnounceClassroomAssessment?: (assessmentId: string) => void;
}

export default function TeacherAssessmentsTab({
  classId,
  classStatus,
  sessions,
  canManage = true,
  initialAssessmentId,
  sessionId,
  classroomMode = false,
  classroomAssessments = [],
  activeClassroomAssessmentId = null,
  announcingAssessmentId,
  onAnnounceClassroomAssessment,
}: TeacherAssessmentsTabProps) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const now = useNow(60_000);
  const isSessionMode = Boolean(sessionId);

  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [scopeFilter, setScopeFilter] = useState<string>("ALL");
  const [searchText, setSearchText] = useState<string>("");
  const [page, setPage] = useState(1);
  const [editingAssessment, setEditingAssessment] = useState<AssessmentItem | null | "NEW">(null);
  const [questionsTargetId, setQuestionsTargetId] = useState<string | null>(null);
  const [gradingTargetId, setGradingTargetId] = useState<string | null>(initialAssessmentId ?? null);
  const [reopenTarget, setReopenTarget] = useState<AssessmentItem | null>(null);
  const [reopenOpenAt, setReopenOpenAt] = useState<dayjs.Dayjs | null>(null);
  const [reopenCloseAt, setReopenCloseAt] = useState<dayjs.Dayjs | null>(null);
  const [reopenNote, setReopenNote] = useState("");

  const listQuery = useQuery({
    queryKey: [...assessmentKeys, "teacher-class", classId, isSessionMode ? statusFilter : "OVERVIEW", sessionId, isSessionMode ? page : 1],
    queryFn: () =>
      assessmentApi.listClassAssessments(classId, {
        status: isSessionMode && statusFilter !== "ALL" ? statusFilter : undefined,
        sessionId,
        page: isSessionMode ? page : 1,
        pageSize: isSessionMode ? 50 : 100,
      }),
    retry: false,
  });

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: assessmentKeys });
    await queryClient.invalidateQueries({ queryKey: questionBankKeys });
    await queryClient.invalidateQueries({ queryKey: gradebookKeys });
  };

  const reopenMutation = useMutation({
    mutationFn: () => {
      if (!reopenTarget || !reopenOpenAt || !reopenCloseAt) {
        throw new Error("Vui lòng chọn thời điểm mở lại và thời điểm đóng mới.");
      }
      return assessmentApi.reopenAssessment(reopenTarget.id, {
        openAt: reopenOpenAt.toISOString(),
        closeAt: reopenCloseAt.toISOString(),
        note: reopenNote.trim() || undefined,
      });
    },
    onSuccess: async (res) => {
      message.success(
        res.warningAnswersPreviouslyVisible
          ? "Đã mở lại đề. Lưu ý: đáp án/kết quả có thể đã hiển thị ở đợt trước."
          : "Đã mở lại đề kiểm tra thành công. Toàn bộ kết quả cũ được bảo toàn."
      );
      setReopenTarget(null);
      setReopenNote("");
      await invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể mở lại đề kiểm tra.")),
  });

  const transitionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "PUBLISH" | "CLOSE" | "ARCHIVE" | "CLONE_NEW_VERSION" }) =>
      assessmentApi.transitionStatus(id, action),
    onSuccess: async (_, vars) => {
      const msgMap = {
        PUBLISH: "Đã công bố đề kiểm tra cho học viên.",
        CLOSE: "Đã đóng đề kiểm tra.",
        ARCHIVE: "Đã lưu trữ đề kiểm tra (kết quả điểm vẫn được bảo toàn).",
        CLONE_NEW_VERSION: "Đã nhân bản đề kiểm tra sang bản nháp mới.",
      };
      message.success(msgMap[vars.action]);
      await invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể cập nhật trạng thái đề kiểm tra.")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => assessmentApi.deleteAssessment(id),
    onSuccess: async () => {
      message.success("Đã xóa đề kiểm tra nháp.");
      await invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể xóa đề kiểm tra.")),
  });

  const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data?.items]);
  const summary = listQuery.data?.summary;
  const allowCreate = canManage && classStatus !== "CANCELLED";

  const sessionMap = useMemo(() => {
    const map = new Map<string, SessionLite>();
    sessions.forEach((s, idx) => {
      map.set(s.id, { ...s, sessionNumber: s.sessionNumber ?? idx + 1 });
    });
    return map;
  }, [sessions]);

  const classroomAssessmentMap = useMemo(
    () => new Map(classroomAssessments.map((assessment) => [assessment.id, assessment])),
    [classroomAssessments]
  );

  const overviewMetrics = useMemo(() => {
    let openCount = 0;
    let closedCount = 0;
    let pendingManualTotal = 0;
    for (const item of items) {
      pendingManualTotal += item.stats?.pendingManualCount ?? 0;
      const closeMs = item.closeAt ? new Date(item.closeAt).getTime() : Number.MAX_SAFE_INTEGER;
      if (item.status === "PUBLISHED" && now <= closeMs) {
        openCount += 1;
      } else if (item.status === "CLOSED" || (item.status === "PUBLISHED" && now > closeMs)) {
        closedCount += 1;
      }
    }
    return {
      total: items.length,
      openCount,
      closedCount,
      pendingManualTotal,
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
        const closeMs = item.closeAt ? new Date(item.closeAt).getTime() : Number.MAX_SAFE_INTEGER;
        const isClosedWindow = item.status === "CLOSED" || (item.status === "PUBLISHED" && now > closeMs);
        const isOpenWindow = item.status === "PUBLISHED" && now <= closeMs;
        if (statusFilter === "OPEN_WINDOW" && !isOpenWindow) return false;
        if (statusFilter === "CLOSED_WINDOW" && !isClosedWindow) return false;
        if (statusFilter === "PENDING_MANUAL" && (item.stats?.pendingManualCount ?? 0) <= 0) return false;
        if (statusFilter === "PUBLISHED_RESULTS" && (item.stats?.publishedCount ?? 0) <= 0) return false;
        if (["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"].includes(statusFilter) && item.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const openA = a.status === "PUBLISHED" && now >= new Date(a.openAt).getTime() && now <= new Date(a.closeAt).getTime();
        const openB = b.status === "PUBLISHED" && now >= new Date(b.openAt).getTime() && now <= new Date(b.closeAt).getTime();
        const pendingA = a.stats?.pendingManualCount ?? 0;
        const pendingB = b.stats?.pendingManualCount ?? 0;
        const priorityA = (openA ? 2 : 0) + (pendingA > 0 ? 1 : 0);
        const priorityB = (openB ? 2 : 0) + (pendingB > 0 ? 1 : 0);
        if (priorityB !== priorityA) return priorityB - priorityA;
        if (pendingB !== pendingA) return pendingB - pendingA;
        return new Date(b.openAt).getTime() - new Date(a.openAt).getTime();
      });
  }, [isSessionMode, items, now, scopeFilter, searchText, statusFilter]);

  const renderScopeTag = (item: AssessmentItem) => {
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
            <div className="text-xs text-slate-500 font-medium">Tổng số bài kiểm tra</div>
            <div className="mt-1 text-xl font-bold text-slate-900">{overviewMetrics.total}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-emerald-100 bg-emerald-50/30 shadow-2xs">
            <div className="text-xs text-emerald-800 font-medium">Đang mở đề</div>
            <div className="mt-1 text-xl font-bold text-emerald-700">{overviewMetrics.openCount}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-slate-200 bg-slate-50/50 shadow-2xs">
            <div className="text-xs text-slate-600 font-medium">Đã đóng đề</div>
            <div className="mt-1 text-xl font-bold text-slate-800">{overviewMetrics.closedCount}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-amber-200 bg-amber-50/40 shadow-2xs">
            <div className="text-xs text-amber-800 font-medium">Chờ chấm tự luận</div>
            <div className="mt-1 text-xl font-bold text-amber-700">{overviewMetrics.pendingManualTotal}</div>
          </Card>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Text className="font-semibold text-slate-800 text-base">
            {isSessionMode ? "Bài kiểm tra của buổi học" : "Tổng hợp bài kiểm tra toàn lớp"}
          </Text>
          {isSessionMode && summary && (
            <>
              <Tag color="teal">{summary.totalAssessments} đề kiểm tra</Tag>
              <Tag color="green">Đang mở / Đã công bố: {summary.publishedAssessments}</Tag>
              <Tag>Nháp: {summary.draftAssessments}</Tag>
            </>
          )}
        </div>
        <Space wrap>
          {!isSessionMode && (
            <Input
              allowClear
              prefix={<SearchOutlined className="text-slate-400" />}
              placeholder="Tìm tên bài kiểm tra..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 205 }}
            />
          )}
          {!isSessionMode && (
            <Select
              aria-label="Lọc theo buổi học hoặc toàn khóa"
              value={scopeFilter}
              onChange={(val) => setScopeFilter(val)}
              style={{ width: 195 }}
              options={[
                { value: "ALL", label: "Tất cả buổi học" },
                { value: "COURSE_WIDE", label: "Kiểm tra toàn khóa" },
                ...sessions.map((s, idx) => ({
                  value: s.id,
                  label: `Buổi ${s.sessionNumber ?? idx + 1}${s.title ? ` — ${s.title}` : ""}`,
                })),
              ]}
            />
          )}
          <Select
            aria-label="Lọc trạng thái đề kiểm tra"
            value={statusFilter}
            onChange={(status) => { setStatusFilter(status); setPage(1); }}
            style={{ width: 190 }}
            options={
              isSessionMode
                ? [
                    { value: "ALL", label: "Tất cả trạng thái" },
                    { value: "DRAFT", label: "Bản nháp" },
                    { value: "PUBLISHED", label: "Đã công bố" },
                    { value: "CLOSED", label: "Đã đóng đề" },
                    { value: "ARCHIVED", label: "Đã lưu trữ" },
                  ]
                : [
                    { value: "ALL", label: "Tất cả trạng thái" },
                    { value: "OPEN_WINDOW", label: "Đang mở" },
                    { value: "CLOSED_WINDOW", label: "Đã đóng" },
                    { value: "PENDING_MANUAL", label: "Chờ chấm tự luận" },
                    { value: "PUBLISHED_RESULTS", label: "Đã công bố kết quả" },
                    { value: "DRAFT", label: "Bản nháp" },
                    { value: "ARCHIVED", label: "Đã lưu trữ" },
                  ]
            }
          />
          {isSessionMode && allowCreate && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              className="bg-teal-600 hover:bg-teal-700 border-none rounded-xl font-semibold"
              onClick={() => setEditingAssessment("NEW")}
            >
              Tạo bài kiểm tra
            </Button>
          )}
        </Space>
      </div>

      {listQuery.isError && (
        <Alert
          type="error"
          showIcon
          title={getFriendlyErrorMessage(listQuery.error, "Không tải được danh sách bài kiểm tra.")}
        />
      )}

      {listQuery.isPending ? (
        <Card loading className="rounded-2xl" />
      ) : !isSessionMode ? (
        filteredOverviewItems.length === 0 ? (
          <Card className="rounded-2xl border-slate-200 text-center py-10">
            <Empty description="Không có bài kiểm tra nào phù hợp bộ lọc." />
          </Card>
        ) : (
          <Card className="rounded-2xl border-slate-200 bg-white overflow-hidden shadow-2xs" styles={{ body: { padding: 0 } }}>
            <Table
              rowKey="id"
              dataSource={filteredOverviewItems}
              pagination={{ pageSize: 15, hideOnSinglePage: true }}
              scroll={{ x: 980 }}
              columns={[
                {
                  title: "Tên bài kiểm tra",
                  key: "title",
                  render: (_: unknown, item: AssessmentItem) => (
                    <div>
                      <button
                        type="button"
                        onClick={() => setGradingTargetId(item.id)}
                        className="text-left font-semibold text-slate-900 hover:text-teal-700 cursor-pointer bg-transparent border-0 p-0"
                      >
                        {item.title}
                      </button>
                      <div className="text-[11px] text-slate-500">
                        {item.questionCount} câu · {item.totalPoints} điểm · {item.durationMinutes} phút
                      </div>
                    </div>
                  ),
                },
                {
                  title: "Phạm vi",
                  key: "scope",
                  width: 115,
                  render: (_: unknown, item: AssessmentItem) => renderScopeTag(item),
                },
                {
                  title: "Hình thức",
                  key: "type",
                  width: 135,
                  render: (_: unknown, item: AssessmentItem) => (
                    <Tag color="cyan" className="!m-0">
                      {ASSESSMENT_TYPE_LABELS[item.assessmentType as AssessmentType] || "Kiểm tra"}
                    </Tag>
                  ),
                },
                {
                  title: "Mở / Đóng đề",
                  key: "window",
                  width: 165,
                  render: (_: unknown, item: AssessmentItem) => (
                    <div className="text-xs text-slate-600 leading-relaxed">
                      <div>Mở: {dayjs(item.openAt).format("DD/MM/YYYY HH:mm")}</div>
                      <div>Đóng: {dayjs(item.closeAt).format("DD/MM/YYYY HH:mm")}</div>
                    </div>
                  ),
                },
                {
                  title: "Đã làm",
                  key: "attempted",
                  width: 85,
                  align: "center",
                  render: (_: unknown, item: AssessmentItem) =>
                    item.stats ? `${item.stats.attemptedStudents}/${item.stats.totalStudents}` : "—",
                },
                {
                  title: "Chờ chấm",
                  key: "pendingManual",
                  width: 90,
                  align: "center",
                  render: (_: unknown, item: AssessmentItem) => {
                    const count = item.stats?.pendingManualCount ?? 0;
                    return count > 0 ? <Tag color="orange">{count}</Tag> : <span className="text-slate-400">0</span>;
                  },
                },
                {
                  title: "Trạng thái",
                  key: "status",
                  width: 120,
                  render: (_: unknown, item: AssessmentItem) => (
                    <Tag color={ASSESSMENT_STATUS_COLORS[item.status as AssessmentStatus]} className="!m-0">
                      {ASSESSMENT_STATUS_LABELS[item.status as AssessmentStatus] || "Đang xử lý"}
                    </Tag>
                  ),
                },
                {
                  title: "Thao tác",
                  key: "actions",
                  width: 260,
                  render: (_: unknown, item: AssessmentItem) => (
                    <Space size={4} wrap>
                      <Button
                        type="primary"
                        ghost
                        size="small"
                        icon={<FileDoneOutlined />}
                        onClick={() => setGradingTargetId(item.id)}
                      >
                        Chấm & KQ
                      </Button>
                      {item.sessionId ? (
                        <Tooltip title="Quản lý câu hỏi và nội dung đề tại chi tiết buổi học">
                          <Link
                            to={`/teacher/classes/${classId}/sessions/${item.sessionId}?tab=assessments`}
                            className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700 hover:border-teal-500 hover:text-teal-700"
                          >
                            Mở buổi
                          </Link>
                        </Tooltip>
                      ) : (
                        <>
                          <Button
                            size="small"
                            icon={<UnorderedListOutlined />}
                            onClick={() => setQuestionsTargetId(item.id)}
                          >
                            Câu hỏi ({item.questionCount})
                          </Button>
                          {canManage && !item.lockedForEdit && item.status !== "ARCHIVED" && (
                            <Button size="small" icon={<EditOutlined />} onClick={() => setEditingAssessment(item)}>
                              Sửa
                            </Button>
                          )}
                        </>
                      )}
                      {canManage && item.status === "CLOSED" && (
                        <Button
                          size="small"
                          icon={<RedoOutlined />}
                          onClick={() => {
                            setReopenTarget(item);
                            setReopenOpenAt(dayjs());
                            setReopenCloseAt(dayjs().add(3, "day"));
                            setReopenNote("");
                          }}
                        >
                          Mở lại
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
        <Card className="rounded-2xl border-slate-200 text-center py-10">
          <Empty description="Chưa có bài kiểm tra phù hợp trong buổi học này." />
          {allowCreate && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              className="mt-4 bg-teal-600 border-none rounded-xl"
              onClick={() => setEditingAssessment("NEW")}
            >
              Tạo bài kiểm tra đầu tiên
            </Button>
          )}
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const stats = item.stats;
            return (
              <Card key={item.id} className="rounded-2xl border-slate-200 shadow-2xs">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-base">{item.title}</span>
                      <Tag color={ASSESSMENT_STATUS_COLORS[item.status as AssessmentStatus]}>
                        {ASSESSMENT_STATUS_LABELS[item.status as AssessmentStatus] || "Đang xử lý"}
                      </Tag>
                      <Tag color="cyan">
                        {ASSESSMENT_TYPE_LABELS[item.assessmentType as AssessmentType] || "Kiểm tra"}
                      </Tag>
                      <Tag color="default">
                        {item.questionCount} câu · {item.totalPoints} điểm
                      </Tag>
                      <Tag color="default">Thời lượng: {item.durationMinutes} phút</Tag>
                      {item.lockedForEdit && <Tag color="orange">Đã khóa sửa nội dung</Tag>}
                      {classroomMode && activeClassroomAssessmentId === item.id && (
                        <Tag color="processing">Đang thông báo trong phòng</Tag>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      <span>
                        Mở đề: <strong>{dayjs(item.openAt).format("DD/MM/YYYY HH:mm")}</strong>
                      </span>
                      <span>•</span>
                      <span>
                        Đóng đề: <strong>{dayjs(item.closeAt).format("DD/MM/YYYY HH:mm")}</strong>
                      </span>
                      <span>•</span>
                      <span>Số lượt tối đa: {item.maxAttempts}</span>
                      {item.sessionTitle && (
                        <>
                          <span>•</span>
                          <span>
                            Buổi học: {item.sessionNumber ? `Buổi ${item.sessionNumber} — ` : ""}
                            {item.sessionTitle}
                          </span>
                        </>
                      )}
                    </div>

                    {stats && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Tag color="blue">
                          Đã làm: {stats.attemptedStudents}/{stats.totalStudents} học viên
                        </Tag>
                        <Tag color="orange">Chờ chấm tự luận: {stats.pendingManualCount}</Tag>
                        <Tag color="cyan">Đã chấm (nháp): {stats.gradedDraftCount}</Tag>
                        <Tag color="green">Đã công bố điểm: {stats.publishedCount}</Tag>
                      </div>
                    )}
                  </div>

                  <Space wrap className="shrink-0">
                    {classroomMode && (() => {
                      const liveItem = classroomAssessmentMap.get(item.id);
                      const isActive = activeClassroomAssessmentId === item.id;
                      return (
                        <Button
                          type="primary"
                          className="bg-teal-700"
                          disabled={!liveItem?.canAnnounce || isActive}
                          loading={announcingAssessmentId === item.id}
                          onClick={() => onAnnounceClassroomAssessment?.(item.id)}
                        >
                          {isActive ? "Đang kiểm tra" : "Bắt đầu kiểm tra"}
                        </Button>
                      );
                    })()}
                    <Button
                      icon={<UnorderedListOutlined />}
                      onClick={() => setQuestionsTargetId(item.id)}
                    >
                      Câu hỏi ({item.questionCount})
                    </Button>
                    <Button
                      type="primary"
                      ghost
                      icon={<FileDoneOutlined />}
                      onClick={() => setGradingTargetId(item.id)}
                    >
                      Chấm bài & Kết quả
                    </Button>
                    {canManage && !item.lockedForEdit && item.status !== "ARCHIVED" && (
                      <Button icon={<EditOutlined />} onClick={() => setEditingAssessment(item)}>
                        Sửa thông tin
                      </Button>
                    )}
                    {canManage && item.status === "DRAFT" && (() => {
                      const totalH = Math.round(Number(item.totalPoints || 0) * 100);
                      const needsTen = Boolean(item.requireExactTenPoints) && totalH !== 1000;
                      const diffText = needsTen
                        ? totalH < 1000
                          ? `Còn thiếu ${((1000 - totalH) / 100).toFixed(2).replace(/\.?0+$/, "")} điểm (hiện ${(totalH / 100).toFixed(2).replace(/\.?0+$/, "")}/10).`
                          : `Vượt quá ${((totalH - 1000) / 100).toFixed(2).replace(/\.?0+$/, "")} điểm (hiện ${(totalH / 100).toFixed(2).replace(/\.?0+$/, "")}/10).`
                        : "";
                      return (
                        <Popconfirm
                          title="Công bố đề kiểm tra?"
                          description="Học viên trong lớp sẽ thấy đề và có thể làm bài khi đến thời gian mở đề."
                          okText="Công bố"
                          cancelText="Hủy"
                          disabled={needsTen}
                          onConfirm={() => transitionMutation.mutate({ id: item.id, action: "PUBLISH" })}
                        >
                          <Button
                            type="primary"
                            icon={<SendOutlined />}
                            disabled={needsTen}
                            title={diffText || undefined}
                            className="bg-emerald-600 border-none"
                            loading={transitionMutation.isPending}
                          >
                            Công bố đề
                          </Button>
                        </Popconfirm>
                      );
                    })()}
                    {canManage && item.status === "PUBLISHED" && (
                      <Popconfirm
                        title="Đóng đề kiểm tra?"
                        description="Học viên sẽ không thể bắt đầu lượt làm bài mới."
                        okText="Đóng đề"
                        cancelText="Hủy"
                        onConfirm={() => transitionMutation.mutate({ id: item.id, action: "CLOSE" })}
                      >
                        <Button icon={<StopOutlined />}>Đóng đề</Button>
                      </Popconfirm>
                    )}
                    {canManage && item.status === "CLOSED" && (
                      <Button
                        icon={<RedoOutlined />}
                        className="border-teal-300 text-teal-800"
                        onClick={() => {
                          setReopenTarget(item);
                          setReopenOpenAt(dayjs());
                          setReopenCloseAt(dayjs().add(3, "day"));
                          setReopenNote("");
                        }}
                      >
                        Mở lại đề
                      </Button>
                    )}
                    {canManage && (item.status === "PUBLISHED" || item.status === "CLOSED") && (
                      <Popconfirm
                        title="Lưu trữ đề kiểm tra?"
                        description="Đề sẽ được chuyển vào kho lưu trữ nhưng toàn bộ điểm số đã công bố vẫn được bảo toàn."
                        okText="Lưu trữ"
                        cancelText="Hủy"
                        onConfirm={() => transitionMutation.mutate({ id: item.id, action: "ARCHIVE" })}
                      >
                        <Button icon={<InboxOutlined />}>Lưu trữ</Button>
                      </Popconfirm>
                    )}
                    {canManage && (
                      <Button
                        icon={<CopyOutlined />}
                        onClick={() => transitionMutation.mutate({ id: item.id, action: "CLONE_NEW_VERSION" })}
                      >
                        Nhân bản
                      </Button>
                    )}
                    {canManage && item.status === "DRAFT" && !item.lockedForEdit && (
                      <Popconfirm
                        title="Xóa đề kiểm tra nháp?"
                        okText="Xóa"
                        cancelText="Hủy"
                        onConfirm={() => deleteMutation.mutate(item.id)}
                      >
                        <Button danger icon={<DeleteOutlined />} />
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
      {editingAssessment !== null && (
        <AssessmentEditorModal
          classId={classId}
          sessions={sessions}
          defaultSessionId={sessionId}
          initial={editingAssessment === "NEW" ? null : editingAssessment}
          canManage={canManage}
          onClose={() => {
            setEditingAssessment(null);
            void invalidateAll();
          }}
          onSaved={async () => {
            setEditingAssessment(null);
            await invalidateAll();
          }}
        />
      )}

      {questionsTargetId && (
        <QuestionManagerModal
          assessmentId={questionsTargetId}
          canManage={canManage}
          onClose={() => {
            setQuestionsTargetId(null);
            void invalidateAll();
          }}
        />
      )}

      {reopenTarget && (
        <Modal
          open
          title={`Mở lại đề kiểm tra — ${reopenTarget.title}`}
          onCancel={() => setReopenTarget(null)}
          onOk={() => reopenMutation.mutate()}
          okText="Xác nhận mở lại"
          cancelText="Hủy"
          confirmLoading={reopenMutation.isPending}
          okButtonProps={{ className: "bg-teal-700 border-none" }}
        >
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <Tag color="blue">Đã làm: {reopenTarget.stats?.attemptedStudents ?? 0}</Tag>
              <Tag>Chưa làm: {reopenTarget.stats?.notStartedStudents ?? 0}</Tag>
            </div>
            {reopenTarget.resultsPublishedAt && (
              <Alert
                type="warning"
                showIcon
                title="Đáp án/kết quả đã từng được công bố"
                description="Mở lại cùng một đề có thể ảnh hưởng tính công bằng. Nếu muốn bảo mật đáp án, bạn có thể chọn Nhân bản đề sang phiên bản mới."
              />
            )}
            <Alert
              type="info"
              showIcon
              title="Bảo toàn toàn bộ lịch sử"
              description="Không xóa điểm, bài làm hay đặt lại số lượt. Chỉ học sinh còn lượt chưa dùng hết mới tiếp tục tham gia."
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="mb-1 text-xs font-medium text-slate-700">Thời điểm mở lại</div>
                <DatePicker
                  showTime
                  format="DD/MM/YYYY HH:mm"
                  value={reopenOpenAt}
                  disabledDate={(current) => current && current.isBefore(dayjs().subtract(10, "minute").startOf("day"))}
                  onChange={setReopenOpenAt}
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-1 text-xs font-medium text-slate-700">Thời điểm đóng mới</div>
                <DatePicker
                  showTime
                  format="DD/MM/YYYY HH:mm"
                  value={reopenCloseAt}
                  disabledDate={(current) => {
                    if (!current) return false;
                    const base = reopenOpenAt || dayjs();
                    return current.isBefore(base.startOf("day")) || current.isAfter(base.add(24, "hour").endOf("day"));
                  }}
                  onChange={setReopenCloseAt}
                  className="w-full"
                />
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-slate-700">Ghi chú (tùy chọn)</div>
              <Input.TextArea rows={2} maxLength={1000} value={reopenNote} onChange={(e) => setReopenNote(e.target.value)} />
            </div>
          </div>
        </Modal>
      )}

      {gradingTargetId && (
        <AssessmentGradingModal
          assessmentId={gradingTargetId}
          canManage={canManage}
          onClose={() => {
            setGradingTargetId(null);
            void invalidateAll();
          }}
        />
      )}
    </div>
  );
}

export function AssessmentEditorModal({
  classId,
  sessions,
  defaultSessionId,
  initial,
  canManage = true,
  onClose,
}: {
  classId: string;
  sessions: SessionLite[];
  defaultSessionId?: string;
  initial: AssessmentItem | null;
  canManage?: boolean;
  onClose: () => void;
  onSaved?: (created?: AssessmentItem) => void;
}) {
  const { message, modal } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [step, setStep] = useState<0 | 1>(0);
  const [draftAssessment, setDraftAssessment] = useState<AssessmentItem | null>(initial);
  const draftId = draftAssessment?.id;
  const draftDetail = useQuery({
    queryKey: [...assessmentKeys, "detail", draftId],
    queryFn: () => assessmentApi.getAssessmentDetail(draftId!),
    enabled: step === 1 && Boolean(draftId),
    retry: false,
  });
  const totalHundredths = Math.round(Number(draftDetail.data?.totalPoints ?? 0) * 100);
  const openAtWatch = Form.useWatch("openAt", form) as dayjs.Dayjs | undefined;

  const [defaultRange] = useState(() => {
    const start = initial?.openAt ? dayjs(initial.openAt) : dayjs();
    const end = initial?.closeAt ? dayjs(initial.closeAt) : start.add(60, "minute");
    return { start, end };
  });

  const scopeTargetId = defaultSessionId || draftAssessment?.sessionId || initial?.sessionId;
  const scopeTag = (() => {
    if (!scopeTargetId) {
      return <Tag color="purple" className="!m-0">Toàn khóa</Tag>;
    }
    const idx = sessions.findIndex((s) => s.id === scopeTargetId);
    const matched = idx >= 0 ? sessions[idx] : undefined;
    const num = matched?.sessionNumber || (idx >= 0 ? idx + 1 : undefined);
    const heading = num ? formatSessionHeading(num, matched?.title) : (matched?.title || "");
    const label = num ? (heading ? `Buổi ${num} — ${heading}` : `Buổi ${num}`) : heading || "Buổi học hiện tại";
    return <Tag color="teal" className="!m-0">{label}</Tag>;
  })();

  const saveStep1Mutation = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const payload = {
        title: values.title,
        assessmentType: values.assessmentType,
        sessionId: defaultSessionId || draftAssessment?.sessionId || initial?.sessionId || null,
        openAt: (values.openAt as dayjs.Dayjs).toISOString(),
        closeAt: (values.closeAt as dayjs.Dayjs).toISOString(),
        durationMinutes: Number(values.durationMinutes),
        maxAttempts: Number(values.maxAttempts),
        showResultPolicy: draftAssessment?.showResultPolicy ?? initial?.showResultPolicy ?? "AFTER_CLOSE",
        showAnswersPolicy: draftAssessment?.showAnswersPolicy ?? initial?.showAnswersPolicy ?? "AFTER_CLOSE",
      };
      if (draftAssessment) {
        return assessmentApi.updateAssessment(draftAssessment.id, payload);
      }
      return assessmentApi.createAssessment(classId, payload);
    },
    onSuccess: async (saved) => {
      setDraftAssessment(saved);
      setStep(1);
      await queryClient.invalidateQueries({ queryKey: assessmentKeys });
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu thông tin đề kiểm tra.")),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => assessmentApi.transitionStatus(id, "PUBLISH"),
    onSuccess: async () => {
      message.success("Đã công bố đề kiểm tra cho học viên.");
      await queryClient.invalidateQueries({ queryKey: assessmentKeys });
      await queryClient.invalidateQueries({ queryKey: gradebookKeys });
      onClose();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể công bố đề kiểm tra.")),
  });

  const handleRequestClose = () => {
    if (step === 0 && !draftAssessment && form.isFieldsTouched()) {
      modal.confirm({
        title: "Đóng tạo bài kiểm tra?",
        content: "Thông tin vừa nhập ở Bước 1 chưa được lưu. Bạn có chắc muốn đóng?",
        okText: "Đóng",
        cancelText: "Tiếp tục nhập",
        onOk: onClose,
      });
      return;
    }
    onClose();
  };

  const canPublishDraft = Boolean(
    canManage &&
      draftAssessment &&
      draftAssessment.status === "DRAFT" &&
      draftDetail.isSuccess && !draftDetail.isFetching &&
      totalHundredths === 1000
  );

  return (
    <Modal
      open
      title={draftAssessment ? `Thiết lập đề kiểm tra — ${draftAssessment.title}` : "Tạo bài kiểm tra mới"}
      onCancel={handleRequestClose}
      width={900}
      destroyOnHidden
      footer={
        step === 0 ? (
          <Space>
            <Button onClick={handleRequestClose}>Hủy</Button>
            <Button
              type="primary"
              className="bg-teal-700 border-none"
              loading={saveStep1Mutation.isPending}
              onClick={() => form.submit()}
            >
              Tiếp tục
            </Button>
          </Space>
        ) : (
          <Space wrap>
            <Button onClick={() => setStep(0)}>Quay lại</Button>
            <Button
              onClick={() => {
                message.success("Đã lưu bản nháp đề kiểm tra.");
                void queryClient.invalidateQueries({ queryKey: assessmentKeys });
                onClose();
              }}
            >
              Lưu nháp
            </Button>
            {canManage && draftAssessment?.status === "DRAFT" && (
              <Tooltip
                title={
                  totalHundredths !== 1000
                    ? "Tổng điểm câu hỏi phải chính xác bằng 10 điểm trước khi công bố."
                    : undefined
                }
              >
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  className="bg-emerald-600 border-none"
                  disabled={!canPublishDraft}
                  loading={publishMutation.isPending}
                  onClick={() => draftAssessment && publishMutation.mutate(draftAssessment.id)}
                >
                  Công bố đề
                </Button>
              </Tooltip>
            )}
          </Space>
        )
      }
    >
      <Steps
        size="small"
        current={step}
        className="mb-5"
        items={[
          { title: "Thông tin đề" },
          { title: "Thêm câu hỏi" },
        ]}
      />

      <div hidden={step !== 0}>
        <Form
          form={form}
          name="assessment-editor"
          layout="vertical"
          initialValues={{
            title: initial?.title ?? "",
            assessmentType: initial?.assessmentType ?? (defaultSessionId ? "POST_SESSION" : "UNIT_QUIZ"),
            openAt: defaultRange.start,
            closeAt: defaultRange.end,
            durationMinutes: initial?.durationMinutes ?? 30,
            maxAttempts: Math.min(Math.max(initial?.maxAttempts ?? 1, 1), 3),
          }}
          onFinish={(values) => saveStep1Mutation.mutate(values)}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
            <Form.Item
              name="title"
              label="Tiêu đề bài kiểm tra"
              rules={[{ required: true, message: "Vui lòng nhập tiêu đề bài kiểm tra." }]}
            >
              <Input maxLength={200} placeholder="VD: Kiểm tra 15 phút chuyên đề Hàm số" />
            </Form.Item>
            <Form.Item name="assessmentType" label="Hình thức kiểm tra" rules={[{ required: true }]}>
              <Select
                options={(Object.keys(ASSESSMENT_TYPE_LABELS) as AssessmentType[]).map((k) => ({
                  value: k,
                  label: ASSESSMENT_TYPE_LABELS[k],
                }))}
              />
            </Form.Item>
          </div>

          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div>
              <Text className="text-xs text-slate-500 block mb-1">Phạm vi bài kiểm tra</Text>
              {scopeTag}
            </div>
            <div>
              <Text className="text-xs text-slate-500 block mb-1">Thang điểm</Text>
              <Tag color="green" className="!m-0">Cố định 10 điểm</Tag>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
            <Form.Item
              name="openAt"
              label="Thời điểm mở đề"
              rules={[
                { required: true, message: "Chọn thời điểm mở đề." },
                {
                  validator: async (_, value: dayjs.Dayjs | undefined) => {
                    if (!value) return;
                    if (draftAssessment?.lockedForEdit) return;
                    if (value.isBefore(dayjs().subtract(10, "minute").subtract(5, "second"))) {
                      throw new Error("Thời điểm mở đề chỉ được lùi tối đa 10 phút so với hiện tại.");
                    }
                  },
                },
              ]}
            >
              <DatePicker
                showTime={{ format: "HH:mm" }}
                format="DD/MM/YYYY HH:mm"
                className="w-full"
                disabledDate={(current) =>
                  Boolean(current && current.isBefore(dayjs().subtract(10, "minute").startOf("day")))
                }
                disabledTime={(current) => {
                  const minAllowed = dayjs().subtract(10, "minute");
                  if (!current || !current.isSame(minAllowed, "day")) return {};
                  const minH = minAllowed.hour();
                  const minM = minAllowed.minute();
                  return {
                    disabledHours: () => Array.from({ length: minH }, (_, i) => i),
                    disabledMinutes: (h) => (h === minH ? Array.from({ length: minM }, (_, i) => i) : []),
                  };
                }}
              />
            </Form.Item>
            <Form.Item
              name="closeAt"
              label="Thời điểm đóng đề (tối đa 24 giờ sau khi mở)"
              dependencies={["openAt"]}
              rules={[
                { required: true, message: "Chọn thời điểm đóng đề." },
                {
                  validator: async (_, value: dayjs.Dayjs | undefined) => {
                    if (!value) return;
                    const openVal = form.getFieldValue("openAt") as dayjs.Dayjs | undefined;
                    if (!openVal) return;
                    if (!value.isAfter(openVal)) {
                      throw new Error("Thời điểm đóng đề phải sau thời điểm mở đề.");
                    }
                    if (value.diff(openVal, "millisecond") > 24 * 60 * 60 * 1000) {
                      throw new Error("Thời điểm đóng đề không được vượt quá 24 giờ kể từ thời điểm mở đề.");
                    }
                  },
                },
              ]}
            >
              <DatePicker
                showTime={{ format: "HH:mm" }}
                format="DD/MM/YYYY HH:mm"
                className="w-full"
                disabledDate={(current) => {
                  if (!current) return false;
                  const base = openAtWatch || dayjs();
                  return current.isBefore(base.startOf("day")) || current.isAfter(base.add(24, "hour").endOf("day"));
                }}
              />
            </Form.Item>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
            <Form.Item
              name="durationMinutes"
              label="Thời lượng làm bài (1–180 phút)"
              dependencies={["openAt", "closeAt"]}
              rules={[
                { required: true, message: "Nhập thời lượng làm bài." },
                {
                  validator: async (_, value: number | undefined) => {
                    if (value === undefined || value === null) return;
                    if (!Number.isInteger(value) || value < 1 || value > 180) {
                      throw new Error("Thời lượng làm bài phải là số nguyên từ 1 đến 180 phút.");
                    }
                    const openVal = form.getFieldValue("openAt") as dayjs.Dayjs | undefined;
                    const closeVal = form.getFieldValue("closeAt") as dayjs.Dayjs | undefined;
                    if (openVal && closeVal && value * 60_000 > closeVal.diff(openVal, "millisecond")) {
                      throw new Error("Thời lượng làm bài không được vượt quá khoảng thời gian mở đề.");
                    }
                  },
                },
              ]}
            >
              <InputNumber min={1} max={180} precision={0} className="w-full" />
            </Form.Item>
            <Form.Item name="maxAttempts" label="Số lượt làm bài tối đa" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: 1, label: "1 lượt" },
                  { value: 2, label: "2 lượt" },
                  { value: 3, label: "3 lượt" },
                ]}
              />
            </Form.Item>
          </div>
          <div className="text-xs text-slate-500">
            Điểm và đáp án được tự động công bố sau khi đóng đề và chấm xong tự luận (nếu có).
          </div>
        </Form>
      </div>

      {step === 1 && draftAssessment && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">{draftAssessment.title}</span>
            {scopeTag}
            <Tag color="cyan" className="!m-0">{ASSESSMENT_TYPE_LABELS[draftAssessment.assessmentType]}</Tag>
            <span>
              {dayjs(draftAssessment.openAt).format("DD/MM HH:mm")} – {dayjs(draftAssessment.closeAt).format("DD/MM HH:mm")}
            </span>
            <span>{draftAssessment.durationMinutes} phút · {draftAssessment.maxAttempts} lượt · Thang 10</span>
          </div>
          <QuestionManagerBody
            assessmentId={draftAssessment.id}
            canManage={canManage}
          />
        </div>
      )}
    </Modal>
  );
}

function QuestionManagerBody({
  assessmentId,
  canManage,
}: {
  assessmentId: string;
  canManage: boolean;
}) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [editingQ, setEditingQ] = useState<AssessmentQuestionStaff | null | "NEW">(null);

  const detailQuery = useQuery({
    queryKey: [...assessmentKeys, "detail", assessmentId],
    queryFn: () => assessmentApi.getAssessmentDetail(assessmentId),
    retry: false,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: assessmentKeys });

  const scoringMutation = useMutation({
    mutationFn: (enabled: boolean) => assessmentApi.setQuestionScoring(assessmentId, enabled),
    onSuccess: refresh,
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể cập nhật cách chia điểm.")),
  });

  const deleteQMutation = useMutation({
    mutationFn: (qId: string) => assessmentApi.deleteQuestion(assessmentId, qId),
    onSuccess: async () => {
      message.success("Đã xóa câu hỏi.");
      await refresh();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể xóa câu hỏi.")),
  });

  const reorderMutation = useMutation({
    mutationFn: (orderedIds: string[]) => assessmentApi.reorderQuestions(assessmentId, orderedIds),
    onSuccess: async () => {
      await refresh();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể sắp xếp câu hỏi.")),
  });

  const [pickerOpen, setPickerOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const importBankMutation = useMutation({
    mutationFn: ({ items, autoDistributePoints }: {
      items: Array<{ questionId: string; points: number }>;
      autoDistributePoints: boolean;
    }) => assessmentApi.importBankQuestions(assessmentId, items, true, autoDistributePoints),
    onSuccess: async (res) => {
      message.success(`Đã thêm ${res.addedCount} câu hỏi từ ngân hàng câu hỏi.`);
      if (res.autoDistributePoints) message.info("Đã phân bổ đều tổng điểm đề nháp về 10 điểm.");
      setPickerOpen(false);
      await refresh();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể thêm câu hỏi từ ngân hàng.")),
  });

  const detail = detailQuery.data;
  const questions = detail?.questions ?? [];
  const editable = Boolean(canManage && detail && !detail.lockedForEdit && detail.status === "DRAFT");
  const totalHundredths = questions.reduce((acc, q) => acc + Math.round(Number(q.points || 0) * 100), 0);
  const totalDisplay = (totalHundredths / 100).toFixed(2).replace(/\.?0+$/, "");
  const pointDeltaText =
    totalHundredths < 1000
      ? `Còn thiếu ${((1000 - totalHundredths) / 100).toFixed(2).replace(/\.?0+$/, "")} điểm`
      : totalHundredths > 1000
        ? `Vượt quá ${((totalHundredths - 1000) / 100).toFixed(2).replace(/\.?0+$/, "")} điểm`
        : "Đủ 10/10 điểm";

  const moveQuestion = (index: number, delta: number) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    const ids = questions.map((q) => q.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved);
    reorderMutation.mutate(ids);
  };

  if (detailQuery.isPending) return <Card loading />;
  if (detailQuery.isError) {
    return <Alert type="error" showIcon title={getFriendlyErrorMessage(detailQuery.error, "Không tải được danh sách câu hỏi.")} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-teal-50/70 rounded-xl p-3 border border-teal-100">
        <Space wrap>
          <Tag color="teal">Số câu hỏi: {questions.length}</Tag>
          <Tag color={totalHundredths === 1000 ? "green" : "orange"}>
            Tổng điểm: {totalDisplay}/10 · {pointDeltaText}
          </Tag>
          {detail?.autoDistributePoints && <Tag color="blue">Tự phân bổ đều trên thang 10</Tag>}
          {detail?.lockedForEdit && (
            <Tag color="orange">Đã có học viên làm bài — chỉ xem, không thể chỉnh sửa câu hỏi</Tag>
          )}
        </Space>
        {editable && (
          <Space wrap size={8}>
            {detail?.autoDistributePoints ? (
              <Button loading={scoringMutation.isPending} onClick={() => scoringMutation.mutate(false)}>
                Nhập điểm thủ công
              </Button>
            ) : (
              <Popconfirm title="Chia đều 10 điểm cho tất cả câu hỏi trong đề?"
                okText="Chia đều" cancelText="Hủy" onConfirm={() => scoringMutation.mutateAsync(true)}>
                <Button loading={scoringMutation.isPending}>Chia đều 10 điểm</Button>
              </Popconfirm>
            )}
            <Button
              icon={<UnorderedListOutlined />}
              className="border-teal-300 text-teal-800 rounded-lg"
              onClick={() => setPickerOpen(true)}
            >
              Lấy từ ngân hàng
            </Button>
            <Button
              icon={<RobotOutlined />}
              className="border-teal-300 text-teal-800 rounded-lg"
              onClick={() => setAiModalOpen(true)}
            >
              AI tạo câu hỏi
            </Button>
            <Button
              icon={<FileExcelOutlined />}
              className="border-teal-300 text-teal-800 rounded-lg"
              onClick={() => setImportModalOpen(true)}
            >
              Nhập CSV/Excel
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              className="bg-teal-700 border-none rounded-lg"
              onClick={() => setEditingQ("NEW")}
            >
              Thêm thủ công
            </Button>
          </Space>
        )}
      </div>

      {questions.length === 0 ? (
        <Empty description="Đề kiểm tra chưa có câu hỏi nào. Cần ít nhất 1 câu hỏi trước khi công bố." />
      ) : (
        <div className="space-y-3">
          {questions.map((q, idx) => (
            <Card key={q.id} size="small" className="rounded-xl border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag color="teal">Câu {idx + 1}</Tag>
                    <Tag>{QUESTION_TYPE_LABELS[q.questionType]}</Tag>
                    {q.difficulty && <Tag color={DIFFICULTY_COLORS[q.difficulty]}>{DIFFICULTY_LABELS[q.difficulty]}</Tag>}
                    <Tag color="blue">{q.points} điểm</Tag>
                    <Tag color={q.gradingMode === "AUTO" ? "green" : "orange"}>
                      {q.gradingMode === "AUTO" ? "Chấm tự động" : "Giáo viên chấm"}
                    </Tag>
                  </div>
                  <p className="m-0 font-medium text-slate-900 whitespace-pre-wrap">{q.prompt}</p>
                  {q.options.length > 0 && (
                    <ul className="m-0 pl-5 text-sm space-y-0.5 text-slate-700">
                      {q.options.map((opt) => (
                        <li
                          key={opt.key}
                          className={opt.key === q.correctAnswerKey ? "font-semibold text-emerald-700" : ""}
                        >
                          {q.questionType === "TRUE_FALSE"
                            ? formatAnswerOptionText("TRUE_FALSE", opt.key, opt.text)
                            : `${opt.key}. ${opt.text}`}
                          {opt.key === q.correctAnswerKey && " ✓ (Đáp án đúng)"}
                        </li>
                      ))}
                    </ul>
                  )}
                  {q.sampleAnswerGuide && (
                    <div className="text-xs text-slate-600 bg-slate-50 p-2 rounded-lg">
                      <strong>Hướng dẫn chấm:</strong> {q.sampleAnswerGuide}
                    </div>
                  )}
                  {q.explanation && (
                    <div className="text-xs text-slate-600 bg-teal-50/60 p-2 rounded-lg">
                      <strong>Lời giải:</strong> {q.explanation}
                    </div>
                  )}
                </div>

                {editable && (
                  <Space size="small" className="shrink-0">
                    <Button
                      size="small"
                      icon={<ArrowUpOutlined />}
                      disabled={idx === 0 || reorderMutation.isPending}
                      onClick={() => moveQuestion(idx, -1)}
                    />
                    <Button
                      size="small"
                      icon={<ArrowDownOutlined />}
                      disabled={idx === questions.length - 1 || reorderMutation.isPending}
                      onClick={() => moveQuestion(idx, 1)}
                    />
                    <Button size="small" icon={<EditOutlined />} onClick={() => setEditingQ(q)} />
                    <Popconfirm
                      title="Xóa câu hỏi này?"
                      okText="Xóa"
                      cancelText="Hủy"
                      onConfirm={() => deleteQMutation.mutate(q.id)}
                    >
                      <Button size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </Space>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <QuestionBankPickerModal
        open={pickerOpen}
        assessmentId={assessmentId}
        classGradeLevel={detail?.classGradeLevel}
        classSubjectName={detail?.classSubjectName}
        loading={importBankMutation.isPending}
        onClose={() => setPickerOpen(false)}
        onConfirm={(items, autoDistributePoints) => importBankMutation.mutate({ items, autoDistributePoints })}
      />

      {aiModalOpen && (
        <AiQuestionGeneratorModal
          open
          mode="ASSESSMENT"
          assessmentId={assessmentId}
          lockedGradeLevel={detail?.classGradeLevel}
          lockedSubjectName={detail?.classSubjectName}
          onClose={() => setAiModalOpen(false)}
          onCommitted={async () => {
            await refresh();
            await queryClient.invalidateQueries({ queryKey: questionBankKeys });
          }}
        />
      )}

      {importModalOpen && (
        <SpreadsheetImportModal
          open
          mode="ASSESSMENT"
          assessmentId={assessmentId}
          lockedGradeLevel={detail?.classGradeLevel}
          lockedSubjectName={detail?.classSubjectName}
          onClose={() => setImportModalOpen(false)}
          onCommitted={async () => {
            await refresh();
            await queryClient.invalidateQueries({ queryKey: questionBankKeys });
          }}
        />
      )}

      {editingQ !== null && (
        <QuestionEditorModal
          assessmentId={assessmentId}
          initial={editingQ === "NEW" ? null : editingQ}
          onClose={() => setEditingQ(null)}
          onSaved={async () => {
            setEditingQ(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}

function QuestionManagerModal({
  assessmentId,
  canManage,
  onClose,
}: {
  assessmentId: string;
  canManage: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      open
      title="Quản lý câu hỏi đề kiểm tra"
      onCancel={onClose}
      footer={<Button onClick={onClose}>Đóng</Button>}
      width={860}
    >
      <QuestionManagerBody assessmentId={assessmentId} canManage={canManage} />
    </Modal>
  );
}

function QuestionEditorModal({
  assessmentId,
  initial,
  onClose,
  onSaved,
}: {
  assessmentId: string;
  initial: AssessmentQuestionStaff | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm();
  const qType = Form.useWatch("questionType", form) as QuestionType | undefined;

  const saveMutation = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const type = values.questionType as QuestionType;
      const payload: Record<string, unknown> = {
        questionType: type,
        difficulty: values.difficulty || "MEDIUM",
        prompt: values.prompt,
        points: values.points,
        explanation: values.explanation || "",
        sampleAnswerGuide: values.sampleAnswerGuide || "",
      };
      if (type === "SINGLE_CHOICE") {
        const optionKeys = ["A", "B", "C", "D"];
        payload.options = optionKeys
          .map((k) => ({ key: k, text: String(values[`opt_${k}`] || "").trim() }))
          .filter((o) => o.text.length > 0);
        payload.correctAnswerKey = values.correctAnswerKey;
      } else if (type === "TRUE_FALSE") {
        payload.correctAnswerKey = values.tfAnswer;
      }
      if (initial) return assessmentApi.updateQuestion(assessmentId, initial.id, payload);
      const res = await assessmentApi.addQuestion(assessmentId, payload);
      if (values.saveToBank) {
        await questionBankApi.create({
          assessmentId,
          questionType: type,
          difficulty: values.difficulty || "MEDIUM",
          prompt: values.prompt,
          options: type === "TRUE_FALSE" ? [{ key: "TRUE", text: "Đúng" }, { key: "FALSE", text: "Sai" }] : payload.options,
          correctAnswerKey: payload.correctAnswerKey,
          suggestedPoints: values.points,
          explanation: values.explanation || "",
          sampleAnswerGuide: values.sampleAnswerGuide || "",
        });
      }
      return res;
    },
    onSuccess: () => {
      message.success(initial ? "Đã cập nhật câu hỏi." : "Đã thêm câu hỏi.");
      onSaved();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu câu hỏi.")),
  });

  const optMap = new Map((initial?.options ?? []).map((o) => [o.key, o.text]));

  return (
    <Modal
      open
      title={initial ? "Chỉnh sửa câu hỏi" : "Thêm câu hỏi mới"}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Lưu câu hỏi"
      cancelText="Hủy"
      confirmLoading={saveMutation.isPending}
      width={640}
      okButtonProps={{ className: "bg-teal-600" }}
    >
      <Form
        form={form}
        name="question-editor"
        layout="vertical"
        initialValues={{
          questionType: initial?.questionType ?? "SINGLE_CHOICE",
          prompt: initial?.prompt ?? "",
          points: initial?.points ?? 2,
          opt_A: optMap.get("A") ?? "",
          opt_B: optMap.get("B") ?? "",
          opt_C: optMap.get("C") ?? "",
          opt_D: optMap.get("D") ?? "",
          correctAnswerKey: initial?.questionType === "SINGLE_CHOICE" ? initial.correctAnswerKey ?? "A" : "A",
          tfAnswer: initial?.questionType === "TRUE_FALSE" ? initial.correctAnswerKey ?? "TRUE" : "TRUE",
          sampleAnswerGuide: initial?.sampleAnswerGuide ?? "",
          explanation: initial?.explanation ?? "",
        }}
        onFinish={(values) => saveMutation.mutate(values)}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4">
          <Form.Item name="questionType" label="Dạng câu hỏi" rules={[{ required: true }]}>
            <Select
              options={(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((k) => ({
                value: k,
                label: QUESTION_TYPE_LABELS[k],
              }))}
            />
          </Form.Item>
          <Form.Item name="difficulty" label="Mức độ khó" initialValue={initial?.difficulty ?? "MEDIUM"}>
            <Select
              options={[
                { value: "EASY", label: "Dễ" },
                { value: "MEDIUM", label: "Trung bình" },
                { value: "HARD", label: "Khó" },
              ]}
            />
          </Form.Item>
          <Form.Item name="points" label="Điểm tối đa của câu" rules={[{ required: true, message: "Nhập điểm câu hỏi." }]}>
            <InputNumber min={0.01} max={10} step={0.01} className="w-full" />
          </Form.Item>
        </div>

        <Form.Item name="prompt" label="Nội dung câu hỏi" rules={[{ required: true, message: "Nhập nội dung câu hỏi." }]}>
          <Input.TextArea rows={3} maxLength={5000} placeholder="Nhập đề bài câu hỏi..." />
        </Form.Item>

        {qType === "SINGLE_CHOICE" && (
          <div className="space-y-2 rounded-xl bg-slate-50 p-3 border border-slate-200 mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
              <Form.Item name="opt_A" label="Phương án A" rules={[{ required: true, message: "Nhập phương án A." }]}>
                <Input maxLength={1000} />
              </Form.Item>
              <Form.Item name="opt_B" label="Phương án B" rules={[{ required: true, message: "Nhập phương án B." }]}>
                <Input maxLength={1000} />
              </Form.Item>
              <Form.Item name="opt_C" label="Phương án C">
                <Input maxLength={1000} />
              </Form.Item>
              <Form.Item name="opt_D" label="Phương án D">
                <Input maxLength={1000} />
              </Form.Item>
            </div>
            <Form.Item name="correctAnswerKey" label="Đáp án đúng" rules={[{ required: true }]}>
              <Radio.Group options={["A", "B", "C", "D"]} />
            </Form.Item>
          </div>
        )}

        {qType === "TRUE_FALSE" && (
          <Form.Item name="tfAnswer" label="Đáp án đúng" rules={[{ required: true }]}>
            <Radio.Group
              options={[
                { label: "Đúng", value: "TRUE" },
                { label: "Sai", value: "FALSE" },
              ]}
            />
          </Form.Item>
        )}

        {qType === "SHORT_ANSWER" && (
          <Form.Item name="sampleAnswerGuide" label="Gợi ý đáp án / tiêu chí chấm tự luận">
            <Input.TextArea rows={2} maxLength={3000} placeholder="Tiêu chí chấm điểm dành cho giáo viên..." />
          </Form.Item>
        )}

        <Form.Item name="explanation" label="Lời giải thích (hiển thị theo chính sách đáp án)">
          <Input.TextArea rows={2} maxLength={3000} />
        </Form.Item>
        {!initial && (
          <Form.Item name="saveToBank" valuePropName="checked" className="!mb-0">
            <Checkbox>Lưu câu hỏi này vào ngân hàng câu hỏi của tôi</Checkbox>
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}

function AssessmentGradingModal({
  assessmentId,
  canManage,
  onClose,
}: {
  assessmentId: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("roster");

  const rosterQuery = useQuery({
    queryKey: [...assessmentKeys, "roster", assessmentId],
    queryFn: () => assessmentApi.getAttemptsRoster(assessmentId),
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: [...assessmentKeys, "history", assessmentId],
    queryFn: () => assessmentApi.getGradeHistory(assessmentId),
    enabled: activeTab === "history",
    retry: false,
  });

  const bulkPublishMutation = useMutation({
    mutationFn: () => assessmentApi.bulkPublishResults(assessmentId),
    onSuccess: async (res) => {
      message.success(`Đã công bố kết quả cho ${res.publishedCount} lượt làm bài đã chấm hoàn chỉnh.`);
      await refreshResults();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể công bố hàng loạt.")),
  });

  const refreshResults = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: assessmentKeys }),
    queryClient.invalidateQueries({ queryKey: gradebookKeys }),
    queryClient.invalidateQueries({ queryKey: ["learning-progress"] }),
  ]);

  const data = rosterQuery.data;
  const roster = useMemo(() => data?.roster ?? [], [data?.roster]);
  const selectedRow = useMemo(
    () => roster.find((r) => r.student.id === selectedStudentId) ?? null,
    [roster, selectedStudentId]
  );

  return (
    <Modal
      open
      title={data ? `Chấm bài & Kết quả — ${data.assessment.title}` : "Chấm bài & Kết quả"}
      onCancel={onClose}
      footer={<Button onClick={onClose}>Đóng</Button>}
      width={1020}
    >
      {rosterQuery.isPending ? (
        <Card loading />
      ) : rosterQuery.isError ? (
        <Alert type="error" showIcon title={getFriendlyErrorMessage(rosterQuery.error, "Không tải được danh sách bài làm.")} />
      ) : (
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: "roster",
              label: `Danh sách bài làm (${data?.summary.attemptedCount ?? 0}/${data?.summary.totalStudents ?? 0})`,
              children: (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Space wrap>
                      <Tag>Tổng học viên: {data?.summary.totalStudents ?? 0}</Tag>
                      <Tag color="orange">Chờ chấm tự luận: {data?.summary.pendingManualCount ?? 0}</Tag>
                      <Tag color="cyan">Đã chấm (nháp): {data?.summary.gradedDraftCount ?? 0}</Tag>
                      <Tag color="green">Đã công bố: {data?.summary.publishedCount ?? 0}</Tag>
                    </Space>
                    {canManage && (data?.summary.gradedDraftCount ?? 0) > 0 && (
                      <Button
                        type="primary"
                        icon={<CheckCircleOutlined />}
                        className="bg-emerald-600 border-none"
                        loading={bulkPublishMutation.isPending}
                        onClick={() => bulkPublishMutation.mutate()}
                      >
                        Công bố tất cả bài đã chấm ({data?.summary.gradedDraftCount})
                      </Button>
                    )}
                  </div>

                  {selectedRow && selectedRow.latestAttempt ? (
                    <AttemptGraderPanel
                      row={selectedRow}
                      canManage={canManage}
                      onBack={() => setSelectedStudentId(null)}
                      onSaved={async () => {
                        await refreshResults();
                      }}
                    />
                  ) : (
                    <Table
                      rowKey={(r) => r.student.id}
                      dataSource={roster}
                      pagination={{ pageSize: 10 }}
                      scroll={{ x: 640 }}
                      columns={[
                        {
                          title: "Học viên",
                          key: "student",
                          render: (_, r: StaffAttemptRosterItem) => (
                            <div>
                              <div className="font-semibold text-slate-900">{r.student.fullName}</div>
                              {r.student.email && <div className="text-xs text-slate-500">{r.student.email}</div>}
                            </div>
                          ),
                        },
                        {
                          title: "Trạng thái",
                          key: "state",
                          render: (_, r: StaffAttemptRosterItem) => (
                            <Tag color={ATTEMPT_DISPLAY_COLORS[r.displayState.code]}>{r.displayState.label}</Tag>
                          ),
                        },
                        {
                          title: "Số lượt",
                          dataIndex: "attemptsCount",
                          key: "attemptsCount",
                        },
                        {
                          title: "Điểm",
                          key: "score",
                          render: (_, r: StaffAttemptRosterItem) => {
                            const att = r.latestAttempt;
                            if (!att || att.totalScore === null) return <span className="text-slate-400">—</span>;
                            return (
                              <span className="font-semibold text-teal-800">
                                {att.totalScore}/{att.maxScoreSnapshot} (Thang 10: {att.normalizedScore10 ?? "—"})
                              </span>
                            );
                          },
                        },
                        {
                          title: "Thao tác",
                          key: "action",
                          render: (_, r: StaffAttemptRosterItem) =>
                            r.latestAttempt && r.latestAttempt.status !== "IN_PROGRESS" ? (
                              <Button
                                size="small"
                                type="primary"
                                ghost
                                onClick={() => setSelectedStudentId(r.student.id)}
                              >
                                {r.latestAttempt.status === "PUBLISHED" ? "Xem / Sửa điểm" : "Chấm bài"}
                              </Button>
                            ) : (
                              <Text className="text-xs text-slate-400">Chưa nộp bài</Text>
                            ),
                        },
                      ]}
                    />
                  )}
                </div>
              ),
            },
            {
              key: "history",
              label: (
                <span>
                  <HistoryOutlined className="mr-1" />
                  Lịch sử điểm
                </span>
              ),
              children: historyQuery.isPending ? (
                <Card loading />
              ) : (historyQuery.data?.items ?? []).length === 0 ? (
                <Empty description="Chưa có lịch sử công bố hoặc chỉnh sửa điểm." />
              ) : (
                <Table
                  rowKey="id"
                  dataSource={historyQuery.data?.items ?? []}
                  pagination={{ pageSize: 10 }}
                  scroll={{ x: 640 }}
                  columns={[
                    { title: "Học viên", dataIndex: "studentName", key: "studentName", render: (v) => v || "—" },
                    {
                      title: "Điểm cũ → mới",
                      key: "scores",
                      render: (_, h) => (
                        <span>
                          {h.previousValue?.totalScore ?? "—"} → <strong>{h.newValue?.totalScore ?? "—"}</strong>
                          {h.newValue?.maxScoreSnapshot ? ` / ${h.newValue.maxScoreSnapshot}` : ""}
                        </span>
                      ),
                    },
                    { title: "Lý do", dataIndex: "reason", key: "reason", render: (v) => v || "—" },
                    { title: "Người thực hiện", dataIndex: "actorName", key: "actorName", render: (v) => v || "—" },
                    {
                      title: "Thời gian",
                      dataIndex: "createdAt",
                      key: "createdAt",
                      render: (v: string) => dayjs(v).format("DD/MM/YYYY HH:mm"),
                    },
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

function AttemptGraderPanel({
  row,
  canManage,
  onBack,
  onSaved,
}: {
  row: StaffAttemptRosterItem;
  canManage: boolean;
  onBack: () => void;
  onSaved: () => Promise<void>;
}) {
  const { message } = AntdApp.useApp();
  const attempt = row.latestAttempt!;
  const isAlreadyPublished = attempt.status === "PUBLISHED";

  const [manualScores, setManualScores] = useState<Record<string, { score: number | null; teacherComment: string }>>(
    () => {
      const init: Record<string, { score: number | null; teacherComment: string }> = {};
      const ansMap = new Map(attempt.answers.map((a) => [String(a.questionId), a]));
      for (const q of attempt.questionSnapshot) {
        if (q.gradingMode === "MANUAL") {
          const a = ansMap.get(String(q.questionId));
          init[String(q.questionId)] = {
            score: a?.manualScore ?? null,
            teacherComment: a?.teacherComment ?? "",
          };
        }
      }
      return init;
    }
  );
  const [teacherFeedback, setTeacherFeedback] = useState(attempt.teacherFeedback || "");
  const [editReason, setEditReason] = useState("");

  const gradeMutation = useMutation({
    mutationFn: (action: "SAVE_DRAFT" | "PUBLISH") => {
      const manualGrades = Object.entries(manualScores)
        .filter(([, val]) => val.score !== null && val.score !== undefined)
        .map(([questionId, val]) => ({
          questionId,
          score: Number(val.score),
          teacherComment: val.teacherComment,
        }));
      return assessmentApi.gradeAttempt(attempt.id, {
        action,
        manualGrades,
        teacherFeedback,
        reason: isAlreadyPublished ? editReason : undefined,
        version: attempt.version,
      });
    },
    onSuccess: async (_, action) => {
      message.success(action === "PUBLISH" ? "Đã lưu và công bố điểm kiểm tra." : "Đã lưu kết quả chấm nháp.");
      setEditReason("");
      await onSaved();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu kết quả chấm bài.")),
  });

  const ansMap = new Map(attempt.answers.map((a) => [String(a.questionId), a]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <Space wrap>
          <Button size="small" onClick={onBack}>
            ← Quay lại danh sách
          </Button>
          <strong className="text-slate-900">{row.student.fullName}</strong>
          <Tag>Lượt {attempt.attemptNumber}</Tag>
          <Tag color={ATTEMPT_DISPLAY_COLORS[row.displayState.code]}>{row.displayState.label}</Tag>
          {attempt.autoSubmitted && <Tag color="orange">Tự động nộp khi hết giờ</Tag>}
          {(attempt.tabSwitchCount || 0) > 0 && (
            <Tag color="warning" icon={<WarningOutlined />}>
              Chuyển tab / rời trang: {attempt.tabSwitchCount} lần
            </Tag>
          )}
          {(attempt.fullscreenExitCount || 0) > 0 && (
            <Tag color="volcano" icon={<WarningOutlined />}>
              Thoát toàn màn hình: {attempt.fullscreenExitCount} lần
            </Tag>
          )}
        </Space>
        <div className="text-sm font-semibold text-teal-800">
          Điểm tự động: {attempt.autoScore ?? 0} · Tổng điểm hiện tại:{" "}
          {attempt.totalScore !== null ? `${attempt.totalScore}/${attempt.maxScoreSnapshot}` : "Chờ chấm đủ tự luận"}
        </div>
      </div>

      <div className="space-y-3">
        {attempt.questionSnapshot.map((q, idx) => {
          const ans = ansMap.get(String(q.questionId));
          const manualState = manualScores[String(q.questionId)];
          return (
            <Card key={q.questionId} size="small" className="rounded-xl border-slate-200">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Space>
                    <Tag color="teal">Câu {idx + 1}</Tag>
                    <Tag>{QUESTION_TYPE_LABELS[q.questionType]}</Tag>
                    <Tag color="blue">Tối đa {q.points} điểm</Tag>
                  </Space>
                  {q.gradingMode === "AUTO" && (
                    <Tag color={ans?.isCorrect ? "green" : "red"}>
                      {ans?.isCorrect ? `Đúng (+${ans.autoScore}đ)` : "Sai / Bỏ trống (0đ)"}
                    </Tag>
                  )}
                </div>

                <Paragraph className="!m-0 font-medium text-slate-900 whitespace-pre-wrap">{q.prompt}</Paragraph>

                {q.gradingMode === "AUTO" ? (
                  <div className="text-sm text-slate-700 bg-slate-50 rounded-lg p-2">
                    Học viên chọn:{" "}
                    <strong>
                      {ans?.selectedKey
                        ? formatAnswerOptionText(q.questionType, ans.selectedKey)
                        : "Không trả lời"}
                    </strong>
                  </div>
                ) : (
                  <div className="space-y-2 bg-amber-50/50 rounded-lg p-3 border border-amber-100">
                    <div className="text-sm text-slate-800 whitespace-pre-wrap">
                      <strong>Bài làm của học viên:</strong>
                      <div className="mt-1 bg-white rounded-md p-2 border border-slate-100">
                        {ans?.textAnswer || <span className="text-slate-400">(Không nhập câu trả lời)</span>}
                      </div>
                    </div>
                    {canManage && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Điểm câu {idx + 1} (0 – {q.points})
                          </label>
                          <InputNumber
                            aria-label={`Điểm câu ${idx + 1}`}
                            min={0}
                            max={q.points}
                            step={0.01}
                            className="w-full"
                            value={manualState?.score}
                            onChange={(val) =>
                              setManualScores((prev) => ({
                                ...prev,
                                [String(q.questionId)]: {
                                  score: val === null ? null : Number(val),
                                  teacherComment: prev[String(q.questionId)]?.teacherComment ?? "",
                                },
                              }))
                            }
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-700 mb-1">Nhận xét riêng cho câu này</label>
                          <Input
                            maxLength={1000}
                            value={manualState?.teacherComment ?? ""}
                            onChange={(e) =>
                              setManualScores((prev) => ({
                                ...prev,
                                [String(q.questionId)]: {
                                  score: prev[String(q.questionId)]?.score ?? null,
                                  teacherComment: e.target.value,
                                },
                              }))
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {canManage && (
        <Card size="small" className="rounded-xl bg-teal-50/40 border-teal-100 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nhận xét chung cho bài kiểm tra</label>
            <Input.TextArea
              aria-label="Nhận xét chung"
              rows={2}
              maxLength={3000}
              value={teacherFeedback}
              onChange={(e) => setTeacherFeedback(e.target.value)}
              placeholder="Ghi nhận điểm mạnh và phần học viên cần ôn tập..."
            />
          </div>
          {isAlreadyPublished && (
            <div className="mt-2">
              <label className="block text-xs font-semibold text-amber-800 mb-1">
                Lý do chỉnh sửa điểm đã công bố (bắt buộc)
              </label>
              <Input
                aria-label="Lý do chỉnh sửa điểm"
                maxLength={500}
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="VD: Chấm lại câu tự luận sau khi phúc khảo"
              />
            </div>
          )}
          <Space wrap className="pt-2">
            {!isAlreadyPublished && (
              <Button loading={gradeMutation.isPending} onClick={() => gradeMutation.mutate("SAVE_DRAFT")}>
                Lưu chấm nháp
              </Button>
            )}
            <Button
              type="primary"
              className="bg-emerald-600 border-none"
              loading={gradeMutation.isPending}
              onClick={() => gradeMutation.mutate("PUBLISH")}
            >
              {isAlreadyPublished ? "Cập nhật điểm đã công bố" : "Lưu & Công bố điểm"}
            </Button>
          </Space>
        </Card>
      )}
    </div>
  );
}
