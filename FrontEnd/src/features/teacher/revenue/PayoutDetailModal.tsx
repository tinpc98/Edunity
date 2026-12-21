import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Descriptions, Image, Modal, Spin, Tag } from "antd";
import { BankOutlined, DownloadOutlined, FileImageOutlined } from "@ant-design/icons";
import { financeService, type Payout } from "../../../services/finance.service";
import {
  ADMIN_PAYOUT_STATUS_LABELS,
  PAYOUT_STATUS_COLORS,
  TEACHER_PAYOUT_STATUS_LABELS,
  formatVND,
} from "../../../types/payment";
import { maskBankAccountNumber } from "../../../utils/maskBankAccount";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

interface PayoutDetailModalProps {
  open: boolean;
  payout: Payout | null;
  viewerRole: "ADMIN" | "TEACHER";
  onClose: () => void;
}

const fmtDateTime = (v?: string | null) =>
  v ? new Date(v).toLocaleString("vi-VN") : "—";

export default function PayoutDetailModal({
  open,
  payout,
  viewerRole,
  onClose,
}: PayoutDetailModalProps) {
  const proofKey = payout?.bankTransferProof?.proofDocumentKey || null;
  const legacyUrl = payout?.bankTransferProof?.transferProofImage || null;

  const signedUrlQuery = useQuery({
    queryKey: ["payout-proof-signed-url", payout?.id, proofKey],
    queryFn: () => financeService.getSignedFileUrl(proofKey!),
    enabled: Boolean(open && proofKey),
    staleTime: 60_000,
    retry: false,
  });

  const proofImageUrl = proofKey ? signedUrlQuery.data?.url || null : legacyUrl;
  const bankRef =
    payout?.bankTransferProof?.bankReference ||
    payout?.bankTransferProof?.referenceNumber ||
    null;
  const paidAt =
    payout?.bankTransferProof?.paidAt ||
    payout?.bankTransferProof?.transferredAt ||
    (payout?.status === "COMPLETED" ? payout?.processedAt : null);
  const note = payout?.bankTransferProof?.note || payout?.reviewNote || null;

  const statusLabel = payout
    ? viewerRole === "ADMIN"
      ? ADMIN_PAYOUT_STATUS_LABELS[payout.status] || payout.status
      : TEACHER_PAYOUT_STATUS_LABELS[payout.status] || payout.status
    : "";

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={
        <div className="flex items-center gap-2 text-teal-800 font-semibold">
          <BankOutlined />
          <span>Chi tiết giao dịch rút tiền</span>
        </div>
      }
      footer={
        <Button type="primary" onClick={onClose} className="bg-teal-700 hover:bg-teal-800 border-none">
          Đóng
        </Button>
      }
      width={720}
      destroyOnHidden
    >
      {payout && (
        <div className="space-y-4">
          <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
            <Descriptions.Item label="Mã yêu cầu">
              <span className="font-mono font-semibold text-slate-800">
                #{payout.id.slice(-8).toUpperCase()}
              </span>
              <div className="font-mono text-[11px] text-slate-400">{payout.id}</div>
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={PAYOUT_STATUS_COLORS[payout.status] || "default"} className="!m-0 font-semibold">
                {statusLabel}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Giáo viên">
              <div className="font-semibold text-slate-800">{payout.teacherName || "—"}</div>
              {payout.teacherEmail && (
                <div className="text-xs text-slate-500">{payout.teacherEmail}</div>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Ngân hàng & Tài khoản nhận">
              <div className="font-medium text-slate-800">
                {payout.bankAccountSnapshot?.bankName || "—"}
              </div>
              <div className="font-mono text-xs text-slate-600">
                {maskBankAccountNumber(payout.bankAccountSnapshot?.accountNumber)}
              </div>
              <div className="text-[11px] uppercase text-slate-500">
                {payout.bankAccountSnapshot?.accountHolderName || "—"}
              </div>
            </Descriptions.Item>
            <Descriptions.Item label="Số tiền yêu cầu">
              <span className="font-bold text-slate-900">{formatVND(Number(payout.amount))}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Số tiền thực tế chi trả">
              <span className="font-bold text-emerald-700">
                {payout.status === "COMPLETED" ? formatVND(Number(payout.amount)) : "Chưa chi trả"}
              </span>
            </Descriptions.Item>
            <Descriptions.Item label="Ngày gửi yêu cầu">{fmtDateTime(payout.requestedAt)}</Descriptions.Item>
            <Descriptions.Item label="Ngày phê duyệt">{fmtDateTime(payout.approvedAt)}</Descriptions.Item>
            <Descriptions.Item label="Thời gian chi trả thực tế">{fmtDateTime(paidAt)}</Descriptions.Item>
            <Descriptions.Item label="Người xác nhận chi trả">
              {payout.status === "COMPLETED" ? payout.processedByName || "Quản trị viên" : "—"}
            </Descriptions.Item>
            <Descriptions.Item label="Mã giao dịch ngân hàng" span={2}>
              {bankRef ? (
                <span className="font-mono font-semibold text-teal-800">{bankRef}</span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Ghi chú" span={2}>
              {note || <span className="text-slate-400">Không có ghi chú</span>}
            </Descriptions.Item>
          </Descriptions>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <FileImageOutlined className="text-teal-700" />
                <span>Ảnh minh chứng chuyển khoản</span>
              </div>
              {proofImageUrl && (
                <Button
                  size="small"
                  icon={<DownloadOutlined />}
                  href={proofImageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Tải chứng từ
                </Button>
              )}
            </div>

            {proofKey && signedUrlQuery.isPending ? (
              <div className="py-6 text-center">
                <Spin size="small" />
              </div>
            ) : proofKey && signedUrlQuery.isError ? (
              <Alert
                type="warning"
                showIcon
                title={getFriendlyErrorMessage(signedUrlQuery.error, "Không thể tải ảnh minh chứng chuyển khoản.")}
              />
            ) : proofImageUrl ? (
              <div className="flex justify-center rounded-lg border border-slate-200 bg-white p-2">
                <Image
                  src={proofImageUrl}
                  alt="Ảnh minh chứng chuyển khoản"
                  style={{ maxHeight: 320, objectFit: "contain" }}
                />
              </div>
            ) : (
              <div className="text-xs text-slate-500">
                Giao dịch này chưa có ảnh minh chứng đính kèm.
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
