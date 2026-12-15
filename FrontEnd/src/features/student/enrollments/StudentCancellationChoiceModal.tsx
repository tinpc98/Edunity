import { useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  Alert,
  Button,
  Card,
  Radio,
  Space,
  Tag,
  Typography,
  Empty,
  Input,
  Divider,
  Spin,
  message,
} from "antd";
import {
  SwapOutlined,
  RollbackOutlined,
  ClockCircleOutlined,
  CalendarOutlined,
  UserOutlined,
  CheckCircleOutlined,
  InfoCircleOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { enrollmentKeys, enrollmentService } from "../../../services/enrollment.service";
import { sessionKeys } from "../../../services/session.service";
import { classKeys } from "../../../services/class.service";
import { formatVND } from "../../../types/payment";
import type { TransferOptionClassItem } from "../../../types/enrollment";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

const { Text } = Typography;

const DAY_NAMES = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export function ServerSyncedCountdown({
  deadlineAt,
  serverNow,
  onExpire,
}: {
  deadlineAt?: string | null;
  serverNow?: string | null;
  onExpire?: () => void;
}) {
  const offsetMsRef = useRef<number>(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    offsetMsRef.current = serverNow ? new Date(serverNow).getTime() - Date.now() : 0;
  }, [serverNow]);

  useEffect(() => {
    if (!deadlineAt) return;
    const targetMs = new Date(deadlineAt).getTime();
    const tick = () => {
      const current = Date.now() + offsetMsRef.current;
      setNowMs(current);
      if (current >= targetMs) {
        clearInterval(timer);
        onExpire?.();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadlineAt, serverNow, onExpire]);

  if (!deadlineAt) return null;
  const targetMs = new Date(deadlineAt).getTime();
  const remainingSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (remainingSec <= 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600">
        <ClockCircleOutlined /> Đã hết thời hạn 48 giờ lựa chọn
      </span>
    );
  }
  const hours = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  return (
    <span
      data-testid="choice-countdown-timer"
      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100/90 px-2.5 py-1 text-xs font-bold text-amber-800"
    >
      <ClockCircleOutlined /> Còn lại: {String(hours).padStart(2, "0")}:
      {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
    </span>
  );
}

const formatSchedule = (schedule: TransferOptionClassItem["schedule"]) => {
  if (!schedule || schedule.length === 0) return "Chưa có lịch cụ thể";
  return schedule
    .map((s) => `${DAY_NAMES[s.dayOfWeek] || `T${s.dayOfWeek}`} (${s.startTime}-${s.endTime})`)
    .join(", ");
};

export function StudentCancellationChoiceModal({
  enrollmentId,
  initialMode,
  open,
  onClose,
}: {
  enrollmentId: string | null;
  initialMode: "TRANSFER" | "REFUND";
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"TRANSFER" | "REFUND">(initialMode);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);
  const [refundReason, setRefundReason] = useState("");

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["enrollment-transfer-options", enrollmentId],
    queryFn: () => enrollmentService.getTransferOptions(enrollmentId!),
    enabled: Boolean(open && enrollmentId),
    retry: false,
  });

  const transferMutation = useMutation({
    mutationFn: (targetClassId: string) =>
      enrollmentService.confirmTransfer(enrollmentId!, { targetClassId }),
    onSuccess: (res) => {
      message.success(
        `Chuyển sang lớp "${res.targetClass?.className || "mới"}" thành công! Quyền lợi học phí đã được giữ nguyên.`
      );
      void queryClient.invalidateQueries({ queryKey: enrollmentKeys.all });
      void queryClient.invalidateQueries({ queryKey: sessionKeys.all });
      void queryClient.invalidateQueries({ queryKey: classKeys.all });
      onClose();
    },
    onError: (err) => {
      message.error(getFriendlyErrorMessage(err, "Không thể xác nhận chuyển lớp."));
      void refetch();
      setConfirmStep(false);
    },
  });

  const refundMutation = useMutation({
    mutationFn: () =>
      enrollmentService.requestCancellationRefund(enrollmentId!, {
        reason: refundReason.trim() || undefined,
      }),
    onSuccess: (res) => {
      message.success(
        res.refundCase
          ? `Đã lập yêu cầu hoàn tiền #${res.refundCase.caseNumber}. Trạng thái đang được hệ thống/kế toán xử lý.`
          : "Đã hoàn tất xử lý hoàn trả quyền lợi cho lớp đã hủy."
      );
      void queryClient.invalidateQueries({ queryKey: enrollmentKeys.all });
      void queryClient.invalidateQueries({ queryKey: classKeys.all });
      onClose();
    },
    onError: (err) => {
      message.error(getFriendlyErrorMessage(err, "Không thể gửi yêu cầu hoàn trả."));
      void refetch();
    },
  });

  const selectedTarget = useMemo(
    () => (data?.items || []).find((c) => c.classId === selectedClassId) || null,
    [data?.items, selectedClassId]
  );

  const isBusy = transferMutation.isPending || refundMutation.isPending;

  return (
    <Modal
      open={open}
      onCancel={() => !isBusy && onClose()}
      footer={null}
      width={720}
      title={
        <div className="flex items-center gap-2 text-teal-800">
          {mode === "TRANSFER" ? <SwapOutlined /> : <RollbackOutlined />}
          <span>
            {mode === "TRANSFER"
              ? "Chọn lớp học phù hợp để chuyển tiếp"
              : "Xác nhận yêu cầu hoàn trả quyền lợi"}
          </span>
        </div>
      }
    >
      {isLoading ? (
        <div className="py-12 text-center">
          <Spin />
          <div className="mt-2 text-xs text-slate-500">Đang kiểm tra lớp phù hợp và số liệu học phí...</div>
        </div>
      ) : isError ? (
        <Alert
          type="error"
          showIcon
          title="Không thể tải thông tin chuyển lớp / hoàn trả"
          description={getFriendlyErrorMessage(error, "Vui lòng thử lại.")}
          action={
            <Button size="small" onClick={() => void refetch()}>
              Thử lại
            </Button>
          }
        />
      ) : !data ? null : (
        <div className="space-y-4">
          <div className="rounded-xl border border-teal-100 bg-teal-50/50 p-3 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text strong className="text-slate-800">
                Lớp đã hủy: {data.sourceClass.className}
              </Text>
              <ServerSyncedCountdown
                deadlineAt={data.deadlineAt}
                serverNow={data.serverNow}
                onExpire={() => void refetch()}
              />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-slate-600">
              <span>Giáo viên: {data.sourceClass.teacherName}</span>
              {!data.financialSummary.isFree && (
                <span>Học phí đã ghi nhận: {formatVND(data.financialSummary.tuitionAmount)}</span>
              )}
              {data.financialSummary.paidViaPayment > 0 && (
                <span className="font-semibold text-amber-700">
                  Tiền đã thanh toán: {formatVND(data.financialSummary.paidViaPayment)}
                </span>
              )}
              {data.financialSummary.paidViaScholarship > 0 && (
                <span className="font-semibold text-emerald-700">
                  Học bổng đã dùng: {formatVND(data.financialSummary.paidViaScholarship)}
                </span>
              )}
            </div>
          </div>

          {!data.canChoose ? (
            <Alert
              type={data.expired ? "warning" : "info"}
              showIcon
              title={data.choiceStatusLabel}
              description={
                data.expired
                  ? "Đã hết thời hạn 48 giờ lựa chọn. Hệ thống sẽ tự động xử lý hoàn trả quyền lợi theo quy định."
                  : data.refundStatusLabel || "Đơn đăng ký này đã hoàn tất lựa chọn."
              }
            />
          ) : mode === "TRANSFER" ? (
            confirmStep && selectedTarget ? (
              <div className="space-y-4">
                <Alert
                  type="info"
                  showIcon
                  icon={<InfoCircleOutlined />}
                  title="Xác nhận thông tin chuyển lớp"
                  description="Không cần thanh toán thêm. Toàn bộ số tiền đã thanh toán và/hoặc quyền lợi học bổng sẽ được chuyển nguyên vẹn sang lớp học mới."
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <Card size="small" title="Lớp cũ (đã hủy)" className="border-slate-200">
                    <div className="font-semibold text-slate-800">{data.sourceClass.className}</div>
                    <div className="text-slate-500 mt-1">Giáo viên: {data.sourceClass.teacherName}</div>
                    <div className="text-slate-500">
                      Học phí: {data.financialSummary.isFree ? "Miễn phí" : formatVND(data.sourceClass.price)}
                    </div>
                  </Card>
                  <Card size="small" title="Lớp mới được chuyển đến" className="border-teal-300 bg-teal-50/30">
                    <div className="font-semibold text-teal-900">{selectedTarget.className}</div>
                    <div className="text-slate-600 mt-1">Giáo viên: {selectedTarget.teacherName}</div>
                    <div className="text-slate-600">Lịch học: {formatSchedule(selectedTarget.schedule)}</div>
                    <div className="text-slate-600">
                      Khai giảng:{" "}
                      {selectedTarget.startDate
                        ? new Date(selectedTarget.startDate).toLocaleDateString("vi-VN")
                        : "Theo lịch công bố"}
                    </div>
                  </Card>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button disabled={isBusy} onClick={() => setConfirmStep(false)}>
                    Chọn lại lớp khác
                  </Button>
                  <Button
                    type="primary"
                    loading={transferMutation.isPending}
                    onClick={() => transferMutation.mutate(selectedTarget.classId)}
                    className="bg-teal-600 hover:bg-teal-500 border-none font-semibold"
                  >
                    Xác nhận chuyển lớp ngay
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {data.scholarshipRevoked && (
                  <Alert
                    type="error"
                    showIcon
                    title="Học bổng gốc đã bị thu hồi"
                    description="Bạn không thể chuyển sang lớp học mới bằng học bổng đã thu hồi. Vui lòng chọn yêu cầu hoàn trả để xử lý phần tiền mặt (nếu có)."
                  />
                )}
                {data.items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center space-y-3">
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="Hiện chưa có lớp học mở tuyển sinh nào phù hợp cùng khóa học và học phí để chuyển."
                    />
                    <Button
                      type="primary"
                      icon={<RollbackOutlined />}
                      onClick={() => setMode("REFUND")}
                      className="bg-amber-600 hover:bg-amber-500 border-none"
                    >
                      Chuyển sang yêu cầu hoàn trả quyền lợi ngay
                    </Button>
                  </div>
                ) : (
                  <>
                    <Radio.Group
                      value={selectedClassId}
                      onChange={(e) => setSelectedClassId(e.target.value)}
                      className="w-full space-y-2.5"
                    >
                      {data.items.map((cls) => (
                        <Card
                          key={cls.classId}
                          size="small"
                          hoverable
                          onClick={() => setSelectedClassId(cls.classId)}
                          className={`rounded-xl border transition-all ${
                            selectedClassId === cls.classId
                              ? "border-teal-500 bg-teal-50/40"
                              : "border-slate-200"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <Radio value={cls.classId} className="mt-0.5" />
                            <div className="flex-1 min-w-0 space-y-1 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-slate-900">{cls.className}</span>
                                <Tag
                                  color={cls.isReadyToStart ? "green" : "gold"}
                                  icon={cls.isReadyToStart ? <CheckCircleOutlined /> : undefined}
                                  className="border-none text-[11px] font-semibold"
                                >
                                  {cls.isReadyToStart ? "Đã đủ sĩ số khai giảng" : "Đang tuyển sinh"}
                                </Tag>
                                {cls.isSameTeacher && (
                                  <Tag color="cyan" className="border-none text-[10px]">
                                    Cùng giáo viên
                                  </Tag>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
                                <span className="flex items-center gap-1">
                                  <UserOutlined /> {cls.teacherName}
                                </span>
                                <span className="flex items-center gap-1">
                                  <CalendarOutlined /> Khai giảng:{" "}
                                  {cls.startDate ? new Date(cls.startDate).toLocaleDateString("vi-VN") : "—"}
                                </span>
                                <span>Lịch: {formatSchedule(cls.schedule)}</span>
                              </div>
                              <div className="flex flex-wrap gap-x-4 text-slate-500">
                                <span>
                                  Sĩ số: <strong>{cls.confirmedCount}</strong>/{cls.capacity} (còn trống{" "}
                                  <strong>{cls.availableCount}</strong> chỗ)
                                </span>
                                <span>
                                  Học phí:{" "}
                                  <strong className="text-teal-700">
                                    {cls.classType === "FREE" ? "Miễn phí" : formatVND(cls.price)}
                                  </strong>
                                </span>
                              </div>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </Radio.Group>
                    <Divider className="!my-3" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        type="link"
                        icon={<RollbackOutlined />}
                        onClick={() => setMode("REFUND")}
                        className="px-0 text-amber-700"
                      >
                        Hoặc yêu cầu hoàn trả
                      </Button>
                      <Space>
                        <Button onClick={onClose}>Đóng</Button>
                        <Button
                          type="primary"
                          disabled={!selectedTarget}
                          onClick={() => setConfirmStep(true)}
                          className="bg-teal-600 hover:bg-teal-500 border-none font-semibold"
                        >
                          Tiếp tục kiểm tra
                        </Button>
                      </Space>
                    </div>
                  </>
                )}
              </div>
            )
          ) : (
            <div className="space-y-4 text-xs">
              <Alert
                type="warning"
                showIcon
                title="Lưu ý trước khi yêu cầu hoàn trả"
                description="Sau khi xác nhận hoàn trả, bạn sẽ không thể chọn chuyển sang lớp học khác cho đơn đăng ký này."
              />
              <Card size="small" className="border-slate-200 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Số tiền mặt đủ điều kiện lập hoàn:</span>
                  <strong className="text-amber-700">
                    {formatVND(data.financialSummary.paidViaPayment)}
                  </strong>
                </div>
                <div className="flex justify-between mt-1.5">
                  <span className="text-slate-500">Quyền lợi học bổng được xử lý khôi phục:</span>
                  <strong className="text-emerald-700">
                    {formatVND(data.financialSummary.paidViaScholarship)}
                  </strong>
                </div>
                <div className="flex justify-between mt-1.5">
                  <span className="text-slate-500">Người nhận hoàn tiền theo giao dịch gốc:</span>
                  <strong>
                    {data.financialSummary.paidViaPayment <= 0
                      ? "Không phát sinh chuyển khoản tiền mặt"
                      : data.financialSummary.refundRecipientRole === "PARENT"
                      ? "Phụ huynh đã thanh toán"
                      : "Tài khoản học viên đã thanh toán"}
                  </strong>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-100 text-slate-600">
                  Quy trình tiếp theo: Hệ thống tạo hồ sơ hoàn trả trực tiếp (không cần bước phụ huynh phê duyệt lại) và chuyển sang bộ phận Kế toán/Admin đối soát tài khoản gốc trước khi chuyển khoản.
                </div>
              </Card>
              <div>
                <div className="mb-1 text-slate-600 font-medium">Ghi chú thêm (không bắt buộc)</div>
                <Input.TextArea
                  rows={2}
                  maxLength={500}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Ví dụ: Không phù hợp lịch học các lớp còn lại..."
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {data.canTransfer && (
                  <Button
                    type="link"
                    icon={<SwapOutlined />}
                    disabled={isBusy}
                    onClick={() => setMode("TRANSFER")}
                    className="px-0 text-teal-700"
                  >
                    Quay lại chọn lớp khác
                  </Button>
                )}
                <Space className="ml-auto">
                  <Button disabled={isBusy} onClick={onClose}>
                    Đóng
                  </Button>
                  <Button
                    danger
                    type="primary"
                    loading={refundMutation.isPending}
                    onClick={() => refundMutation.mutate()}
                  >
                    Xác nhận yêu cầu hoàn trả
                  </Button>
                </Space>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
