import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App as AntdApp,
  Button,
  Form,
  Image,
  Input,
  Modal,
  Radio,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Alert,
  Upload,
} from "antd";
import {
  BankOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  EyeOutlined,
  FileDoneOutlined,
  SyncOutlined,
  SearchOutlined,
  TransactionOutlined,
  SafetyCertificateOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import {
  financeService,
  financeKeys,
  type Payout,
  type PayoutStatus,
} from "../../../services/finance.service";
import {
  formatVND,
  ADMIN_PAYOUT_STATUS_LABELS,
} from "../../../types/payment";
import { maskBankAccountNumber } from "../../../utils/maskBankAccount";
import { teacherBankAccountService } from "../../../services/teacherBankAccount.service";
import AdminPageHero from "../../../components/admin/AdminPageHero";
import { AdminTableCard } from "../../../components/admin/AdminFilterBar";
import AdminStatusBadge from "../../../components/admin/AdminStatusBadge";
import AdminBankAccountsTab from "./AdminBankAccountsTab";
import PayoutDetailModal from "../../teacher/revenue/PayoutDetailModal";

const ALLOWED_PROOF_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const MAX_PROOF_BYTES = 10 * 1024 * 1024;


export default function AdminPayoutsPage() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // Tab state synced with URL query param ?tab=requests | ?tab=bank-accounts
  const currentTab = searchParams.get("tab") === "bank-accounts" ? "bank-accounts" : "requests";

  const handleTabChange = (key: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (key === "bank-accounts") {
          next.set("tab", "bank-accounts");
        } else {
          next.delete("tab");
        }
        return next;
      },
      { replace: true }
    );
  };

  // Tab 1 (Payouts) states
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearch, setActiveSearch] = useState("");

  // Rejection modal state
  const [rejecting, setRejecting] = useState<Payout | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  // Approval modal/confirm state
  const [approving, setApproving] = useState<Payout | null>(null);
  const [approvalNote, setApprovalNote] = useState("");

  // Completion modal state (requires bank transfer proof image upload)
  const [completing, setCompleting] = useState<Payout | null>(null);
  const [viewingPayout, setViewingPayout] = useState<Payout | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [completeForm] = Form.useForm<{
    bankReference: string;
    note?: string;
  }>();

  const clearProofSelection = () => {
    if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    setProofFile(null);
    setProofPreviewUrl(null);
  };

  // Query for Tab 1 (Payouts)
  const { data, isLoading } = useQuery({
    queryKey: financeKeys.adminPayouts(page, status, activeSearch),
    queryFn: () => financeService.getAdminPayouts(page, status, activeSearch),
  });

  // Query count of pending review bank accounts for Tab 2 badge
  const { data: pendingBankData } = useQuery({
    queryKey: ["admin-teacher-bank-accounts", "PENDING_REVIEW_COUNT"],
    queryFn: () => teacherBankAccountService.adminList("PENDING_REVIEW", 1, 1),
  });
  const pendingBankCount = pendingBankData?.total ?? 0;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: financeKeys.all });
    queryClient.invalidateQueries({ queryKey: ["admin-teacher-bank-accounts"] });
  };

  const handleSearch = () => {
    setActiveSearch(searchQuery.trim());
    setPage(1);
  };

  const handleResetSearch = () => {
    setSearchQuery("");
    setActiveSearch("");
    setPage(1);
  };

  const approveMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      financeService.approvePayout(id, note),
    onSuccess: () => {
      message.success("Đã phê duyệt yêu cầu rút tiền và chuyển sang trạng thái Chờ chuyển tiền.");
      setApproving(null);
      setApprovalNote("");
      refresh();
    },
    onError: (err: any) => message.error(err?.message || "Không thể phê duyệt."),
  });

  const completeMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
      file,
    }: {
      id: string;
      payload: { bankReference: string; note?: string };
      file: File;
    }) => {
      setUploadingProof(true);
      try {
        const uploaded = await financeService.uploadPayoutProof(file);
        return await financeService.completePayout(id, {
          bankReference: payload.bankReference,
          proofDocumentKey: uploaded.storageKey,
          note: payload.note,
        });
      } finally {
        setUploadingProof(false);
      }
    },
    onSuccess: () => {
      message.success("Đã xác nhận hoàn tất chuyển khoản và hạch toán chi trả thành công!");
      clearProofSelection();
      setCompleting(null);
      completeForm.resetFields();
      refresh();
    },
    onError: (err: any) => message.error(err?.message || "Không thể xác nhận chuyển khoản."),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      financeService.rejectPayout(id, note),
    onSuccess: () => {
      message.success("Đã từ chối yêu cầu rút tiền và hoàn trả số dư khả dụng cho giảng viên.");
      setRejecting(null);
      setRejectNote("");
      refresh();
    },
    onError: (err: any) => message.error(err?.message || "Không thể từ chối."),
  });

  const evaluateMutation = useMutation({
    mutationFn: () => financeService.evaluateSettlements(),
    onSuccess: ({ evaluatedCount, availableCount, failedCount }) => {
      const summary = `Đã quét ${evaluatedCount} khoản thù lao. ${availableCount} khoản đang khả dụng.`;
      if (failedCount) {
        message.warning(`${summary} ${failedCount} khoản gặp lỗi khi quét.`);
      } else {
        message.success(summary);
      }
      refresh();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi quét quyết toán."),
  });

  const getPayoutBadgeType = (s: PayoutStatus) => {
    if (s === "COMPLETED") return "success";
    if (s === "REJECTED" || s === "FAILED") return "error";
    if (s === "PENDING") return "warning";
    return "teal";
  };

  const tabItems = [
    {
      key: "requests",
      label: (
        <span className="flex items-center gap-2 font-semibold text-xs sm:text-sm">
          <TransactionOutlined className="text-[#0F766E]" />
          Yêu cầu rút tiền
        </span>
      ),
      children: (
        <div>
          <div className="p-4 sm:p-5 border-b border-[#E6F0EE] bg-white">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="overflow-x-auto pb-1 xl:pb-0">
                <Radio.Group
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                  buttonStyle="solid"
                  className="inline-flex whitespace-nowrap"
                >
                  <Radio.Button value="PENDING" className="text-xs sm:text-sm">
                    Chờ phê duyệt
                  </Radio.Button>
                  <Radio.Button value="AWAITING_TRANSFER" className="text-xs sm:text-sm">
                    Chờ chuyển tiền
                  </Radio.Button>
                  <Radio.Button value="COMPLETED" className="text-xs sm:text-sm">
                    Đã chi trả
                  </Radio.Button>
                  <Radio.Button value="REJECTED_FAILED" className="text-xs sm:text-sm">
                    Không thành công
                  </Radio.Button>
                  <Radio.Button value="ALL" className="text-xs sm:text-sm">
                    Tất cả
                  </Radio.Button>
                </Radio.Group>
              </div>

              <div className="flex items-center gap-2 w-full xl:w-auto xl:min-w-[360px]">
                <Input
                  placeholder="Tìm theo tên giáo viên, email, mã GD..."
                  prefix={<SearchOutlined className="text-[#64748B]" />}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onPressEnter={handleSearch}
                  allowClear
                  className="rounded-xl flex-1"
                />
                <Button
                  type="primary"
                  onClick={handleSearch}
                  className="rounded-xl shrink-0"
                >
                  Tìm kiếm
                </Button>
                {activeSearch && (
                  <Button onClick={handleResetSearch} className="rounded-xl shrink-0">
                    Đặt lại
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-3 text-xs text-[#64748B]">
              Hiển thị <span className="font-semibold text-[#163B40]">{data?.items?.length || 0}</span> trên tổng số{" "}
              <span className="font-semibold text-[#0F766E]">{data?.total || 0}</span> yêu cầu rút tiền
            </div>
          </div>

          <div className="overflow-x-auto">
            <Table<Payout>
              rowKey="id"
              loading={isLoading}
              dataSource={data?.items || []}
              scroll={{ x: 960 }}
              pagination={{
                current: page,
                total: data?.total || 0,
                pageSize: 20,
                onChange: setPage,
                showSizeChanger: false,
                className: "px-5 pb-4",
              }}
              locale={{ emptyText: "Không có yêu cầu rút tiền nào." }}
              columns={[
                {
                  title: "Giáo viên",
                  key: "teacher",
                  render: (_, p) => (
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[#163B40] text-xs sm:text-sm">
                          {p.teacherName || "—"}
                        </span>
                        {p.isTestData && (
                          <AdminStatusBadge label="Thử nghiệm" type="warning" />
                        )}
                        {p.demoBypassActive && !p.isTestData && (
                          <AdminStatusBadge label="Demo bảo vệ" type="teal" />
                        )}
                      </div>
                      <div className="text-xs text-[#64748B]">{p.teacherEmail}</div>
                    </div>
                  ),
                },
                {
                  title: "Số tiền",
                  dataIndex: "amount",
                  align: "right",
                  render: (v: string) => (
                    <span className="font-bold text-[#163B40] tabular-nums text-xs sm:text-sm whitespace-nowrap">
                      {formatVND(Number(v))}
                    </span>
                  ),
                },
                {
                  title: "Tài khoản nhận",
                  dataIndex: "bankAccountSnapshot",
                  render: (b: Payout["bankAccountSnapshot"]) => (
                    <div className="text-xs">
                      <div className="font-medium text-[#163B40]">{b?.bankName || "—"}</div>
                      <div className="tabular-nums text-[#64748B]">
                        {maskBankAccountNumber(b?.accountNumber)}
                      </div>
                      {b?.accountHolderName && (
                        <div className="text-[11px] text-[#94A3B8] uppercase">
                          {b.accountHolderName}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  title: "Thời gian",
                  key: "timing",
                  render: (_, p) => (
                    <div className="text-xs text-[#64748B] space-y-0.5 whitespace-nowrap">
                      <div>Yêu cầu: {new Date(p.requestedAt).toLocaleDateString("vi-VN")}</div>
                      {p.scheduledAt && (
                        <div className="text-[#0F766E] font-medium">
                          Lịch chi: {new Date(p.scheduledAt).toLocaleDateString("vi-VN")}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  title: "Trạng thái",
                  dataIndex: "status",
                  align: "center",
                  render: (s: PayoutStatus) => (
                    <AdminStatusBadge
                      label={ADMIN_PAYOUT_STATUS_LABELS[s] || s}
                      type={getPayoutBadgeType(s)}
                    />
                  ),
                },
                {
                  title: "Chứng từ ngân hàng",
                  key: "proof",
                  render: (_, p) =>
                    p.bankTransferProof?.bankReference ? (
                      <Tooltip
                        title={`Mã GD: ${p.bankTransferProof.bankReference} | Ngày: ${
                          p.bankTransferProof.paidAt
                            ? new Date(p.bankTransferProof.paidAt).toLocaleDateString("vi-VN")
                            : "—"
                        }`}
                      >
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F5FAF9] border border-[#D6E5E2] text-xs font-medium text-[#0F766E] tabular-nums cursor-pointer whitespace-nowrap">
                          <FileDoneOutlined />
                          {p.bankTransferProof.bankReference}
                        </span>
                      </Tooltip>
                    ) : (
                      <span className="text-xs text-[#94A3B8]">—</span>
                    ),
                },
                {
                  title: "Thao tác",
                  key: "actions",
                  align: "right",
                  render: (_, p) => {
                    const canApprove = p.status === "PENDING";
                    const canComplete = [
                      "APPROVED",
                      "SCHEDULED",
                      "PROCESSING",
                      "PENDING_BANK_TRANSFER",
                    ].includes(p.status);
                    // STRICT GUARD: Rejection is ONLY permitted when status is PENDING!
                    const canReject = p.status === "PENDING";

                    return (
                      <Space size="small">
                        {canApprove && (
                          <Button
                            type="primary"
                            size="small"
                            icon={<CheckCircleOutlined />}
                            className="rounded-lg text-xs"
                            onClick={() => setApproving(p)}
                          >
                            Phê duyệt
                          </Button>
                        )}

                        {canComplete && (
                          <Button
                            type="primary"
                            size="small"
                            icon={<BankOutlined />}
                            className="!bg-emerald-600 hover:!bg-emerald-700 rounded-lg text-xs"
                            onClick={() => {
                              clearProofSelection();
                              setCompleting(p);
                              completeForm.resetFields();
                            }}
                          >
                            Xác nhận đã chuyển
                          </Button>
                        )}

                        {canReject && (
                          <Button
                            danger
                            size="small"
                            icon={<CloseCircleOutlined />}
                            className="rounded-lg text-xs"
                            onClick={() => {
                              setRejecting(p);
                              setRejectNote("");
                            }}
                          >
                            Từ chối
                          </Button>
                        )}

                        {!canApprove && !canComplete && !canReject && (
                          <Button
                            size="small"
                            icon={<EyeOutlined />}
                            className="rounded-lg text-xs"
                            onClick={() => setViewingPayout(p)}
                          >
                            Xem giao dịch
                          </Button>
                        )}
                      </Space>
                    );
                  },
                },
              ]}
            />
          </div>
        </div>
      ),
    },
    {
      key: "bank-accounts",
      label: (
        <span className="flex items-center gap-2 font-semibold text-xs sm:text-sm">
          <SafetyCertificateOutlined className="text-[#0F766E]" />
          Tài khoản nhận tiền
          {pendingBankCount > 0 && (
            <Tag color="gold" className="!ml-1 !mr-0 font-bold border-0 bg-amber-100 text-amber-800">
              {pendingBankCount}
            </Tag>
          )}
        </span>
      ),
      children: <AdminBankAccountsTab />,
    },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<BankOutlined />}
        title="Rút tiền giáo viên"
        crumb="Rút tiền giáo viên"
        description="Quản lý yêu cầu rút tiền, xác minh tài khoản nhận và theo dõi quá trình chi trả thù lao."
        extra={
          <Button
            icon={<SyncOutlined spin={evaluateMutation.isPending} />}
            onClick={() => evaluateMutation.mutate()}
            loading={evaluateMutation.isPending}
            className="rounded-xl"
          >
            Quét quyết toán
          </Button>
        }
      />

      <AdminTableCard>
        <Tabs
          activeKey={currentTab}
          onChange={handleTabChange}
          items={tabItems}
          className="admin-payout-tabs [&>.ant-tabs-nav]:px-5 [&>.ant-tabs-nav]:pt-2 [&>.ant-tabs-nav]:mb-0"
        />
      </AdminTableCard>

      {/* Primary Tabs closed inside AdminTableCard */}
      <Modal
        title="Phê duyệt yêu cầu rút tiền"
        open={Boolean(approving)}
        onCancel={() => setApproving(null)}
        onOk={() => {
          if (approving) {
            approveMutation.mutate({ id: approving.id, note: approvalNote });
          }
        }}
        confirmLoading={approveMutation.isPending}
        okText="Phê duyệt & Chuyển sang chờ chuyển tiền"
        cancelText="Hủy"
        okButtonProps={{ className: "!bg-[#0D9488] hover:!bg-[#0F766E]" }}
      >
        <p className="text-sm text-slate-600 mb-3">
          Phê duyệt yêu cầu rút số tiền <strong>{formatVND(Number(approving?.amount || 0))}</strong>{" "}
          của giáo viên <strong>{approving?.teacherName}</strong>. Lệnh sẽ chuyển sang trạng thái{" "}
          <strong>Chờ chuyển tiền</strong> và tự động lên lịch chi trả vào Thứ Sáu tới.
        </p>
        <Form layout="vertical">
          <Form.Item label="Ghi chú nội bộ (không bắt buộc)">
            <Input.TextArea
              rows={3}
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              placeholder="Ghi chú xét duyệt..."
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* Complete Bank Transfer Modal (Strict Proof Requirement) */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-emerald-700 font-semibold">
            <BankOutlined /> Xác nhận Đã chuyển khoản ngân hàng
          </div>
        }
        open={Boolean(completing)}
        onCancel={() => {
          if (completeMutation.isPending || uploadingProof) return;
          clearProofSelection();
          setCompleting(null);
        }}
        onOk={() => {
          if (completing?.isTestData) {
            message.error("Bản ghi thử nghiệm (TEST) không thể thực hiện xác nhận chi trả thật.");
            return;
          }
          if (!proofFile) {
            message.error("Vui lòng tải lên ảnh minh chứng chuyển khoản (JPG, PNG, WebP, tối đa 10MB).");
            return;
          }
          completeForm.submit();
        }}
        confirmLoading={completeMutation.isPending || uploadingProof}
        okText="Xác nhận hoàn tất chi trả"
        cancelText="Hủy"
        okButtonProps={{
          disabled: Boolean(completing?.isTestData) || !proofFile,
          className: "!bg-emerald-600 hover:!bg-emerald-700",
        }}
      >
        {completing?.isTestData && (
          <Alert
            type="warning"
            showIcon
            title="Cảnh báo: Bản ghi dữ liệu mẫu"
            description="Đây là dữ liệu kiểm thử giao diện. Hệ thống chặn tuyệt đối việc xác nhận chi tiền thật cho bản ghi này để bảo vệ an toàn tài chính."
            className="mb-4 rounded-xl"
          />
        )}

        {completing?.demoBypassActive && !completing?.isTestData && (
          <Alert
            type="info"
            showIcon
            title="Chế độ Demo bảo vệ đang bật"
            description="Cho phép xác nhận chi trả mô phỏng mọi ngày (không cần chờ Thứ Sáu) đối với giáo viên trình diễn. Không phát sinh chuyển tiền ngân hàng thật."
            className="mb-4 rounded-xl"
          />
        )}

        <div className="bg-slate-50 p-3 rounded-xl mb-4 border border-slate-200 text-xs space-y-1">
          <div>
            <strong>Giáo viên:</strong> {completing?.teacherName} ({completing?.teacherEmail})
          </div>
          <div>
            <strong>Số tiền:</strong>{" "}
            <span className="font-bold text-slate-900">
              {formatVND(Number(completing?.amount || 0))}
            </span>
          </div>
          <div>
            <strong>Ngân hàng nhận:</strong> {completing?.bankAccountSnapshot?.bankName} -{" "}
            {completing?.bankAccountSnapshot?.accountNumber} (
            {completing?.bankAccountSnapshot?.accountHolderName})
          </div>
        </div>

        <Form
          form={completeForm}
          layout="vertical"
          onFinish={(values) => {
            if (completing && proofFile) {
              completeMutation.mutate({
                id: completing.id,
                payload: {
                  bankReference: values.bankReference,
                  note: values.note,
                },
                file: proofFile,
              });
            }
          }}
        >
          <Form.Item
            name="bankReference"
            label="Mã giao dịch tham chiếu ngân hàng"
            rules={[
              { required: true, message: "Bắt buộc phải nhập mã giao dịch ngân hàng để đối soát" },
              { min: 4, message: "Mã giao dịch ngân hàng tối thiểu 4 ký tự" },
            ]}
          >
            <Input placeholder="VD: FT240567890123 hoặc VCB.2026.03.13" />
          </Form.Item>

          <Form.Item label="Ảnh minh chứng chuyển khoản" required>
            {proofPreviewUrl && proofFile ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="flex justify-center rounded-lg border border-slate-200 bg-white p-2">
                  <Image
                    src={proofPreviewUrl}
                    alt="Xem trước ảnh minh chứng chuyển khoản"
                    style={{ maxHeight: 220, objectFit: "contain" }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="truncate max-w-[280px] font-medium">
                    {proofFile.name} ({(proofFile.size / 1024 / 1024).toFixed(2)} MB)
                  </span>
                  <Space size={6}>
                    <Upload
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      maxCount={1}
                      showUploadList={false}
                      beforeUpload={(file) => {
                        if (!ALLOWED_PROOF_MIME.has(file.type)) {
                          message.error("Chỉ hỗ trợ ảnh định dạng JPG, JPEG, PNG hoặc WebP.");
                          return Upload.LIST_IGNORE;
                        }
                        if (file.size > MAX_PROOF_BYTES) {
                          message.error("Kích thước ảnh tối đa 10MB.");
                          return Upload.LIST_IGNORE;
                        }
                        clearProofSelection();
                        setProofFile(file);
                        setProofPreviewUrl(URL.createObjectURL(file));
                        return false;
                      }}
                    >
                      <Button size="small" icon={<UploadOutlined />}>Đổi ảnh</Button>
                    </Upload>
                    <Button size="small" danger icon={<DeleteOutlined />} onClick={clearProofSelection}>
                      Xóa ảnh
                    </Button>
                  </Space>
                </div>
              </div>
            ) : (
              <Upload.Dragger
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                maxCount={1}
                showUploadList={false}
                beforeUpload={(file) => {
                  if (!ALLOWED_PROOF_MIME.has(file.type)) {
                    message.error("Chỉ hỗ trợ ảnh định dạng JPG, JPEG, PNG hoặc WebP.");
                    return Upload.LIST_IGNORE;
                  }
                  if (file.size > MAX_PROOF_BYTES) {
                    message.error("Kích thước ảnh tối đa 10MB.");
                    return Upload.LIST_IGNORE;
                  }
                  clearProofSelection();
                  setProofFile(file);
                  setProofPreviewUrl(URL.createObjectURL(file));
                  return false;
                }}
              >
                <p className="ant-upload-drag-icon">
                  <UploadOutlined className="text-teal-700" />
                </p>
                <p className="ant-upload-text text-sm font-medium text-slate-800">
                  Kéo thả hoặc bấm để tải ảnh minh chứng chuyển khoản
                </p>
                <p className="ant-upload-hint text-xs text-slate-500">
                  Hỗ trợ JPG, JPEG, PNG, WebP · Tối đa 10MB (lưu trữ riêng tư bảo mật).
                </p>
              </Upload.Dragger>
            )}
          </Form.Item>

          <Form.Item name="note" label="Ghi chú chi trả (Tùy chọn)">
            <Input.TextArea rows={2} placeholder="Đã chuyển qua Internet Banking..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Reject Modal */}
      <Modal
        title="Từ chối yêu cầu rút tiền"
        open={Boolean(rejecting)}
        onCancel={() => setRejecting(null)}
        onOk={() => {
          if (!rejectNote.trim()) {
            message.warning("Vui lòng nhập lý do từ chối.");
            return;
          }
          if (rejecting) {
            rejectMutation.mutate({ id: rejecting.id, note: rejectNote });
          }
        }}
        confirmLoading={rejectMutation.isPending}
        okText="Xác nhận từ chối"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
      >
        <p className="text-sm text-slate-600 mb-3">
          Khi từ chối yêu cầu của <strong>{rejecting?.teacherName}</strong> (
          {formatVND(Number(rejecting?.amount || 0))}), các khoản thu nhập liên quan sẽ được hoàn
          trả về trạng thái Khả dụng để giáo viên có thể yêu cầu lại.
        </p>
        <Form layout="vertical">
          <Form.Item label="Lý do từ chối (bắt buộc)" required>
            <Input.TextArea
              rows={3}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="VD: Sai thông tin số tài khoản hoặc tên chủ tài khoản..."
            />
          </Form.Item>
        </Form>
      </Modal>

      <PayoutDetailModal
        open={Boolean(viewingPayout)}
        payout={viewingPayout}
        viewerRole="ADMIN"
        onClose={() => setViewingPayout(null)}
      />
    </div>
  );
}
