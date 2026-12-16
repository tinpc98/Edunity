import { useMemo, useState } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Empty,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CheckCircleOutlined,
  DownloadOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  SettingOutlined,
  TrophyOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  MISSING_POLICY_LABELS,
  downloadGradebookXlsx,
  gradebookApi,
  gradebookKeys,
  type ClassGradebookResponse,
  type GradebookCell,
  type GradebookColumn,
  type GradebookRow,
  type MissingPolicy,
  type ProgressReviewItem,
} from "./gradebookApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { useAuthStore } from "../../stores/auth.store";
import { aiAssistApi } from "../ai-assist/aiAssistApi";
import { useNavigate } from "react-router-dom";

const ACTION_LABELS: Record<string, string> = {
  INITIAL_PUBLISH: "Công bố lần đầu",
  SCORE_UPDATED: "Cập nhật điểm",
  WEIGHT_CHANGED: "Thay đổi trọng số",
  FINAL_SUMMARY_ADJUSTED: "Điều chỉnh tổng kết",
  PERIODIC_REVIEW_REVISED: "Điều chỉnh nhận xét định kỳ",
  ADMIN_EDIT_UNLOCKED: "Admin mở quyền sửa điểm",
};

export default function TeacherGradebookTab({
  classId,
  canManage = true,
}: {
  classId: string;
  canManage?: boolean;
}) {
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.userId);
  const [subTab, setSubTab] = useState("matrix");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "FINALIZED" | "NOT_FINALIZED">("ALL");
  const [inspectCell, setInspectCell] = useState<{ studentName: string; col: GradebookColumn; cell: GradebookCell } | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{ row: GradebookRow; mode: "PERIODIC" | "FINAL_SUMMARY" } | null>(null);
  const [exporting, setExporting] = useState(false);

  const gbQuery = useQuery({
    queryKey: [...gradebookKeys, "teacher", userId, classId],
    queryFn: () => gradebookApi.getClassGradebook(classId, "teacher"),
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: [...gradebookKeys, "history", userId, classId],
    queryFn: () => gradebookApi.getGradeHistory(classId, "teacher"),
    enabled: subTab === "history",
    retry: false,
  });

  const data = gbQuery.data;
  const rows = useMemo(() => data?.rows ?? [], [data?.rows]);
  const cols = useMemo(() => data?.columns ?? [], [data?.columns]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !r.student.fullName.toLowerCase().includes(q) && !(r.student.email || "").toLowerCase().includes(q)) {
        return false;
      }
      if (statusFilter === "FINALIZED" && !r.finalSummary?.isFinalized) return false;
      if (statusFilter === "NOT_FINALIZED" && r.finalSummary?.isFinalized) return false;
      return true;
    });
  }, [rows, search, statusFilter]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadGradebookXlsx(classId, "teacher");
      message.success("Đã xuất bảng điểm Excel (.xlsx).");
    } catch (err) {
      message.error(getFriendlyErrorMessage(err, "Không thể xuất file Excel."));
    } finally {
      setExporting(false);
    }
  };

  const tableColumns = useMemo<ColumnsType<GradebookRow>>(() => {
    const dynamicCols: ColumnsType<GradebookRow> = cols.map((col) => ({
      title: (
        <div className="min-w-[110px]">
          <Tag color={col.kind === "ASSIGNMENT" ? "teal" : "blue"} className="mb-1">
            {col.kind === "ASSIGNMENT" ? "Bài tập" : "Kiểm tra"}
          </Tag>
          <div className="text-xs font-semibold text-slate-800 line-clamp-2">{col.title}</div>
          {col.archived && <div className="text-[10px] text-slate-400">(Đã lưu trữ)</div>}
        </div>
      ),
      key: col.id,
      width: 130,
      render: (_, r) => {
        const cell = r.cells[col.id];
        if (!cell) return <span className="text-slate-400">—</span>;
        const hasScore = cell.normalizedScore10 !== null && cell.normalizedScore10 !== undefined;
        return (
          <button
            type="button"
            className="text-left w-full rounded-lg px-1.5 py-1 hover:bg-teal-50 transition-colors cursor-pointer border-0 bg-transparent"
            onClick={() => setInspectCell({ studentName: r.student.fullName, col, cell })}
          >
            {hasScore ? (
              <div>
                <span className="font-bold text-teal-800">{cell.normalizedScore10}</span>
                <span className="text-[11px] text-slate-500 ml-1">/10</span>
                {cell.policyZero && <div className="text-[10px] text-amber-600">0đ chính sách</div>}
              </div>
            ) : cell.isDraft && cell.draftScore !== null && cell.draftScore !== undefined ? (
              <Tag color="gold" className="!m-0 text-[11px]">
                {cell.draftScore}/{cell.maxScore} (nháp)
              </Tag>
            ) : (
              <span className="text-xs text-slate-500">{cell.stateLabel}</span>
            )}
          </button>
        );
      },
    }));

    return [
      {
        title: "Học viên",
        key: "student",
        fixed: "left",
        width: 200,
        render: (_, r) => (
          <div>
            <div className="font-semibold text-slate-900">{r.student.fullName}</div>
            {r.student.email && <div className="text-xs text-slate-400 truncate max-w-[180px]">{r.student.email}</div>}
          </div>
        ),
      },
      ...dynamicCols,
      {
        title: `TB Bài tập (${data?.config.assignmentWeight ?? 40}%)`,
        key: "assignAvg",
        width: 130,
        render: (_, r) =>
          r.assignmentAverage10 !== null ? (
            <strong className="text-teal-700">{r.assignmentAverage10}</strong>
          ) : (
            <span className="text-slate-400">—</span>
          ),
      },
      {
        title: `TB Kiểm tra (${data?.config.testWeight ?? 60}%)`,
        key: "testAvg",
        width: 130,
        render: (_, r) =>
          r.testAverage10 !== null ? (
            <strong className="text-blue-700">{r.testAverage10}</strong>
          ) : (
            <span className="text-slate-400">—</span>
          ),
      },
      {
        title: "Điểm tổng hợp",
        key: "final",
        width: 145,
        render: (_, r) => (
          <div>
            {r.finalScore10 !== null ? (
              <span className="text-base font-bold text-emerald-700">{r.finalScore10}/10</span>
            ) : (
              <span className="text-xs text-slate-500">Chưa đủ nhóm</span>
            )}
            {r.isProvisional && (
              <div className="text-[10px] text-amber-600">Tạm tính</div>
            )}
            {r.finalSummary?.isFinalized && (
              <div className="text-xs text-slate-600">Đã công bố: {r.finalSummary.metricsSnapshot?.finalScore10 ?? "—"}/10</div>
            )}
          </div>
        ),
      },
      {
        title: "Hoàn thành & Chuyên cần",
        key: "completion",
        width: 170,
        render: (_, r) => (
          <div className="text-xs space-y-0.5 text-slate-600">
            <div>
              BT: {r.assignmentCompletion.completed}/{r.assignmentCompletion.total} · KT:{" "}
              {r.assessmentCompletion.completed}/{r.assessmentCompletion.total}
            </div>
            <div>
              Chuyên cần:{" "}
              <strong>
                {r.attendance.attendanceRate !== null ? `${r.attendance.attendanceRate}%` : "Chưa có dữ liệu"}
              </strong>
            </div>
          </div>
        ),
      },
      {
        title: "Tổng kết",
        key: "finalStatus",
        width: 155,
        render: (_, r) => (
          <div className="space-y-1">
            {r.finalSummary?.isFinalized ? (
              <Tag color={r.finalSummary.needsUpdate ? "orange" : "green"} icon={<CheckCircleOutlined />}>
                {r.finalSummary.needsUpdate ? "Cần cập nhật lại" : "Đã tổng kết"}
              </Tag>
            ) : (
              <Tag color={r.finalizationChecklist.canFinalize ? "blue" : "default"}>
                {r.finalizationChecklist.canFinalize ? "Sẵn sàng tổng kết" : "Chưa đủ điều kiện"}
              </Tag>
            )}
            {canManage && (
              <Space size="small">
                <Button size="small" onClick={() => setReviewTarget({ row: r, mode: "PERIODIC" })}>
                  Định kỳ
                </Button>
                <Button
                  size="small"
                  type="primary"
                  ghost
                  onClick={() => navigate(`/teacher/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(r.student.id)}/final-review`)}
                >
                  Tổng kết
                </Button>
              </Space>
            )}
          </div>
        ),
      },
    ];
  }, [cols, data?.config.assignmentWeight, data?.config.testWeight, canManage, classId, navigate]);

  return (
    <div className="mt-6 space-y-4">
      {gbQuery.isError && (
        <Alert
          type="error"
          showIcon
          title={getFriendlyErrorMessage(gbQuery.error, "Không tải được bảng điểm lớp học.")}
        />
      )}

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Space wrap>
            <Tag color="teal">Trọng số: Bài tập {data.config.assignmentWeight}% / Kiểm tra {data.config.testWeight}%</Tag>
            <Tag color="green">
              Đã tổng kết: {data.summary.finalizedStudents}/{data.summary.totalStudents}
            </Tag>
            {data.summary.needsUpdateStudents > 0 && (
              <Tag color="orange" icon={<ExclamationCircleOutlined />}>
                Cần cập nhật sau sửa điểm: {data.summary.needsUpdateStudents}
              </Tag>
            )}
          </Space>
          <Button icon={<DownloadOutlined />} loading={exporting} onClick={() => void handleExport()}>
            Xuất Excel (.xlsx)
          </Button>
        </div>
      )}

      {data?.config.firstFinalizedAt && data.config.canEditGrades === false && (
        <Alert
          type="warning"
          showIcon
          title="Cấu hình trọng số của lớp đã hết thời hạn chỉnh sửa."
          description="Điểm và tổng kết của từng học sinh có hạn 7 ngày riêng. Quản trị viên có thể mở quyền tạm thời khi cần."
        />
      )}

      <Tabs
        activeKey={subTab}
        onChange={setSubTab}
        items={[
          {
            key: "matrix",
            label: (
              <span>
                <TrophyOutlined className="mr-1" />
                Bảng điểm chi tiết
              </span>
            ),
            children: gbQuery.isPending ? (
              <Card loading />
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Space wrap>
                    <Input.Search
                      placeholder="Tìm theo tên hoặc email học viên..."
                      allowClear
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      style={{ width: 250 }}
                    />
                    <Select
                      aria-label="Lọc trạng thái tổng kết"
                      value={statusFilter}
                      onChange={setStatusFilter}
                      style={{ width: 185 }}
                      options={[
                        { value: "ALL", label: "Tất cả học viên" },
                        { value: "FINALIZED", label: "Đã tổng kết" },
                        { value: "NOT_FINALIZED", label: "Chưa tổng kết" },
                      ]}
                    />
                  </Space>
                </div>

                {filteredRows.length === 0 ? (
                  <Empty description="Không có học viên nào khớp bộ lọc." />
                ) : (
                  <Card className="rounded-2xl border-slate-200 overflow-hidden p-0 shadow-2xs">
                    <Table
                      rowKey={(r) => r.student.id}
                      columns={tableColumns}
                      dataSource={filteredRows}
                      pagination={{ pageSize: 15 }}
                      scroll={{ x: "max-content" }}
                    />
                  </Card>
                )}
              </div>
            ),
          },
          {
            key: "config",
            label: (
              <span>
                <SettingOutlined className="mr-1" />
                Cấu hình trọng số
              </span>
            ),
            children: data ? (
              <GradebookConfigPanel
                classId={classId}
                config={data.config}
                canManage={canManage}
                onSaved={() => void queryClient.invalidateQueries({ queryKey: gradebookKeys })}
              />
            ) : (
              <Card loading />
            ),
          },
          {
            key: "history",
            label: (
              <span>
                <HistoryOutlined className="mr-1" />
                Lịch sử điểm & trọng số
              </span>
            ),
            children: historyQuery.isPending ? (
              <Card loading />
            ) : (historyQuery.data?.items ?? []).length === 0 ? (
              <Empty description="Chưa có lịch sử thay đổi điểm hoặc trọng số." />
            ) : (
              <Table
                rowKey="id"
                dataSource={historyQuery.data?.items ?? []}
                pagination={{ pageSize: 10 }}
                scroll={{ x: 640 }}
                columns={[
                  {
                    title: "Thao tác",
                    dataIndex: "action",
                    key: "action",
                    render: (v: string) => <Tag color="teal">{ACTION_LABELS[v] || v}</Tag>,
                  },
                  { title: "Học viên", dataIndex: "studentName", key: "studentName", render: (v) => v || "Toàn lớp" },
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

      {/* Cell Source Inspection Modal */}
      {inspectCell && (
        <Modal
          open
          title={`Chi tiết điểm — ${inspectCell.studentName}`}
          onCancel={() => setInspectCell(null)}
          footer={<Button onClick={() => setInspectCell(null)}>Đóng</Button>}
        >
          <div className="space-y-2 text-sm">
            <div>
              <strong>Nguồn:</strong> {inspectCell.col.kind === "ASSIGNMENT" ? "Bài tập" : "Bài kiểm tra"} —{" "}
              {inspectCell.col.title}
            </div>
            <div>
              <strong>Trạng thái:</strong> <Tag>{inspectCell.cell.stateLabel}</Tag>
            </div>
            <div>
              <strong>Điểm gốc:</strong>{" "}
              {inspectCell.cell.score !== null ? `${inspectCell.cell.score}/${inspectCell.cell.maxScore}` : "Chưa có điểm công bố"}
            </div>
            <div>
              <strong>Quy đổi thang 10:</strong>{" "}
              {inspectCell.cell.normalizedScore10 !== null ? `${inspectCell.cell.normalizedScore10}/10` : "—"}
            </div>
            <Alert
              type="info"
              showIcon
              title="Để chỉnh sửa điểm thành phần, vui lòng thao tác tại tab Bài tập hoặc Kiểm tra để bảo đảm đồng bộ và lưu lịch sử điểm."
            />
          </div>
        </Modal>
      )}

      {/* Periodic Review / Final Summary Modal */}
      {reviewTarget && (
        <ProgressReviewModal
          classId={classId}
          row={reviewTarget.row}
          mode={reviewTarget.mode}
          onClose={() => setReviewTarget(null)}
          onSaved={async () => {
            setReviewTarget(null);
            await queryClient.invalidateQueries({ queryKey: gradebookKeys });
          }}
        />
      )}
    </div>
  );
}

function GradebookConfigPanel({
  classId,
  config,
  canManage,
  onSaved,
}: {
  classId: string;
  config: ClassGradebookResponse["config"];
  canManage: boolean;
  onSaved: () => void;
}) {
  const { message } = AntdApp.useApp();
  const [assignmentWeight, setAssignmentWeight] = useState<number>(config.assignmentWeight);
  const [testWeight, setTestWeight] = useState<number>(config.testWeight);
  const [missingPolicy, setMissingPolicy] = useState<MissingPolicy>(config.missingPolicy);
  const [reason, setReason] = useState("");
  const saveMutation = useMutation({
    mutationFn: () =>
      gradebookApi.updateConfig(classId, {
        assignmentWeight,
        testWeight,
        missingPolicy,
        reason,
        version: config.version,
      }),
    onSuccess: () => {
      message.success("Đã cập nhật cấu hình trọng số bảng điểm.");
      setReason("");
      onSaved();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể cập nhật cấu hình bảng điểm.")),
  });

  const sum = Number(assignmentWeight || 0) + Number(testWeight || 0);

  return (
    <Card className="rounded-2xl border-slate-200 max-w-2xl">
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Trọng số Bài tập (%)</label>
            <InputNumber
              aria-label="Trọng số Bài tập"
              min={0}
              max={100}
              className="w-full"
              disabled={!canManage}
              value={assignmentWeight}
              onChange={(v) => {
                const n = Number(v ?? 0);
                setAssignmentWeight(n);
                setTestWeight(Math.max(0, 100 - n));
              }}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Trọng số Kiểm tra (%)</label>
            <InputNumber
              aria-label="Trọng số Kiểm tra"
              min={0}
              max={100}
              className="w-full"
              disabled={!canManage}
              value={testWeight}
              onChange={(v) => setTestWeight(Number(v ?? 0))}
            />
          </div>
        </div>

        <Alert
          type={sum === 100 ? "info" : "error"}
          showIcon
          title={`Tổng trọng số hiện tại: ${sum}% (Bắt buộc bằng 100%, Chuyên cần thống kê riêng 0%).`}
        />

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Chính sách xử lý bài thiếu</label>
          <Select
            className="w-full"
            disabled={!canManage}
            value={missingPolicy}
            onChange={(v: MissingPolicy) => setMissingPolicy(v)}
            options={[
              { value: "EXCLUDE_WITH_FLAG", label: MISSING_POLICY_LABELS.EXCLUDE_WITH_FLAG },
              { value: "ZERO_AFTER_DEADLINE", label: MISSING_POLICY_LABELS.ZERO_AFTER_DEADLINE },
            ]}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Lý do thay đổi cấu hình (ghi vào lịch sử điểm & thông báo lớp)
          </label>
          <Input
            aria-label="Lý do thay đổi trọng số"
            maxLength={500}
            disabled={!canManage}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="VD: Điều chỉnh tỷ trọng bài tập 50% – kiểm tra 50% theo chương trình lớp"
          />
        </div>

        {canManage && (
          <Button
            type="primary"
            icon={<EditOutlined />}
            className="bg-teal-600 border-none rounded-xl font-semibold"
            disabled={sum !== 100}
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            Lưu cấu hình trọng số
          </Button>
        )}
      </div>
    </Card>
  );
}

export type ProgressReviewModalProps = {
  classId: string;
  row: GradebookRow;
  mode: "PERIODIC" | "FINAL_SUMMARY";
  onClose: () => void;
  onSaved: () => Promise<void>;
};

function ProgressReviewModal(props: ProgressReviewModalProps) {
  const { classId, row, mode, onClose } = props;
  const userId = useAuthStore((state) => state.user?.userId);
  const [reviewId, setReviewId] = useState("");
  const isFinal = mode === "FINAL_SUMMARY";
  const reviews = useQuery({
    queryKey: [...gradebookKeys, "periodic", userId, classId, row.student.id],
    queryFn: () => gradebookApi.getPeriodicReviews(classId, row.student.id),
    enabled: !isFinal,
    retry: false,
  });
  const existing = isFinal ? row.finalSummary : reviews.data?.items.find((item) => item.id === reviewId);
  return (
    <Modal open title={`${isFinal ? "Đánh giá cuối khóa" : "Nhận xét định kỳ"} — ${row.student.fullName}`}
      onCancel={onClose} footer={null} width="calc(100vw - 32px)" style={{ top: 16 }}
      styles={{ body: { maxHeight: "calc(100vh - 120px)", overflowY: "auto" } }}>
      {!isFinal && (
        <div className="mb-3 space-y-2">
          <Select
            aria-label="Chọn nhận xét định kỳ"
            className="w-full"
            value={reviewId}
            loading={reviews.isPending}
            onChange={setReviewId}
            options={[
              { value: "", label: "Tạo nhận xét định kỳ" },
              ...(reviews.data?.items ?? []).map((item) => ({
                value: item.id,
                label: `${item.periodLabel} · ${item.status === "DRAFT" ? "Bản nháp" : "Đã công bố"}`,
              })),
            ]}
          />
          {reviews.isError && <Alert type="warning" title="Không tải được các nhận xét đã lưu." />}
        </div>
      )}
      <ProgressReviewEditor key={existing?.id ?? "new"} {...props} existing={existing} />
    </Modal>
  );
}

const REVIEW_FIELDS = [
  ["academicKnowledge", "Kiến thức"],
  ["taskCompletion", "Hoàn thành nhiệm vụ"],
  ["studyAttitude", "Thái độ học tập"],
  ["progressSummary", "Tiến bộ trong giai đoạn"],
] as const;

export function ProgressReviewEditor({
  classId,
  row,
  mode,
  onSaved,
  existing,
}: ProgressReviewModalProps & { existing?: ProgressReviewItem | null }) {
  const { message } = AntdApp.useApp();
  const isFinal = mode === "FINAL_SUMMARY";
  const alreadyPublished = Boolean(existing && (existing.status === "PUBLISHED" || existing.status === "REVISED"));
  const initial = { ...existing, ...existing?.draftRevision };

  const [periodLabel, setPeriodLabel] = useState(initial.periodLabel || (isFinal ? "Tổng kết khóa học" : "Nhận xét định kỳ"));
  const [teacherComment, setTeacherComment] = useState(initial.teacherComment || "");
  const [strengthsText, setStrengthsText] = useState((initial.strengths || []).join(", "));
  const [areasText, setAreasText] = useState((initial.areasToImprove || []).join(", "));
  const [practicePlan, setPracticePlan] = useState(initial.practicePlan || "");
  const [details, setDetails] = useState({
    academicKnowledge: initial.academicKnowledge || "",
    taskCompletion: initial.taskCompletion || "",
    studyAttitude: initial.studyAttitude || "",
    progressSummary: initial.progressSummary || "",
  });
  const [reason, setReason] = useState("");
  const completionStats: Array<[string, GradebookRow["assignmentCompletion"]]> = [
    ["Bài tập", row.assignmentCompletion], ["Bài kiểm tra", row.assessmentCompletion],
  ];
  const [teacherNotes, setTeacherNotes] = useState("");
  const aiDraft = useMutation({
    mutationFn: () => aiAssistApi.commentDraft(classId, row.student.id, teacherNotes),
    onSuccess: (result) => {
      setTeacherComment(result.academicResult);
      setStrengthsText(result.strengths);
      setAreasText(result.improvements);
      setPracticePlan(result.nextSteps);
      message.success("AI đã tổng hợp bản nháp. Giáo viên hãy kiểm tra và chỉnh sửa trước khi lưu.");
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "AI chưa tổng hợp được nhận xét.")),
  });

  const saveMutation = useMutation({
    mutationFn: (publishNow: boolean) =>
      gradebookApi.saveProgressReview(classId, {
        studentId: row.student.id,
        reviewId: existing?.id,
        reviewType: mode,
        periodLabel,
        ...details,
        teacherComment,
        strengths: strengthsText.split(",").map((s) => s.trim()).filter(Boolean),
        areasToImprove: areasText.split(",").map((s) => s.trim()).filter(Boolean),
        practicePlan,
        publishNow,
        reason: alreadyPublished ? reason : undefined,
      }),
    onSuccess: async (_, publishNow) => {
      message.success(
        publishNow
          ? isFinal
            ? "Đã công bố tổng kết khóa học cho học viên."
            : "Đã công bố nhận xét định kỳ."
          : "Đã lưu bản nháp."
      );
      await onSaved();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu nhận xét / tổng kết.")),
  });

  return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2 rounded-xl bg-teal-50/70 p-3 border border-teal-100 text-xs">
          <Tag color="teal">TB Bài tập: {row.assignmentAverage10 ?? "—"}</Tag>
          <Tag color="blue">TB Kiểm tra: {row.testAverage10 ?? "—"}</Tag>
          <Tag color="green">Điểm tổng hợp: {row.finalScore10 ?? "Chưa đủ nhóm"}</Tag>
          <Tag>Chuyên cần: {row.attendance.attendanceRate !== null ? `${row.attendance.attendanceRate}%` : "—"}</Tag>
        </div>
        {isFinal && <div className="rounded-xl border border-teal-100 bg-white p-3">
          <strong className="text-sm text-teal-900">Điểm theo bài tập và bài kiểm tra đã công bố</strong>
          <div className="mt-2 space-y-2">{Object.entries(row.cells).filter(([, cell]) => cell.state === "PUBLISHED" && cell.normalizedScore10 !== null).map(([id, cell], index) => (
            <div key={id} className="grid grid-cols-[70px_1fr_42px] items-center gap-2 text-xs">
              <span className="truncate">{cell.kind === "ASSIGNMENT" ? "Bài tập" : "Kiểm tra"} {index + 1}</span>
              <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-teal-600" style={{ width: `${Math.max(0, Math.min(100, (cell.normalizedScore10 || 0) * 10))}%` }} /></div>
              <strong>{cell.normalizedScore10}/10</strong>
            </div>
          ))}</div>
        </div>}
        <div className="grid grid-cols-2 gap-3">
          {completionStats.map(([label, progress]) => (
            <div key={String(label)} className="rounded-xl border border-teal-100 bg-white p-3">
              <div className="text-xs text-slate-500">{label} hoàn thành</div>
              <strong>{progress.completed}/{progress.total}</strong>
            </div>
          ))}
        </div>
        {isFinal && <div className="rounded-xl border border-teal-100 bg-teal-50/40 p-3 space-y-2">
          <label className="block text-xs font-semibold">Ghi chú bổ sung (không nhập thông tin định danh hoặc nhạy cảm)
            <Input.TextArea value={teacherNotes} onChange={(event) => setTeacherNotes(event.target.value)} rows={2} maxLength={2000} />
          </label>
          <Button icon={<RobotOutlined />} loading={aiDraft.isPending} onClick={() => aiDraft.mutate()}>AI tổng hợp nhận xét</Button>
        </div>}
        {!isFinal && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {REVIEW_FIELDS.map(([key, label]) => <label key={key} className="block text-xs font-semibold text-slate-700">{label}<Input.TextArea className="mt-1" rows={2} maxLength={1500} value={details[key]} onChange={(event) => setDetails({ ...details, [key]: event.target.value })} /></label>)}
        </div>}

        {isFinal && !row.finalizationChecklist.canFinalize && (
          <Alert
            type="warning"
            showIcon
            title="Chưa đủ điều kiện công bố tổng kết chính thức"
            description={row.finalizationChecklist.blockers.join(" ")}
          />
        )}

        {!isFinal && <div><label className="block text-xs font-semibold text-slate-700 mb-1">Giai đoạn / Nhãn</label><Input value={periodLabel} maxLength={100} onChange={(e) => setPeriodLabel(e.target.value)} /></div>}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">{isFinal ? "Đánh giá kết quả học tập" : "Nhận xét tổng quan của giáo viên *"}</label>
          <Input.TextArea
            aria-label="Nhận xét tổng kết"
            rows={3}
            maxLength={3000}
            value={teacherComment}
            onChange={(e) => setTeacherComment(e.target.value)}
            placeholder="Đánh giá năng lực chuyên môn, mức độ hoàn thành nhiệm vụ và sự tiến bộ..."
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Điểm mạnh (ngăn cách dấu phẩy)</label>
            <Input value={strengthsText} onChange={(e) => setStrengthsText(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Cần cải thiện (ngăn cách dấu phẩy)</label>
            <Input value={areasText} onChange={(e) => setAreasText(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Đề xuất ôn luyện tiếp theo</label>
          <Input.TextArea
            rows={2}
            maxLength={1500}
            value={practicePlan}
            onChange={(e) => setPracticePlan(e.target.value)}
          />
        </div>

        {alreadyPublished && (
          <div>
            <label className="block text-xs font-semibold text-amber-800 mb-1">
              Lý do điều chỉnh bản đã công bố (bắt buộc)
            </label>
            <Input
              aria-label="Lý do điều chỉnh tổng kết"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        )}

        <Space wrap className="pt-2">
          <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate(false)}>
            Lưu nháp
          </Button>
          <Button
            type="primary"
            className="bg-emerald-600 border-none"
            disabled={isFinal && !row.finalizationChecklist.canFinalize}
            loading={saveMutation.isPending}
            onClick={() => saveMutation.mutate(true)}
          >
            {alreadyPublished ? "Cập nhật bản công bố" : isFinal ? "Công bố tổng kết" : "Công bố nhận xét"}
          </Button>
        </Space>
      </div>
  );
}
