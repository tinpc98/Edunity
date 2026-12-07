import React from "react";
import { Modal, Button, Typography, Tag, Space, Divider } from "antd";
import { HeartFilled, FileProtectOutlined, ShareAltOutlined, CheckCircleFilled } from "@ant-design/icons";
import { formatVND } from "../../../types/payment";

const { Title, Paragraph } = Typography;

interface ThankYouModalProps {
  open: boolean;
  onClose: () => void;
  campaignTitle: string;
  amount: number;
  publicReceiptId?: string | null;
  onViewReceipt?: () => void;
  onShare?: () => void;
}

export const ThankYouModal: React.FC<ThankYouModalProps> = ({
  open,
  onClose,
  campaignTitle,
  amount,
  publicReceiptId,
  onViewReceipt,
  onShare,
}) => {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      width={500}
      className="rounded-3xl overflow-hidden"
    >
      <div className="text-center py-6 px-2 space-y-5">
        <div className="relative inline-block">
          <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-[#0D9488] to-[#14B8A6] flex items-center justify-center text-white text-3xl mx-auto shadow-lg shadow-teal-500/30 animate-pulse">
            <HeartFilled />
          </div>
          <div className="absolute -bottom-1 -right-1 bg-white rounded-full p-1 text-emerald-500 text-lg shadow-xs">
            <CheckCircleFilled />
          </div>
        </div>

        <div>
          <Title level={3} className="!mb-2 !text-[#163B40] font-black tracking-tight">
            Cảm ơn nhà tài trợ đã góp sức!
          </Title>
          <Paragraph className="text-slate-600 text-sm leading-relaxed max-w-sm mx-auto">
            Sự sẻ chia của bạn đang góp phần giúp các em học sinh có thêm cơ hội đến trường. Edunity trân trọng từng đóng góp của bạn.
          </Paragraph>
        </div>

        {/* Transaction Summary Card */}
        <div className="bg-[#F0FDFA] border border-[#99F6E4] rounded-2xl p-4 text-left space-y-2.5">
          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-500">Chiến dịch:</span>
            <span className="font-semibold text-slate-800 text-right max-w-[240px] truncate">
              {campaignTitle}
            </span>
          </div>

          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-500">Số tiền ủng hộ:</span>
            <span className="font-black text-lg text-[#0D9488]">
              {formatVND(amount)}
            </span>
          </div>

          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-500">Trạng thái:</span>
            <Tag color="success" className="font-bold border-0 px-2 py-0.5 rounded-full">
              Đã ghi nhận vào quỹ
            </Tag>
          </div>

          {publicReceiptId && (
            <div className="flex justify-between items-center text-xs pt-2 border-t border-[#CCFBF1]">
              <span className="text-slate-500">Mã biên nhận:</span>
              <span className="font-mono font-bold text-slate-800 bg-white px-2 py-0.5 rounded border border-[#CCFBF1]">
                {publicReceiptId}
              </span>
            </div>
          )}
        </div>

        <Divider className="my-3 border-slate-200/60" />

        <Space direction="vertical" className="w-full" size="middle">
          {onViewReceipt && publicReceiptId && (
            <Button
              type="primary"
              icon={<FileProtectOutlined />}
              onClick={onViewReceipt}
              block
              className="h-11 rounded-xl bg-[#0D9488] hover:bg-[#0B746C] font-bold border-none shadow-xs"
            >
              Xem biên nhận đóng góp
            </Button>
          )}

          <div className="grid grid-cols-2 gap-3">
            {onShare && (
              <Button
                icon={<ShareAltOutlined />}
                onClick={onShare}
                block
                className="h-10 rounded-xl border-slate-300 font-medium"
              >
                Chia sẻ chiến dịch
              </Button>
            )}
            <Button
              onClick={onClose}
              block
              className="h-10 rounded-xl border-slate-300 font-medium"
            >
              Quay lại chiến dịch
            </Button>
          </div>
        </Space>
      </div>
    </Modal>
  );
};

export default ThankYouModal;
