import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App as AntdApp,
  Button,
  Card,
  Form,
  InputNumber,
  Modal,
  Table,
  Tag,
  Typography,
  Alert,
  Tooltip,
} from "antd";
import {
  BankOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  InfoCircleOutlined,
  FileDoneOutlined,
} from "@ant-design/icons";
import {
  financeService,
  financeKeys,
  type Payout,
  type PayoutRequestPayload,
  type PayoutStatus,
} from "../../../services/finance.service";
import {
  formatVND,
  PAYOUT_STATUS_COLORS,
  TEACHER_PAYOUT_STATUS_LABELS,
} from "../../../types/payment";
import { maskBankAccountNumber } from "../../../utils/maskBankAccount";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import { TEACHER_BANK_ACCOUNT_KEY, teacherBankAccountService } from "../../../services/teacherBankAccount.service";
import TeacherBankAccountCard from "./TeacherBankAccountCard";
import PayoutDetailModal from "./PayoutDetailModal";
import dayjs from "dayjs";

const { Title, Text } = Typography;

interface TeacherPayoutSectionProps {
  available: number;
}

export default function TeacherPayoutSection({ available }: TeacherPayoutSectionProps) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [viewingPayout, setViewingPayout] = useState<Payout | null>(null);
  const [form] = Form.useForm<PayoutRequestPayload>();

  const {
    data: rawPayouts,
    isLoading: payoutsLoading,
    isError: payoutsError,
    refetch: refetchPayouts,
  } = useQuery({
    queryKey: financeKeys.teacherPayouts(),
    queryFn: () => financeService.getMyPayouts(),
  });

  const payouts: Payout[] = Array.isArray(rawPayouts)
    ? rawPayouts
    : Array.isArray((rawPayouts as any)?.items)
    ? (rawPayouts as any).items
    : [];

  const {
    data: settlementData,
    isLoading: settlementsLoading,
    isError: settlementsError,
    refetch: refetchSettlements,
  } = useQuery({
    queryKey: financeKeys.teacherSettlements(),
    queryFn: () => financeService.getTeacherSettlements(),
  });

  const isMonday =
    settlementData?.window?.isMondayWithdrawalWindow ??
    settlementData?.withdrawalWindow?.isOpen ??
    false;
  const demoBypassActive = Boolean(
    settlementData?.window?.demoBypassActive ??
      settlementData?.withdrawalWindow?.demoBypassActive
  );
  const payoutDataUnavailable = payoutsError || settlementsError;
  const windowNotice =
    settlementData?.window?.notice ||
    "Cổng rút tiền mở vào Thứ Hai hàng tuần từ 08:00 đến 17:00 (GMT+7)";

  const { data: bankAccount } = useQuery({ queryKey: TEACHER_BANK_ACCOUNT_KEY, queryFn: teacherBankAccountService.getMine });
  
  // Fail-safe: Tài khoản phải được duyệt VÀ thời gian khóa phải hợp lệ, đã kết thúc
  const isVerified = Boolean(
    bankAccount &&
    bankAccount.bankName &&
    (bankAccount.status === "VERIFIED" || bankAccount.status === "APPROVED")
  );
  const isLockActive = Boolean(
    bankAccount?.payoutLockedUntil &&
    (
      !dayjs(bankAccount.payoutLockedUntil).isValid() ||
      dayjs(bankAccount.payoutLockedUntil).isAfter(dayjs())
    )
  );
  const bankReady = isVerified && !isLockActive;

  const hasOpenRequest = payouts.some((p) =>
    ["PENDING", "PROCESSING", "APPROVED", "SCHEDULED", "PENDING_BANK_TRANSFER"].includes(p.status)
  );

  const requestMutation = useMutation({
    mutationFn: (payload: PayoutRequestPayload) => financeService.requestPayout(payload),
    onSuccess: () => {
      message.success("Đã gửi yêu cầu rút tiền thành công! Admin sẽ kiểm tra và giải ngân vào Thứ Sáu.");
      setOpen(false);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: financeKeys.all });
    },
    onError: (error) => {
      message.error(getFriendlyErrorMessage(error, "Không thể gửi yêu cầu rút tiền. Vui lòng thử lại."));
    },
  });

  const closeRequestModal = () => {
    if (requestMutation.isPending) return;
    setOpen(false);
    form.resetFields();
  };

  return (
    <Card className="rounded-2xl border-slate-200/80 shadow-xs">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <div>
          <Title level={5} className="!mb-1 text-slate-800 flex items-center gap-2">
            <BankOutlined className="text-teal-600" /> Quản lý Yêu cầu Rút tiền
          </Title>
          <Text type="secondary" className="text-xs">
            Thu nhập đạt chuẩn sau khi kết thúc lớp và đủ thời hạn bảo đảm 7 ngày sẽ chuyển thành số dư Khả dụng.
          </Text>
        </div>
        <Button
          type="primary"
          icon={<BankOutlined />}
          disabled={payoutDataUnavailable || available <= 0 || hasOpenRequest || !isMonday || !bankReady}
          onClick={() => {
            form.resetFields();
            form.setFieldsValue({ amount: available });
            setOpen(true);
          }}
          className={
            payoutDataUnavailable || !isMonday || available <= 0 || hasOpenRequest || !bankReady
              ? ""
              : "bg-teal-600 hover:bg-teal-500"
          }
        >
          {payoutDataUnavailable
            ? "Không thể tải thông tin rút tiền"
            : !isVerified
            ? "Cần tài khoản nhận tiền đã duyệt"
            : isLockActive
            ? "Tài khoản đang tạm khóa rút tiền"
            : hasOpenRequest
            ? "Đang có yêu cầu chờ xử lý"
            : !isMonday
            ? "Cổng rút chỉ mở Thứ Hai (08:00 - 17:00)"
            : `Rút tiền (${formatVND(available)})`}
        </Button>
      </div>

      {/* Monday Window Banner */}
      <div className="mb-4">
        {isMonday ? (
          <Alert
            type="success"
            showIcon
            icon={<CheckCircleOutlined />}
            message={
              demoBypassActive && !(settlementData?.window?.isActualMondayWindow ?? false)
                ? "Cổng rút tiền đang MỞ (Chế độ Demo bảo vệ)"
                : "Cổng rút tiền đang MỞ"
            }
            description={
              <div className="text-xs">
                {demoBypassActive && !(settlementData?.window?.isActualMondayWindow ?? false) ? (
                  <>
                    Chế độ Demo bảo vệ đang bật: bạn có thể gửi yêu cầu rút số dư khả dụng{" "}
                    <strong>{formatVND(available)}</strong> vào bất kỳ ngày nào mà không cần chờ Thứ Hai.
                  </>
                ) : (
                  <>
                    Hôm nay là Thứ Hai (08:00 - 17:00 GMT+7). Bạn có thể gửi yêu cầu rút số dư khả dụng{" "}
                    <strong>{formatVND(available)}</strong>. Lệnh sau khi duyệt sẽ được giải ngân vào Thứ Sáu tới.
                  </>
                )}
              </div>
            }
            className="rounded-xl"
          />
        ) : (
          <Alert
            type="warning"
            showIcon
            icon={<ClockCircleOutlined />}
            message="Cổng rút tiền hiện đang ĐÓNG (Chỉ mở Thứ Hai)"
            description={
              <div className="text-xs">
                {windowNotice}. Quý Thầy/Cô vui lòng quay lại trong khung giờ quy định để tạo yêu cầu rút tiền.
              </div>
            }
            className="rounded-xl"
          />
        )}
      </div>

      <TeacherBankAccountCard />

      {(payoutsError || settlementsError) && (
        <Alert
          type="error"
          showIcon
          className="mb-4"
          message="Không tải được đầy đủ thông tin rút thù lao"
          description="Vui lòng thử lại. Lỗi không kèm theo thông tin tài khoản."
          action={
            <Button
              size="small"
              onClick={() => {
                if (payoutsError) void refetchPayouts();
                if (settlementsError) void refetchSettlements();
              }}
            >
              Thử lại
            </Button>
          }
        />
      )}

      {/* Table of Payout Requests */}
      <div className="w-full overflow-x-auto">
      <Table<Payout>
        size="small"
        rowKey="id"
        loading={payoutsLoading || settlementsLoading}
        dataSource={payouts}
        scroll={{ x: 760 }}
        pagination={{ pageSize: 5 }}
        locale={{
          emptyText: payoutsError ? "Không thể tải lịch sử yêu cầu." : "Chưa có yêu cầu rút tiền nào.",
        }}
        columns={[
          {
            title: "Mã yêu cầu",
            dataIndex: "id",
            render: (id: string) => (
              <span className="font-mono text-xs font-semibold text-teal-800">
                #{id.slice(-8).toUpperCase()}
              </span>
            ),
          },
          {
            title: "Ngày yêu cầu",
            dataIndex: "requestedAt",
            render: (v: string) => (
              <span className="text-xs text-slate-600 font-medium">
                {v ? new Date(v).toLocaleString("vi-VN") : "—"}
              </span>
            ),
          },
          {
            title: "Số tiền",
            dataIndex: "amount",
            align: "right",
            render: (v: string) => (
              <span className="font-bold text-slate-800 text-sm">{formatVND(Number(v))}</span>
            ),
          },
          {
            title: "Tài khoản nhận",
            dataIndex: "bankAccountSnapshot",
            render: (b?: Payout["bankAccountSnapshot"]) =>
              b ? (
                <div className="text-xs">
                  <span className="font-semibold text-slate-700">{b.bankName || "—"}</span>
                  <span className="text-slate-400 mx-1">•</span>
                  <span className="font-mono text-slate-600">
                    {maskBankAccountNumber(b?.accountNumber)}
                  </span>
                  <div className="text-slate-500 uppercase text-[11px]">{b.accountHolderName || "—"}</div>
                </div>
              ) : (
                <span className="text-slate-400 text-xs">—</span>
              ),
          },
          {
            title: "Trạng thái",
            dataIndex: "status",
            align: "center",
            render: (s: PayoutStatus, row) => (
              <div className="space-y-1">
                <div className="flex items-center justify-center gap-1">
                  <Tag color={PAYOUT_STATUS_COLORS[s] || "default"}>
                    {TEACHER_PAYOUT_STATUS_LABELS[s] || s}
                  </Tag>
                  {row.isTestData && (
                    <Tag color="orange" className="!m-0 text-[10px] font-semibold border-0 bg-amber-100 text-amber-800">
                      Thử nghiệm
                    </Tag>
                  )}
                </div>
                {row.scheduledAt && ["APPROVED", "SCHEDULED"].includes(s) && (
                  <div className="text-[11px] text-[#0F766E] font-medium">
                    Dự kiến nhận: {new Date(row.scheduledAt).toLocaleDateString("vi-VN")}
                  </div>
                )}
                {row.reviewNote && (
                  <div className="text-[11px] text-slate-500 italic max-w-xs truncate">
                    {row.reviewNote}
                  </div>
                )}
              </div>
            ),
          },
          {
            title: "Ngày chi trả thực tế",
            key: "paidAt",
            render: (_, row) => {
              const dt =
                row.bankTransferProof?.paidAt ||
                row.bankTransferProof?.transferredAt ||
                (row.status === "COMPLETED" ? row.processedAt : null);
              return (
                <span className="text-xs text-slate-600">
                  {dt ? new Date(dt).toLocaleString("vi-VN") : "—"}
                </span>
              );
            },
          },
          {
            title: "Chứng từ chi trả",
            key: "proof",
            align: "center",
            render: (_, row) =>
              row.bankTransferProof?.bankReference ? (
                <Tooltip
                  title={`Mã GD: ${row.bankTransferProof.bankReference} | Ngày chi: ${
                    row.bankTransferProof.paidAt
                      ? new Date(row.bankTransferProof.paidAt).toLocaleDateString("vi-VN")
                      : "—"
                  }`}
                >
                  <Tag color="cyan" className="cursor-pointer font-mono text-[11px]" onClick={() => setViewingPayout(row)}>
                    <FileDoneOutlined className="mr-1" />
                    {row.bankTransferProof.bankReference}
                  </Tag>
                </Tooltip>
              ) : row.status === "COMPLETED" ? (
                <Tag color="green">Đã hoàn tất</Tag>
              ) : (
                <span className="text-slate-400 text-xs">—</span>
              ),
          },
          {
            title: "Thao tác",
            key: "actions",
            align: "right",
            render: (_, row) => (
              <Button
                size="small"
                icon={<EyeOutlined />}
                className="rounded-lg text-xs"
                onClick={() => setViewingPayout(row)}
              >
                Xem giao dịch
              </Button>
            ),
          },
        ]}
      />
      </div>

      {/* Request Modal */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-teal-700 font-semibold">
            <BankOutlined /> Yêu cầu Rút thù lao giảng viên (Thứ Hai)
          </div>
        }
        open={open}
        onCancel={closeRequestModal}
        maskClosable={!requestMutation.isPending}
        closable={!requestMutation.isPending}
        cancelButtonProps={{ disabled: requestMutation.isPending }}
        onOk={() => form.submit()}
        okText="Gửi yêu cầu rút tiền"
        cancelText="Hủy bỏ"
        confirmLoading={requestMutation.isPending}
      >
        <div className="bg-slate-50 p-3 rounded-xl mb-4 border border-slate-200">
          <div className="flex justify-between items-center text-sm">
            <span className="text-slate-600">Số dư khả dụng hiện tại:</span>
            <span className="font-bold text-emerald-600 text-base">{formatVND(available)}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
            <InfoCircleOutlined /> Tiền sẽ được chuyển về tài khoản ngân hàng đã xác minh của bạn.
          </div>
        </div>

        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => requestMutation.mutate(values)}
          initialValues={{ amount: available }}
        >
          <Form.Item
            name="amount"
            label="Số tiền muốn rút (VNĐ)"
            rules={[
              { required: true, message: "Vui lòng nhập số tiền rút" },
              {
                type: "number",
                min: 50000,
                max: available,
                message: `Số tiền rút tối thiểu 50.000 đ và tối đa ${formatVND(available)}`,
              },
            ]}
          >
            <InputNumber
              className="w-full"
              formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
              parser={(value) => Number(value?.replace(/\$\s?|(,*)/g, "") || 0)}
              addonAfter="VNĐ"
            />
          </Form.Item>

          {bankAccount && (
            <div className="text-sm text-slate-600">
              Tiền sẽ chuyển về: <strong>{bankAccount.bankName} · {bankAccount.accountNumberMasked}</strong> ({bankAccount.accountHolderName})
            </div>
          )}
        </Form>
      </Modal>

      <PayoutDetailModal
        open={Boolean(viewingPayout)}
        payout={viewingPayout}
        viewerRole="TEACHER"
        onClose={() => setViewingPayout(null)}
      />
    </Card>
  );
}
