import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App as AntdApp,
  Button,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  Alert,
  Descriptions,
  Timeline,
} from "antd";
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  AuditOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  UploadOutlined,
  EyeOutlined,
  BankOutlined,
  TransactionOutlined,
  FileProtectOutlined,
  ClockCircleOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { financeService } from "../../../services/finance.service";
import {
  formatVND,
  parseAmountValue,
  REFUND_REASON_LABELS,
  REFUND_STATUS_LABELS,
  type RefundCaseItem,
  type RefundStatus,
} from "../../../types/payment";
import AdminPageHero from "../../../components/admin/AdminPageHero";
import ScheduleRefundPanel from "../../family/ScheduleRefundPanel";
import AdminTransferMonitoringPanel from "./AdminTransferMonitoringPanel";
import AdminKpiCard from "../../../components/admin/AdminKpiCard";
import { AdminFilterBar, AdminFilterField, AdminTableCard } from "../../../components/admin/AdminFilterBar";
import AdminStatusBadge from "../../../components/admin/AdminStatusBadge";
import { useAuthStore } from "../../../stores/auth.store";

const { Text, Paragraph } = Typography;

const maskAccountNumber = (accountNumber?: string | null): string => {
  if (!accountNumber) return "—";
  const str = String(accountNumber).trim();
  if (str.length <= 4) return str;
  if (str.length <= 8) {
    return str.slice(0, 2) + "••••" + str.slice(-2);
  }
  return str.slice(0, 4) + "••••" + str.slice(-4);
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATED: "Tạo yêu cầu hoàn tiền",
  REFUND_CASE_CREATED: "Tạo yêu cầu hoàn tiền",
  IN_REVIEW: "Tiếp nhận xem xét",
  APPROVED: "Phê duyệt hoàn tiền",
  BENEFICIARY_REQUESTED: "Yêu cầu bổ sung tài khoản nhận tiền",
  BENEFICIARY_SUPPLIED: "Học viên đã cập nhật tài khoản nhận tiền",
  SOURCE_ACCOUNT_RECONCILED: "Đã đối soát tài khoản chuyển tiền gốc",
  PARENT_APPROVED: "Phụ huynh đã xác nhận",
  PARENT_DECLINED: "Phụ huynh đã từ chối",
  TRANSFER_STARTED: "Nhận xử lý chuyển khoản",
  TRANSFER_FAILED: "Ghi nhận chuyển khoản không thành công",
  TRANSFER_RETRY: "Mở lại lượt chuyển khoản",
  PROOF_SUBMITTED: "Nộp chứng từ chuyển khoản",
  BANK_PROOF_SUBMITTED: "Nộp chứng từ chuyển khoản",
  VERIFIED_COMPLETED: "Xác minh độc lập & Hoàn tất",
  PROOF_VERIFIED_COMPLETED: "Xác minh độc lập & Hoàn tất",
  COMPLETED: "Hoàn tất đối soát hoàn tiền",
  REJECTED: "Từ chối yêu cầu hoàn tiền",
  REFUND_CANCELLED: "Hủy yêu cầu hoàn tiền",
  RECOVERY_REQUIRED: "Cần thu hồi công nợ giảng viên",
  REFUND_RECOVERY_REQUIRED: "Cần thu hồi công nợ giảng viên",
};

export default function AdminRefundsPage() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");

  // Modals state
  const [viewingSummary, setViewingCase] = useState<RefundCaseItem | null>(null);
  const userId = useAuthStore((state) => state.user?.userId);
  const detail = useQuery<RefundCaseItem>({
    queryKey: ["adminRefunds", "detail", viewingSummary?._id],
    queryFn: () => financeService.getRefundCaseById(viewingSummary!._id),
    enabled: Boolean(viewingSummary?._id),
  });
  const viewingCase = detail.data || viewingSummary;
  const viewingTuition = viewingCase?.purpose === "TUITION";
  const canReview = viewingCase?.status === "NEEDS_REVIEW" || viewingCase?.status === "IN_REVIEW";
  const managedTransfer = Boolean(viewingCase?.originKey || viewingCase?.sourceAccountRequired);
  const openScheduleCase = useMutation({ mutationFn: (id: string) => financeService.getRefundCaseById(id),
    onSuccess: setViewingCase, onError: () => void message.error("Không thể mở hồ sơ hoàn tiền.") });

  const [approving, setApproving] = useState<RefundCaseItem | null>(null);
  const [approvedAmount, setApprovedAmount] = useState<number | null>(null);
  const [approveNote, setApproveNote] = useState("");
  const [beneficiary, setBeneficiary] = useState({ bankName: "", accountNumber: "", accountHolderName: "" });

  const [rejecting, setRejecting] = useState<RefundCaseItem | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  const [submittingProof, setSubmittingProof] = useState<RefundCaseItem | null>(null);
  const [bankReference, setBankReference] = useState("");
  const [proofImage, setProofImage] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofNotes, setProofNotes] = useState("");

  const [verifying, setVerifying] = useState<RefundCaseItem | null>(null);
  const [verifyRef, setVerifyRef] = useState("");

  // Fetch refund cases
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["adminRefunds", page, status, search],
    queryFn: () => financeService.listRefundCases({ page, limit: 15, status, search }),
  });

  const cases = (data?.items || []) as RefundCaseItem[];
  const total = data?.pagination?.total || 0;

  // Counts for quick KPI overview
  const totals: Partial<Record<RefundStatus, { count: number; amount: number }>> = data?.statusSummary ?? {};
  const count = (...statuses: RefundStatus[]) => statuses.reduce((sum, key) => sum + (totals[key]?.count ?? cases.filter((item) => item.status === key).length), 0);
  const needsReviewCount = count("NEEDS_REVIEW", "IN_REVIEW");
  const pendingTransferCount = count("APPROVED", "PENDING_BANK_TRANSFER", "TRANSFER_IN_PROGRESS");
  const awaitingVerificationCount = count("AWAITING_BANK_VERIFICATION");
  const completedCount = count("COMPLETED");
  const totalPending = Object.entries(totals).filter(([key]) => !["COMPLETED", "REJECTED", "CANCELLED"].includes(key))
    .reduce((sum, [, row]) => sum + row.amount, 0);

  // Mutations
  const approveMutation = useMutation({
    mutationFn: ({ id, amount, note, bank, version }: { id: string; amount?: number; note?: string; bank?: typeof beneficiary; version?: string }) =>
      financeService.approveRefundCase(id, { approvedAmount: amount, note, beneficiaryBankAccount: bank, expectedBeneficiaryUpdatedAt: version }),
    onSuccess: () => {
      message.success("Đã phê duyệt hoàn tiền thành công (Chuyển sang hàng đợi chuyển khoản)");
      setApproving(null);
      setViewingCase(null);
      setApprovedAmount(null);
      setApproveNote("");
      queryClient.invalidateQueries({ queryKey: ["adminRefunds"] });
    },
    onError: (err: any) => {
      message.error(err.message || "Không thể phê duyệt hoàn tiền");
    },
  });

  const policyAction = useMutation({
    mutationFn: ({ id, action, note, reference, attempt }: { id: string; action: "START" | "CONFIRMED_NOT_SENT" | "RETRY";
      note?: string; reference?: string; attempt?: string }) => financeService.refundTransferAction(id, action, note, reference, attempt),
    onSuccess: () => {
      message.success("Đã cập nhật hồ sơ.");
      void queryClient.invalidateQueries({ queryKey: ["adminRefunds"] });
    },
    onError: (err: Error) => message.error(err.message),
  });
  const [transferDecision, setTransferDecision] = useState<"CONFIRMED_NOT_SENT" | "RETRY" | null>(null);
  const [transferNote, setTransferNote] = useState("");
  const [transferReference, setTransferReference] = useState("");
  const [transferAttempt, setTransferAttempt] = useState<string>();
  const reconcileSource = useMutation({ mutationFn: (id: string) => financeService.reconcileRefundSource(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["adminRefunds"] }), onError: (err: Error) => message.error(err.message) });

  const rejectMutation = useMutation({
    mutationFn: ({ id, rejectionNote }: { id: string; rejectionNote: string }) =>
      financeService.rejectRefundCase(id, { rejectionNote }),
    onSuccess: () => {
      message.success("Đã từ chối hồ sơ hoàn tiền");
      setRejecting(null);
      setViewingCase(null);
      setRejectNote("");
      queryClient.invalidateQueries({ queryKey: ["adminRefunds"] });
    },
    onError: (err: any) => {
      message.error(err.message || "Không thể từ chối hoàn tiền");
    },
  });

  const submitProofMutation = useMutation({
    mutationFn: async ({ id, ref, image, notes, file, attempt }: { id: string; ref: string; image?: string; notes?: string;
      file?: File | null; attempt?: string }) => {
      const storageKey = file ? (await financeService.uploadRefundProof(file)).storageKey : image;
      return financeService.submitRefundProof(id, { bankReference: ref, transferProofImage: storageKey, notes, transferAttemptId: attempt });
    },
    onSuccess: () => {
      message.success("Đã nộp chứng từ chuyển khoản ngân hàng (Chờ xác minh độc lập)");
      setSubmittingProof(null);
      setViewingCase(null);
      setBankReference("");
      setProofImage("");
      setProofFile(null);
      setProofNotes("");
      queryClient.invalidateQueries({ queryKey: ["adminRefunds"] });
    },
    onError: (err: any) => {
      message.error(err.message || "Không thể nộp chứng từ hoàn tiền");
    },
  });

  const verifyMutation = useMutation({
    mutationFn: ({ id, ref }: { id: string; ref: string }) =>
      financeService.verifyAndCompleteRefund(id, { bankReference: ref }),
    onSuccess: () => {
      message.success("Đã xác minh chứng từ thành công. Hồ sơ hoàn tất hạch toán!");
      setVerifying(null);
      setViewingCase(null);
      setVerifyRef("");
      queryClient.invalidateQueries({ queryKey: ["adminRefunds"] });
    },
    onError: (err: any) => {
      message.error(err.message || "Không thể xác minh chứng từ hoàn tiền");
    },
  });

  const getRefundBadgeType = (st: RefundStatus) => {
    if (st === "COMPLETED") return "success";
    if (st === "REJECTED" || st === "CANCELLED" || st === "TRANSFER_FAILED") return "error";
    if (st === "NEEDS_REVIEW" || st === "IN_REVIEW") return "warning";
    if (st === "AWAITING_BANK_VERIFICATION") return "purple";
    if (st === "APPROVED" || st === "PENDING_BANK_TRANSFER" || st === "TRANSFER_IN_PROGRESS") return "teal";
    return "neutral";
  };

  // Table columns: Exactly 6 columns per requirements
  const columns = [
    {
      title: "Mã hồ sơ",
      dataIndex: "caseNumber",
      key: "caseNumber",
      width: 175,
      render: (val: string, record: RefundCaseItem) => (
        <Space orientation="vertical" size={4}>
          <Text strong copyable className="text-[#0F766E] tabular-nums text-xs whitespace-nowrap">
            {val}
          </Text>
          <AdminStatusBadge
            label={record.purpose === "TUITION" ? "Học phí" : "Tài trợ"}
            type={record.purpose === "TUITION" ? "teal" : "purple"}
          />
          {record.relatedClassId?.className && (
            <Text type="secondary" className="text-[11px] block">
              {record.relatedClassId.className}
            </Text>
          )}
          {record.sourcePaymentId?.orderCode && (
            <Text type="secondary" className="text-[11px] block">
              Mã thanh toán {record.sourcePaymentId.orderCode}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: "Người nhận hoàn",
      key: "recipient",
      ellipsis: true,
      render: (_: any, record: RefundCaseItem) => {
        const bank = record.beneficiaryBankAccount;
        const name = bank?.accountHolderName || record.recipientUserId?.fullName;
        if (!name) {
          return <Text type="secondary" className="text-xs italic">Chưa xác minh người nhận</Text>;
        }
        return (
          <Space orientation="vertical" size={1} className="w-full">
            <Text strong className="text-xs text-[#163B40] uppercase block truncate">
              {name}
            </Text>
            <Text type="secondary" className="tabular-nums text-[11px] text-[#0F766E] block truncate">
              {bank?.bankName ? `${bank.bankName} • ${maskAccountNumber(bank.accountNumber)}` : (record.recipientUserId?.email || "Chưa có số tài khoản")}
            </Text>
          </Space>
        );
      },
    },
    {
      title: "Lý do hoàn tiền",
      dataIndex: "reason",
      key: "reason",
      width: 165,
      render: (val: string) => (
        <Text strong className="text-xs text-[#163B40] block">
          {REFUND_REASON_LABELS[val] || val}
        </Text>
      ),
    },
    {
      title: "Số tiền cần hoàn",
      key: "amount",
      width: 140,
      align: "right" as const,
      render: (_: any, record: RefundCaseItem) => {
        const amt = record.approvedAmount || record.eligibleAmount;
        return (
          <Text strong className="text-xs text-[#0F766E] tabular-nums whitespace-nowrap block text-right">
            {formatVND(amt)}
          </Text>
        );
      },
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      width: 175,
      render: (st: RefundStatus) => (
        <AdminStatusBadge
          label={REFUND_STATUS_LABELS[st] || st}
          type={getRefundBadgeType(st)}
        />
      ),
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 110,
      align: "center" as const,
      render: (_: any, record: RefundCaseItem) => (
        <button
          type="button"
          onClick={() => setViewingCase(record)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0F766E] bg-[#E5F5F1] hover:bg-[#0D9488] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
        >
          <EyeOutlined className="text-[11px]" />
          <span>Chi tiết</span>
        </button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<AuditOutlined />}
        title="Quản lý hoàn tiền"
        crumb="Quản lý hoàn tiền"
        description="Theo dõi, xem xét và xử lý các hồ sơ hoàn tiền học phí và tài trợ."
        extra={
          <Button
            icon={<ReloadOutlined spin={isFetching} />}
            onClick={() => refetch()}
            loading={isLoading}
            className="rounded-xl"
          >
            Làm mới
          </Button>
        }
      />

      <Tabs
        defaultActiveKey="refunds"
        items={[
          {
            key: "refunds",
            label: "Hồ sơ hoàn tiền",
            children: (
              <div className="space-y-5">
                <ScheduleRefundPanel admin openCase={(id) => openScheduleCase.mutate(id)} />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <AdminKpiCard
                    title="Chờ xem xét"
                    value={needsReviewCount}
                    icon={<ClockCircleOutlined />}
                    variant="amber"
                  />
                  <AdminKpiCard
                    title="Chờ chuyển tiền"
                    value={pendingTransferCount}
                    icon={<BankOutlined />}
                    variant="teal"
                    detail={`Tổng tiền chờ hoàn: ${formatVND(totalPending)}`}
                  />
                  <AdminKpiCard
                    title="Chờ xác minh hoàn tiền"
                    value={awaitingVerificationCount}
                    icon={<SafetyCertificateOutlined />}
                    variant="sky"
                    detail={`Cần xử lý lại: ${count("TRANSFER_FAILED")}`}
                  />
                  <AdminKpiCard
                    title="Đã hoàn tất"
                    value={completedCount}
                    icon={<CheckCircleOutlined />}
                    variant="mint"
                  />
                </div>

                <AdminTableCard>
                  <AdminFilterBar
                    title="Bộ lọc hồ sơ hoàn tiền"
                    gridClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-[240px_minmax(0,1fr)_auto]"
                    hasFilter={status !== "ALL" || Boolean(search)}
                    onReset={() => {
                      setStatus("ALL");
                      setSearch("");
                      setPage(1);
                    }}
                    summary={
                      <>
                        Tổng số <span className="font-semibold text-[#0F766E]">{total}</span> hồ sơ hoàn tiền
                      </>
                    }
                  >
                    <AdminFilterField label="Trạng thái">
                      <Select
                        value={status}
                        onChange={(val) => {
                          setStatus(val);
                          setPage(1);
                        }}
                        className="w-full rounded-xl"
                      >
                        <Select.Option value="ALL">Tất cả trạng thái</Select.Option>
                        <Select.Option value="NEEDS_REVIEW">Chờ xem xét</Select.Option>
                        <Select.Option value="IN_REVIEW">Đang xem xét</Select.Option>
                        <Select.Option value="APPROVED">Chờ chuyển tiền</Select.Option>
                        <Select.Option value="PENDING_BANK_TRANSFER">Chờ nhận xử lý chuyển khoản</Select.Option>
                        <Select.Option value="TRANSFER_IN_PROGRESS">Đang thực hiện chuyển khoản</Select.Option>
                        <Select.Option value="TRANSFER_FAILED">Chuyển khoản cần xử lý lại</Select.Option>
                        <Select.Option value="AWAITING_BANK_VERIFICATION">Chờ xác minh hoàn tiền</Select.Option>
                        <Select.Option value="COMPLETED">Đã hoàn tất</Select.Option>
                        <Select.Option value="REJECTED">Từ chối</Select.Option>
                      </Select>
                    </AdminFilterField>

                    <AdminFilterField label="Tìm kiếm">
                      <Input.Search
                        placeholder="Tìm theo mã hồ sơ, người nhận, số tài khoản..."
                        prefix={<SearchOutlined className="text-[#64748B]" />}
                        allowClear
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          if (!e.target.value) setPage(1);
                        }}
                        onSearch={(val) => {
                          setSearch(val);
                          setPage(1);
                        }}
                        className="w-full rounded-xl"
                      />
                    </AdminFilterField>
                  </AdminFilterBar>

                  <div className="overflow-x-auto">
                    <Table
                      dataSource={cases}
                      columns={columns}
                      rowKey="_id"
                      loading={isLoading}
                      scroll={{ x: 840 }}
                      pagination={{
                        current: page,
                        pageSize: 15,
                        total,
                        onChange: (p) => setPage(p),
                        showTotal: (tot) => `Tổng cộng ${tot} hồ sơ hoàn tiền`,
                        className: "px-5 pb-4",
                      }}
                    />
                  </div>
                </AdminTableCard>
              </div>
            ),
          },
          {
            key: "transfers",
            label: "Giám sát chuyển lớp & Hủy 48h",
            children: (
              <AdminTransferMonitoringPanel
                openRefundCase={(id) => openScheduleCase.mutate(id)}
              />
            ),
          },
        ]}
      />

      {/* Redesigned Refund Detail Modal */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-[#0F766E]">
            <AuditOutlined className="text-lg" />
            <span className="font-bold">Chi tiết yêu cầu hoàn tiền #{viewingCase?.caseNumber}</span>
          </div>
        }
        open={Boolean(viewingCase)}
        onCancel={() => setViewingCase(null)}
        footer={[
          <Button key="close" onClick={() => setViewingCase(null)}>
            Đóng
          </Button>,
          viewingCase && ((!viewingCase.originKey || viewingCase.sourceAccountRequired) && canReview || viewingCase.status === "WAITING_SOURCE_ACCOUNT") && (
            <Button
              key="reject"
              danger
              icon={<CloseCircleOutlined />}
              onClick={() => {
                setRejecting(viewingCase);
              }}
            >
              Từ chối
            </Button>
          ),
          viewingCase && canReview && (!(viewingTuition || viewingCase.sourceAccountRequired) || viewingCase.sourceAccountVerifiedAt) && (
            <Button
              key="approve"
              type="primary"
              className="bg-[#0D9488] hover:bg-[#0F766E] border-none"
              icon={<CheckCircleOutlined />}
              onClick={() => {
                setApproving(viewingCase);
                setApprovedAmount(parseAmountValue(viewingCase.eligibleAmount));
                setApproveNote("");
                setBeneficiary({ bankName: "", accountNumber: "", accountHolderName: "" });
              }}
            >
              Duyệt hoàn tiền
            </Button>
          ),
          viewingCase && (viewingTuition || viewingCase.sourceAccountRequired) && !viewingCase.sourceAccountVerifiedAt && (canReview ||
            ["WAITING_SOURCE_ACCOUNT", "APPROVED", "PENDING_BANK_TRANSFER"].includes(viewingCase.status)) && (
            <Button key="reconcile-source" loading={reconcileSource.isPending}
              onClick={() => reconcileSource.mutate(viewingCase._id)}>Tra cứu tài khoản giao dịch gốc</Button>
          ),
          managedTransfer && viewingCase?.status === "PENDING_BANK_TRANSFER" && (!viewingTuition || viewingCase.sourceAccountVerifiedAt) && (
            <Button key="start-transfer" type="primary" loading={policyAction.isPending}
              onClick={() => policyAction.mutate({ id: viewingCase._id, action: "START" })}>Nhận xử lý chuyển khoản</Button>
          ),
          managedTransfer && viewingCase && (viewingCase.status === "TRANSFER_FAILED" ||
            (viewingCase.status === "TRANSFER_IN_PROGRESS" && viewingCase.transferStartedBy === userId)) && (
            <Button key="transfer-decision" danger onClick={() => {
              setTransferNote("");
              setTransferReference("");
              setTransferAttempt(viewingCase.transferAttemptId);
              setTransferDecision(viewingCase.status === "TRANSFER_FAILED" ? "RETRY" : "CONFIRMED_NOT_SENT");
            }}>{viewingCase.status === "TRANSFER_FAILED" ? "Xác nhận xử lý lại" : "Ghi nhận chưa chuyển được"}</Button>
          ),
          ((!managedTransfer && !viewingTuition && (viewingCase?.status === "APPROVED" || viewingCase?.status === "PENDING_BANK_TRANSFER")) ||
            (viewingCase?.status === "TRANSFER_IN_PROGRESS" && viewingCase.transferStartedBy === userId)) && (
            <Button
              key="proof"
              type="primary"
              style={{ backgroundColor: "#f59e0b", borderColor: "#f59e0b" }}
              icon={<UploadOutlined />}
              onClick={() => {
                setSubmittingProof(viewingCase);
                setBankReference("");
                setProofFile(null);
              }}
            >
              Nộp chứng từ chuyển tiền
            </Button>
          ),
          viewingCase?.status === "AWAITING_BANK_VERIFICATION" && (
            <Button
              key="verify"
              type="primary"
              style={{ backgroundColor: "#0D9488", borderColor: "#0D9488" }}
              icon={<SafetyCertificateOutlined />}
              onClick={() => {
                setVerifying(viewingCase);
                setVerifyRef(viewingCase.bankTransferProof?.referenceNumber || "");
              }}
            >
              Xác minh hoàn tiền (kiểm soát 2 cấp)
            </Button>
          ),
        ]}
        width={720}
      >
        {viewingCase?.originKey && (
          <div className="mb-3 p-3.5 rounded-xl bg-[#F5FAF9] border border-[#D6E5E2] text-xs text-[#163B40] space-y-2">
            {viewingCase.relatedClassId?.className && <p className="m-0 font-semibold">Lớp {viewingCase.relatedClassId.className}</p>}
            {viewingCase.sourcePaymentId?.orderCode && <p className="m-0">Giao dịch gốc <span className="font-mono font-semibold">{viewingCase.sourcePaymentId.orderCode}</span></p>}
            {viewingCase.tuition && <p className="m-0">Thực thu {formatVND(viewingCase.tuition.paid)} · Đã hoàn {formatVND(viewingCase.tuition.refunded)} · Đang giữ {formatVND(viewingCase.tuition.reserved)} · Còn chưa phân bổ {formatVND(viewingCase.tuition.eligible)}</p>}
            {viewingCase.proofUrl && <Button size="small" className="rounded-lg" href={viewingCase.proofUrl} target="_blank" rel="noopener noreferrer">Mở minh chứng chuyển khoản</Button>}
            {viewingCase.sourceAccountReference && <p className="m-0">Tham chiếu khoản chuyển gốc <strong>{viewingCase.sourceAccountReference}</strong></p>}
            {viewingCase.transferAttemptId && <p className="m-0">Mã lượt chi <strong>{viewingCase.transferAttemptId}</strong></p>}
            {viewingCase.sendFailureReference && <p className="m-0">Tham chiếu tra soát chi <strong>{viewingCase.sendFailureReference}</strong></p>}
            {viewingCase.sendFailureNote && <Alert type="warning" showIcon title="Căn cứ giao dịch chưa chuyển được" description={viewingCase.sendFailureNote} />}
          </div>
        )}
        {viewingCase && (
          <Space orientation="vertical" size="middle" style={{ width: "100%", marginTop: 8 }}>
            {/* PHẦN 1 — TỔNG QUAN */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#F0FDFA] border border-[#CCFBF1]">
              <div>
                <span className="text-xs text-slate-500 block">Số tiền cần hoàn:</span>
                <span className="text-lg font-bold text-[#0F766E]">
                  {formatVND(viewingCase.approvedAmount || viewingCase.eligibleAmount)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 block mb-1">Trạng thái hồ sơ:</span>
                <AdminStatusBadge
                  label={REFUND_STATUS_LABELS[viewingCase.status] || viewingCase.status}
                  type={getRefundBadgeType(viewingCase.status)}
                />
              </div>
            </div>

            {/* PHẦN 2 — THÔNG TIN GIAO DỊCH GỐC */}
            <div className="p-4 rounded-xl border border-[#D6E5E2] bg-white">
              <div className="flex items-center gap-2 mb-2 text-[#0F766E] font-bold text-xs uppercase">
                <TransactionOutlined /> Thông tin giao dịch gốc
              </div>
              <Descriptions size="small" column={2} bordered>
                <Descriptions.Item label="Mã đơn thanh toán">
                  <Text strong copyable className="font-mono text-[#0F766E]">
                    {typeof viewingCase.sourcePaymentId === "object"
                      ? viewingCase.sourcePaymentId?.orderCode || viewingCase.sourcePaymentId?._id
                      : viewingCase.sourcePaymentId || "—"}
                  </Text>
                </Descriptions.Item>
                <Descriptions.Item label="Số tiền thực nhận">
                  <Text strong className="text-emerald-700">
                    {formatVND(
                      typeof viewingCase.sourcePaymentId === "object" && viewingCase.sourcePaymentId?.amount
                        ? viewingCase.sourcePaymentId.amount
                        : viewingCase.originalAmount
                    )}
                  </Text>
                </Descriptions.Item>
                <Descriptions.Item label="Loại giao dịch">
                  {viewingCase.purpose === "TUITION" ? "Học phí lớp học" : "Tài trợ học bổng"}
                </Descriptions.Item>
                <Descriptions.Item label="Ngày thanh toán">
                  {new Date(
                    (typeof viewingCase.sourcePaymentId === "object" && viewingCase.sourcePaymentId?.createdAt) ||
                      viewingCase.createdAt
                  ).toLocaleString("vi-VN")}
                </Descriptions.Item>
                <Descriptions.Item label="Lớp học liên quan" span={2}>
                  {typeof viewingCase.relatedClassId === "object" && viewingCase.relatedClassId?.title ? (
                    <Text strong>{viewingCase.relatedClassId.title} ({viewingCase.relatedClassId.code})</Text>
                  ) : (
                    <Text type="secondary">Thanh toán học phí khóa học</Text>
                  )}
                </Descriptions.Item>
              </Descriptions>
            </div>

            {/* PHẦN 3 — NGƯỜI NHẬN HOÀN TIỀN */}
            <div className="p-4 rounded-xl border border-[#D6E5E2] bg-white">
              <div className="flex items-center gap-2 mb-2 text-[#0F766E] font-bold text-xs uppercase">
                <BankOutlined /> Người nhận hoàn tiền
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block mb-0.5">Họ tên người nhận:</span>
                  <span className="font-bold uppercase text-slate-800">
                    {viewingCase.beneficiaryBankAccount?.accountHolderName ||
                      (typeof viewingCase.recipientUserId === "object" && viewingCase.recipientUserId?.fullName) ||
                      "Chưa xác minh"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">Ngân hàng thụ hưởng:</span>
                  <span className="font-semibold text-slate-800">
                    {viewingCase.beneficiaryBankAccount?.bankName || "Chưa có"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">Số tài khoản:</span>
                  <span className="font-mono font-bold text-[#0D9488]">
                    {viewingCase.sourceAccountVerifiedAt && viewingCase.status === "TRANSFER_IN_PROGRESS" && viewingCase.transferStartedBy === userId
                      ? viewingCase.beneficiaryBankAccount?.accountNumber : maskAccountNumber(viewingCase.beneficiaryBankAccount?.accountNumber)}
                  </span>
                </div>
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">Trạng thái xác minh tài khoản:</span>
                <Tag color={viewingCase.beneficiaryBankAccount?.accountNumber ? "success" : "warning"} className="m-0 text-[11px]">
                  {viewingCase.beneficiaryBankAccount?.accountNumber ? "Đã xác minh tài khoản nhận" : "Chưa xác minh"}
                </Tag>
              </div>
            </div>

            {/* PHẦN 4 — KẾT QUẢ KIỂM TRA (TÀI CHÍNH) */}
            <div className="p-4 rounded-xl border border-[#D6E5E2] bg-white">
              <div className="flex items-center gap-2 mb-2 text-[#0F766E] font-bold text-xs uppercase">
                <FileProtectOutlined /> Kết quả kiểm tra điều kiện hoàn tiền
              </div>
              <Descriptions size="small" column={2} bordered>
                <Descriptions.Item label="Số tiền đề nghị hoàn">
                  {formatVND(viewingCase.originalAmount)}
                </Descriptions.Item>
                <Descriptions.Item label="Số tiền đủ điều kiện">
                  <Text strong style={{ color: "#d97706" }}>
                    {formatVND(viewingCase.eligibleAmount)}
                  </Text>
                </Descriptions.Item>
                <Descriptions.Item label="Số tiền đã phê duyệt">
                  {viewingCase.approvedAmount ? (
                    <Text strong style={{ color: "#059669" }}>
                      {formatVND(viewingCase.approvedAmount)}
                    </Text>
                  ) : (
                    <Text type="secondary">Chưa phê duyệt</Text>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="Số tiền đã thực hoàn">
                  {viewingCase.status === "COMPLETED" ? (
                    <Text strong className="text-emerald-700">
                      {formatVND(viewingCase.approvedAmount || viewingCase.eligibleAmount)}
                    </Text>
                  ) : (
                    <Text type="secondary">Chưa giải ngân</Text>
                  )}
                </Descriptions.Item>
              </Descriptions>

              {parseAmountValue(viewingCase.eligibleAmount) <= 0 && (
                <Alert
                  type="warning"
                  showIcon
                  className="mt-3 text-xs"
                  title="Không đủ điều kiện hoàn tiền mặt"
                  description="Khoản thanh toán này đã được hoàn tất hoặc là suất học bổng toàn phần (chỉ hoàn nguyên hạn mức về quỹ, không hoàn tiền mặt cho học sinh)."
                />
              )}
            </div>

            {/* Lý do hoàn tiền */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <span className="text-xs font-bold text-slate-700 uppercase block mb-1">Lý do hoàn tiền:</span>
              <p className="text-xs text-slate-800 font-semibold mb-1">
                {REFUND_REASON_LABELS[viewingCase.reason] || viewingCase.reason}
              </p>
              {viewingCase.reasonDetails && (
                <Paragraph className="text-xs text-slate-600 m-0 bg-white p-2 rounded border border-slate-200">
                  {viewingCase.reasonDetails}
                </Paragraph>
              )}
            </div>

            {/* Chứng từ chuyển khoản ngân hàng nếu có */}
            {viewingCase.bankTransferProof && viewingCase.bankTransferProof.bankReference && (
              <div className="p-3.5 rounded-xl border border-[#D6E5E2] bg-[#F0F8F6]/70">
                <span className="text-xs font-bold text-[#0F766E] uppercase block mb-2">Chứng từ chuyển khoản ngân hàng:</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 block">Mã tham chiếu ngân hàng:</span>
                    <span className="font-mono font-bold text-[#163B40]">{viewingCase.bankTransferProof.bankReference}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Ghi chú đối chiếu:</span>
                    <span className="text-slate-700">{viewingCase.bankTransferProof.notes || "Không có ghi chú"}</span>
                  </div>
                </div>
              </div>
            )}

            {/* PHẦN 5 — LỊCH SỬ XỬ LÝ (TIMELINE TIẾNG VIỆT) */}
            {viewingCase.auditLogs && viewingCase.auditLogs.length > 0 && (
              <div className="p-4 rounded-xl border border-[#D6E5E2] bg-white">
                <span className="text-xs font-bold text-slate-700 uppercase block mb-3">Lịch sử xử lý hồ sơ:</span>
                <Timeline
                  items={viewingCase.auditLogs.map((log: any) => ({
                    content: (
                      <div className="text-xs">
                        <span className="font-bold text-slate-800">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </span>
                        <span className="text-slate-400 ml-2">
                          ({log.actorRole === "ADMIN" ? "Quản trị viên" : log.actorRole === "STUDENT" ? "Học viên" : "Hệ thống"})
                        </span>
                        {log.note && <p className="text-slate-600 m-0 mt-0.5">{log.note}</p>}
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          {log.timestamp ? new Date(log.timestamp).toLocaleString("vi-VN") : ""}
                        </span>
                      </div>
                    ),
                  }))}
                />
              </div>
            )}
          </Space>
        )}
      </Modal>

      {/* Sub-modal: Approve Refund */}
      <Modal
        title={`Phê duyệt hồ sơ #${approving?.caseNumber}`}
        open={Boolean(approving)}
        onCancel={() => setApproving(null)}
        onOk={() => {
          if (!approving) return;
          approveMutation.mutate({
            id: approving._id,
            amount: approvedAmount || undefined,
            note: approveNote,
            bank: approving.purpose === "TUITION" || approving.beneficiaryBankAccount?.accountNumber ? undefined : beneficiary,
            version: approving.beneficiaryUpdatedAt,
          });
        }}
        confirmLoading={approveMutation.isPending}
        okButtonProps={{ disabled: approving?.purpose === "TUITION" ? !approving?.sourceAccountVerifiedAt : !approving?.beneficiaryBankAccount?.accountNumber &&
          (Boolean(approving?.parentConfirmation) || Object.values(beneficiary).some((field) => !field.trim())) }}
        okText="Xác nhận phê duyệt"
        cancelText="Hủy"
      >
        <Space orientation="vertical" size="middle" style={{ width: "100%", marginTop: 12 }}>
          <Alert
            type="warning"
            showIcon
            title="Số tiền hoàn duyệt tối đa"
            description={`Số tiền đủ điều kiện tối đa: ${formatVND(approving?.eligibleAmount)}. Không được duyệt vượt quá số tiền này.`}
          />
          <div>
            <Text strong>Số tiền duyệt hoàn (VND):</Text>
            <InputNumber
              style={{ width: "100%", marginTop: 6 }}
              value={approvedAmount}
              onChange={(val) => setApprovedAmount(val)}
              min={1000}
              max={parseAmountValue(approving?.eligibleAmount)}
              readOnly={Boolean(approving?.originKey && !approving.studentRequested)}
              formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
              parser={(value) => (value ? Number(value.replace(/\$\s?|(,*)/g, "")) : 0)}
            />
          </div>
          <div>
            <Text strong>Ghi chú phê duyệt:</Text>
            <Input.TextArea
              rows={3}
              placeholder="Lý do hoặc điều kiện phê duyệt..."
              value={approveNote}
              onChange={(e) => setApproveNote(e.target.value)}
              style={{ marginTop: 6 }}
            />
          </div>
          {approving?.parentConfirmation && !approving.beneficiaryBankAccount?.accountNumber &&
            <Alert type="warning" showIcon title="Chờ phụ huynh đã xác minh cung cấp tài khoản nhận tiền." />}
          {approving?.purpose !== "TUITION" && !approving?.parentConfirmation && !approving?.beneficiaryBankAccount?.accountNumber && (
            <div className="space-y-2">
              <Text strong>Tài khoản nhận hoàn tiền đã xác minh với học viên</Text>
              <Input aria-label="Ngân hàng nhận tiền" placeholder="Ngân hàng" value={beneficiary.bankName}
                onChange={(event) => setBeneficiary({ ...beneficiary, bankName: event.target.value })} />
              <Input aria-label="Số tài khoản nhận tiền" placeholder="Số tài khoản" value={beneficiary.accountNumber}
                onChange={(event) => setBeneficiary({ ...beneficiary, accountNumber: event.target.value })} />
              <Input aria-label="Tên chủ tài khoản nhận tiền" placeholder="Tên chủ tài khoản" value={beneficiary.accountHolderName}
                onChange={(event) => setBeneficiary({ ...beneficiary, accountHolderName: event.target.value })} />
            </div>
          )}
        </Space>
      </Modal>

      {/* Sub-modal: Reject Refund */}
      <Modal
        title={`Từ chối hồ sơ #${rejecting?.caseNumber}`}
        open={Boolean(rejecting)}
        onCancel={() => setRejecting(null)}
        onOk={() => {
          if (!rejecting || !rejectNote.trim()) {
            message.warning("Vui lòng nhập lý do từ chối");
            return;
          }
          rejectMutation.mutate({
            id: rejecting._id,
            rejectionNote: rejectNote,
          });
        }}
        confirmLoading={rejectMutation.isPending}
        okText="Xác nhận từ chối"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
      >
        <Space orientation="vertical" size="middle" style={{ width: "100%", marginTop: 12 }}>
          <Text strong>Lý do từ chối (Bắt buộc):</Text>
          <Input.TextArea
            rows={4}
            placeholder="Nêu rõ lý do không đủ điều kiện hoàn phí..."
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
          />
        </Space>
      </Modal>

      {/* Sub-modal: Submit Bank Transfer Proof */}
      <Modal
        title={`Nộp chứng từ chuyển khoản #${submittingProof?.caseNumber}`}
        open={Boolean(submittingProof)}
        onCancel={() => setSubmittingProof(null)}
        onOk={() => {
          if (!submittingProof || !bankReference.trim()) {
            message.warning("Vui lòng nhập mã tham chiếu giao dịch ngân hàng");
            return;
          }
          if (submittingProof.originKey && !proofFile) {
            message.warning("Vui lòng chọn minh chứng chuyển khoản.");
            return;
          }
          submitProofMutation.mutate({
            id: submittingProof._id,
            ref: bankReference.trim(),
            image: proofImage,
            notes: proofNotes,
            file: proofFile,
            attempt: submittingProof.transferAttemptId,
          });
        }}
        confirmLoading={submitProofMutation.isPending}
        okText="Nộp chứng từ"
        cancelText="Hủy"
      >
        <Space orientation="vertical" size="middle" style={{ width: "100%", marginTop: 12 }}>
          <Alert
            type="info"
            title={`Tài khoản nhận: ${submittingProof?.beneficiaryBankAccount?.bankName} - ${submittingProof?.beneficiaryBankAccount?.accountNumber} (${submittingProof?.beneficiaryBankAccount?.accountHolderName})`}
            description={`Số tiền cần chuyển: ${formatVND(submittingProof?.approvedAmount || submittingProof?.eligibleAmount)}`}
          />
          <div>
            <Text strong>Mã giao dịch ngân hàng (bắt buộc):</Text>
            <Input
              placeholder="VD: FT2611100098234"
              value={bankReference}
              onChange={(e) => setBankReference(e.target.value)}
              style={{ marginTop: 6 }}
            />
          </div>
          {submittingProof?.originKey ? <div>
            <label htmlFor="refund-proof-file" className="block font-semibold">Minh chứng chuyển khoản</label>
            <Input id="refund-proof-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={(event) => setProofFile(event.target.files?.[0] ?? null)} />
          </div> : <div>
            <Text strong>Đường dẫn hình ảnh chứng từ / Ủy nhiệm chi (Tùy chọn):</Text>
            <Input
              placeholder="https://... hoặc khóa lưu trữ chứng từ"
              value={proofImage}
              onChange={(e) => setProofImage(e.target.value)}
              style={{ marginTop: 6 }}
            />
          </div>}
          <div>
            <Text strong>Ghi chú kiểm toán:</Text>
            <Input.TextArea
              rows={2}
              placeholder="Ghi chú nội bộ..."
              value={proofNotes}
              onChange={(e) => setProofNotes(e.target.value)}
              style={{ marginTop: 6 }}
            />
          </div>
        </Space>
      </Modal>

      {/* Sub-modal: Four-Eyes Independent Verification */}
      <Modal
        title={`Xác minh độc lập #${verifying?.caseNumber}`}
        open={Boolean(verifying)}
        onCancel={() => setVerifying(null)}
        onOk={() => {
          if (!verifying || !verifyRef.trim()) {
            message.warning("Vui lòng xác nhận mã giao dịch ngân hàng");
            return;
          }
          verifyMutation.mutate({
            id: verifying._id,
            ref: verifyRef.trim(),
          });
        }}
        confirmLoading={verifyMutation.isPending}
        okText="Xác nhận hoàn tất đối soát"
        cancelText="Hủy"
      >
        <Space orientation="vertical" size="middle" style={{ width: "100%", marginTop: 12 }}>
          <Alert
            type="success"
            showIcon
            title="Xác minh chứng từ ngân hàng đối chiếu"
            description="Là người kiểm tra độc lập thứ hai, bạn xác nhận đã kiểm tra đối chiếu sao kê tài khoản ngân hàng và tiền đã thực sự được chuyển vào tài khoản người thụ hưởng."
          />
          <div>
            <Text strong>Mã giao dịch ngân hàng xác nhận:</Text>
            <Input
              value={verifyRef}
              onChange={(e) => setVerifyRef(e.target.value)}
              style={{ marginTop: 6 }}
            />
          </div>
        </Space>
      </Modal>
      <Modal open={transferDecision !== null} title={transferDecision === "RETRY" ? "Xác nhận xử lý lại" : "Ghi nhận chưa chuyển được"}
        onCancel={() => setTransferDecision(null)} confirmLoading={policyAction.isPending}
        okButtonProps={{ disabled: !transferNote.trim() || Boolean(viewingCase?.sourceAccountRequired && !transferReference.trim()) }} okText="Xác nhận"
        onOk={async () => {
          if (!viewingCase || !transferDecision) return;
          await policyAction.mutateAsync({ id: viewingCase._id, action: transferDecision, note: transferNote, reference: transferReference, attempt: transferAttempt });
          setTransferDecision(null);
        }}>
        <Alert type="warning" showIcon title="Chỉ xác nhận sau khi đối chiếu giao dịch trước đó và có căn cứ tiền chưa được chuyển." />
        {viewingCase?.sourceAccountRequired && <Input className="mt-3" aria-label="Tham chiếu tra soát lệnh chi cũ"
          placeholder="Tham chiếu tra soát lệnh chi cũ" maxLength={120} value={transferReference} onChange={(event) => setTransferReference(event.target.value)} />}
        <Input.TextArea className="mt-3" value={transferNote} onChange={(event) => setTransferNote(event.target.value)}
          maxLength={1000} placeholder="Căn cứ đối soát" aria-label="Căn cứ đối soát" />
      </Modal>
    </div>
  );
}
