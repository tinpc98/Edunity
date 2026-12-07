import React, { useRef } from "react";
import { Modal, Button, Typography, Tag, Spin, Alert } from "antd";
import { PrinterOutlined, CheckCircleFilled, SafetyCertificateFilled } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { sponsorContributionService } from "../../../services/sponsorContribution.service";
import { formatVND } from "../../../types/payment";
import dayjs from "dayjs";

const { Title, Paragraph } = Typography;

interface PublicReceiptModalProps {
  open: boolean;
  onClose: () => void;
  publicReceiptId?: string | null;
  receiptToken?: string | null;
  initialData?: any | null;
}

export const PublicReceiptModal: React.FC<PublicReceiptModalProps> = ({
  open,
  onClose,
  publicReceiptId,
  receiptToken,
  initialData,
}) => {
  const receiptRef = useRef<HTMLDivElement>(null);

  const { data: fetchedData, isLoading, isError, error } = useQuery({
    queryKey: ["public-receipt", publicReceiptId, receiptToken],
    queryFn: () => {
      if (!publicReceiptId || !receiptToken) return null;
      return sponsorContributionService.getPublicContributionReceipt({
        publicReceiptId,
        receiptToken,
      });
    },
    enabled: Boolean(open && publicReceiptId && receiptToken && !initialData),
  });

  const receipt = initialData || fetchedData;

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      width={560}
      className="receipt-modal"
    >
      {isLoading ? (
        <div className="py-16 text-center">
          <Spin size="large" />
          <div className="text-slate-500 text-sm mt-3">Đang tải biên nhận đóng góp...</div>
        </div>
      ) : isError || (!receipt && !initialData) ? (
        <div className="py-8 space-y-4">
          <Alert
            type="error"
            showIcon
            title="Không thể hiển thị biên nhận"
            description={
              (error as any)?.message ||
              "Mã biên nhận hoặc token truy cập không hợp lệ hoặc đã hết hạn."
            }
          />
          <div className="text-center">
            <Button onClick={onClose}>Đóng</Button>
          </div>
        </div>
      ) : (
        <div className="py-4 px-2 space-y-6">
          {/* Printable Receipt Card */}
          <div
            ref={receiptRef}
            className="bg-white border-2 border-[#D6E5E2] rounded-3xl p-6 sm:p-8 space-y-5 shadow-xs relative print:border-none print:shadow-none print:p-0"
          >
            {/* Header with Edunity branding */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#0D9488] to-[#14B8A6] flex items-center justify-center text-white font-black text-xl shadow-xs">
                  E
                </div>
                <div>
                  <div className="font-black text-lg text-[#163B40] tracking-tight leading-none">
                    EDUNITY
                  </div>
                  <div className="text-[10px] text-[#0D9488] font-bold uppercase tracking-wider mt-0.5">
                    Nền tảng Học bổng & Giáo dục
                  </div>
                </div>
              </div>

              <div className="text-right">
                <Tag color="cyan" className="rounded-full font-bold px-3 py-0.5 border-0 text-xs">
                  BIÊN NHẬN ĐÓNG GÓP
                </Tag>
                <div className="text-[11px] text-slate-400 font-mono mt-1">
                  {receipt.publicReceiptId}
                </div>
              </div>
            </div>

            {/* Campaign & Amount */}
            <div className="text-center py-2 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Chiến dịch tài trợ
              </span>
              <Title level={4} className="!mb-0 !text-[#163B40] font-black">
                {receipt.campaignTitle}
              </Title>
              <div className="pt-2">
                <span className="text-xs text-slate-500 block mb-0.5">Số tiền đóng góp</span>
                <span className="text-3xl font-black text-[#0D9488]">
                  {formatVND(receipt.amount)}
                </span>
              </div>
            </div>

            {/* Details Table */}
            <div className="bg-[#F8FAFC] rounded-2xl p-4 border border-slate-200/70 text-xs space-y-2">
              <div className="flex justify-between items-center py-1 border-b border-slate-200/50">
                <span className="text-slate-500">Người đóng góp:</span>
                <span className="font-bold text-slate-800 text-sm">
                  {receipt.donorDisplayName}
                </span>
              </div>

              {receipt.donorMessage && (
                <div className="py-1 border-b border-slate-200/50">
                  <span className="text-slate-500 block mb-0.5">Lời nhắn gửi:</span>
                  <span className="text-slate-700 italic">
                    &ldquo;{receipt.donorMessage}&rdquo;
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center py-1 border-b border-slate-200/50">
                <span className="text-slate-500">Thời gian ghi nhận:</span>
                <span className="font-medium text-slate-700">
                  {dayjs(receipt.contributedAt).format("HH:mm:ss, DD/MM/YYYY")}
                </span>
              </div>

              <div className="flex justify-between items-center py-1">
                <span className="text-slate-500">Trạng thái ghi nhận quỹ:</span>
                <Tag color="success" className="font-bold border-0 px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
                  <CheckCircleFilled /> Đã xác nhận thành công
                </Tag>
              </div>
            </div>

            {/* Thank you note */}
            <div className="text-center pt-1 space-y-1">
              <div className="flex items-center justify-center gap-1 text-[#0D9488] font-bold text-xs">
                <SafetyCertificateFilled /> Ghi nhận minh bạch vào quỹ học bổng
              </div>
              <Paragraph className="!mb-0 text-slate-500 text-[11px] leading-relaxed italic max-w-sm mx-auto">
                {receipt.thankYouMessage ||
                  "Sự sẻ chia của bạn đang góp phần giúp các em học sinh có thêm cơ hội đến trường. Edunity trân trọng từng đóng góp của bạn."}
              </Paragraph>
              <div className="text-[10px] text-slate-400 pt-1">
                * Chứng nhận điện tử cấp bởi Edunity. Mọi thắc mắc xin liên hệ ban điều phối quỹ qua support@edunity.edu.vn.
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex justify-end gap-3 print:hidden">
            <Button icon={<PrinterOutlined />} onClick={handlePrint} className="rounded-xl">
              In biên nhận
            </Button>
            <Button type="primary" onClick={onClose} className="rounded-xl bg-[#0D9488]">
              Đóng
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default PublicReceiptModal;
