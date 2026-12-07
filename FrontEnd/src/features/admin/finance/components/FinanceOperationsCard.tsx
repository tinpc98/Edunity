import {
  SyncOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  WalletOutlined,
  ArrowRightOutlined,
  BankOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import type { FinanceOperationsSummary } from "../../../../types/payment";
import { formatVND } from "../../../../types/payment";
import { ROUTES } from "../../../../routes/routePaths";
import AdminStatusBadge from "../../../../components/admin/AdminStatusBadge";

interface FinanceOperationsCardProps {
  operations?: FinanceOperationsSummary;
  teacherEarnings?: {
    pending: string;
    available: string;
    paidOut: string;
  };
}

export default function FinanceOperationsCard({
  operations,
  teacherEarnings,
}: FinanceOperationsCardProps) {
  const syncStatus = operations?.syncStatus || "Đang hoạt động";
  const syncStatusType = operations?.syncStatusType || "success";
  const badgeType =
    syncStatusType === "success"
      ? "success"
      : syncStatusType === "error"
      ? "error"
      : "neutral";

  return (
    <div className="bg-white rounded-2xl border border-[#D6E5E2] p-5 shadow-sm flex flex-col justify-between h-full">
      {/* Header */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#E5F5F1] flex items-center justify-center text-[#0F766E] text-base shrink-0">
              <SyncOutlined spin={operations?.isRunning} />
            </span>
            <span className="font-bold text-[#163B40] text-sm sm:text-base truncate">
              Vận hành & Thù lao giáo viên
            </span>
          </div>
          <AdminStatusBadge
            label={syncStatus}
            type={badgeType}
            pulse={syncStatusType !== "neutral"}
          />
        </div>
        <span className="text-xs text-[#64748B] block mt-0.5">
          Tiến trình hạch toán tự động và nghĩa vụ thù lao giảng viên
        </span>
      </div>

      {/* Sổ cái thù lao giáo viên — Khối phụ tinh gọn */}
      <div className="p-3.5 rounded-xl bg-[#F5FAF9] border border-[#D6E5E2] space-y-2.5 my-3">
        <div className="flex items-center justify-between text-xs font-bold text-[#163B40]">
          <span className="flex items-center gap-1.5">
            <WalletOutlined className="text-[#0F766E]" />
            <span>Sổ cái thù lao giáo viên</span>
          </span>
          <Link
            to={ROUTES.ADMIN.PAYOUTS}
            className="text-[11px] text-[#0F766E] hover:underline inline-flex items-center gap-0.5 font-bold"
          >
            <span>Xem rút tiền</span>
            <ArrowRightOutlined className="text-[9px]" />
          </Link>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center pt-1.5 border-t border-[#D6E5E2]/70">
          <div className="p-2 bg-white rounded-xl border border-[#D6E5E2]">
            <span className="text-[11px] font-medium text-[#64748B] block">Tạm giữ</span>
            <span className="text-xs font-bold text-[#B45309] tabular-nums truncate block mt-0.5">
              {formatVND(teacherEarnings?.pending || "0")}
            </span>
          </div>
          <div className="p-2 bg-white rounded-xl border border-[#D6E5E2]">
            <span className="text-[11px] font-medium text-[#64748B] block">Khả dụng</span>
            <span className="text-xs font-bold text-[#0F766E] tabular-nums truncate block mt-0.5">
              {formatVND(teacherEarnings?.available || "0")}
            </span>
          </div>
          <div className="p-2 bg-white rounded-xl border border-[#D6E5E2]">
            <span className="text-[11px] font-medium text-[#64748B] block">Đã chi</span>
            <span className="text-xs font-bold text-[#163B40] tabular-nums truncate block mt-0.5">
              {formatVND(teacherEarnings?.paidOut || "0")}
            </span>
          </div>
        </div>
      </div>

      {/* Operational Metrics List */}
      <div className="space-y-2 mb-3 text-xs">
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F5FAF9] border border-[#E6F0EE]">
          <span className="flex items-center gap-1.5 text-[#163B40] font-medium">
            <CheckCircleOutlined className="text-[#0F766E]" />
            <span>Giao dịch ngân hàng đã xử lý:</span>
          </span>
          <span className="font-bold tabular-nums text-[#0F766E]">
            {operations?.processedCount || 0}
          </span>
        </div>

        <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F5FAF9] border border-[#E6F0EE]">
          <span className="flex items-center gap-1.5 text-[#64748B] font-medium">
            <SyncOutlined className="text-[#64748B]" />
            <span>Hàng đợi chờ hạch toán:</span>
          </span>
          <span className="font-bold tabular-nums text-[#163B40]">
            {operations?.pendingCount || 0} sự kiện
          </span>
        </div>

        {operations && operations.attentionCount > 0 ? (
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#FFF1F2] border border-[#FECDD3]">
            <span className="flex items-center gap-1.5 text-[#BE123C] font-medium">
              <ExclamationCircleOutlined className="text-[#BE123C]" />
              <span>Sự kiện lỗi cần kiểm tra:</span>
            </span>
            <span className="font-bold tabular-nums text-[#BE123C]">
              {operations.attentionCount} sự kiện
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F5FAF9] border border-[#E6F0EE]">
            <span className="flex items-center gap-1.5 text-[#64748B] font-medium">
              <CheckCircleOutlined className="text-[#0F766E]" />
              <span>Sự kiện lỗi cần kiểm tra:</span>
            </span>
            <span className="font-bold text-[#0F766E] tabular-nums">0 sự kiện</span>
          </div>
        )}
      </div>

      {/* Bottom Link */}
      <div className="pt-2.5 border-t border-[#F0F8F6] flex items-center justify-between text-xs">
        <Link
          to={ROUTES.ADMIN.BANK_EVENTS}
          className="font-bold text-[#64748B] hover:text-[#0F766E] inline-flex items-center gap-1"
        >
          <BankOutlined />
          <span>Theo dõi cổng thanh toán & ngân hàng</span>
          <ArrowRightOutlined className="text-[10px]" />
        </Link>
      </div>
    </div>
  );
}
