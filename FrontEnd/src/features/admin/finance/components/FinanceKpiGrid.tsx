import {
  DollarCircleOutlined,
  HeartOutlined,
  AuditOutlined,
  ClockCircleOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  InfoCircleOutlined,
} from "@ant-design/icons";
import { Tooltip } from "antd";
import type { FinanceOverviewKpis } from "../../../../types/payment";
import { formatVND } from "../../../../types/payment";

interface FinanceKpiGridProps {
  kpis?: FinanceOverviewKpis;
}

export default function FinanceKpiGrid({ kpis }: FinanceKpiGridProps) {
  if (!kpis) return null;

  const cards = [
    {
      key: "tuitionRevenue",
      title: "Doanh thu học phí",
      tooltip: "Tổng số tiền học phí thực tế đã được xác nhận ghi danh trong kỳ lọc.",
      value: formatVND(kpis.tuitionRevenue.value || "0"),
      icon: <DollarCircleOutlined className="text-[#0F766E]" />,
      iconBg: "bg-[#E5F5F1] text-[#0F766E]",
      delta: kpis.tuitionRevenue.hasComparison ? kpis.tuitionRevenue.deltaPercent : null,
      deltaLabel: kpis.tuitionRevenue.trendLabel,
      trendDir: kpis.tuitionRevenue.trendDirection,
      subtext: kpis.tuitionRevenue.subtext || "Khoản thu học phí hợp lệ trong kỳ",
    },
    {
      key: "donationRevenue",
      title: "Quỹ tài trợ học bổng",
      tooltip: "Khoản tài trợ từ Mạnh Thường Quân được hạch toán độc lập phục vụ quỹ học bổng.",
      value: formatVND(kpis.donationRevenue.value || "0"),
      icon: <HeartOutlined className="text-[#0F766E]" />,
      iconBg: "bg-[#E5F5F1] text-[#0F766E]",
      delta: kpis.donationRevenue.hasComparison ? kpis.donationRevenue.deltaPercent : null,
      deltaLabel: kpis.donationRevenue.trendLabel,
      trendDir: kpis.donationRevenue.trendDirection,
      subtext: kpis.donationRevenue.subtext || "Nguồn quỹ học bổng độc lập",
    },
    {
      key: "reconciliationPending",
      title: "Khoản cần đối soát",
      tooltip: "Số tiền giao dịch ngân hàng đang cần kiểm tra bất thường (sai lệch, đến muộn). Tính đến hiện tại.",
      value: formatVND(kpis.reconciliationPending.value || "0"),
      icon: <AuditOutlined className="text-[#B45309]" />,
      iconBg: "bg-[#FEF3C7] text-[#B45309]",
      snapshotNote: "Thời điểm hiện tại",
      subtext: kpis.reconciliationPending.subtext || "Chờ xử lý bất thường",
    },
    {
      key: "refundLiability",
      title: "Nghĩa vụ hoàn tiền",
      tooltip: "Khoản hoàn tiền phát sinh đang chờ thực hiện hoàn trả cho học viên hoặc mạnh thường quân.",
      value: formatVND(kpis.refundLiability.value || "0"),
      icon: <ClockCircleOutlined className="text-[#BE123C]" />,
      iconBg: "bg-[#FFE4E6] text-[#BE123C]",
      snapshotNote: "Nợ phải hoàn",
      subtext: kpis.refundLiability.subtext || "Đang chờ hoàn tất",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
      {cards.map((c) => {
        return (
          <div
            key={c.key}
            className="h-full p-5 rounded-2xl bg-white border border-[#D6E5E2] shadow-sm transition-colors hover:border-[#0D9488]/40 flex flex-col justify-between"
          >
            {/* Top row: Title & Icon */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-semibold text-[#64748B] truncate">
                  {c.title}
                </span>
                <Tooltip title={c.tooltip}>
                  <InfoCircleOutlined className="text-[#94A3B8] text-xs cursor-pointer hover:text-[#0D9488] shrink-0" />
                </Tooltip>
              </div>
              <div
                className={`w-10 h-10 rounded-xl ${c.iconBg} flex items-center justify-center shrink-0 text-lg`}
              >
                {c.icon}
              </div>
            </div>

            {/* Middle row: Big Amount Value */}
            <div className="my-3">
              <div className="text-xl sm:text-2xl font-extrabold text-[#163B40] tracking-tight tabular-nums truncate">
                {c.value}
              </div>
            </div>

            {/* Bottom row: Delta trend or Snapshot status */}
            <div className="pt-2.5 border-t border-[#F0F8F6] flex flex-col gap-1">
              {c.delta !== undefined && c.delta !== null ? (
                <div className="flex items-center gap-1 text-xs font-semibold">
                  {c.trendDir === "up" ? (
                    <span className="inline-flex items-center gap-1 text-[#0F766E]">
                      <ArrowUpOutlined className="text-[10px]" />
                      <span>{c.deltaLabel}</span>
                    </span>
                  ) : c.trendDir === "down" ? (
                    <span className="inline-flex items-center gap-1 text-[#BE123C]">
                      <ArrowDownOutlined className="text-[10px]" />
                      <span>{c.deltaLabel}</span>
                    </span>
                  ) : (
                    <span className="text-[#64748B]">{c.deltaLabel}</span>
                  )}
                </div>
              ) : c.deltaLabel ? (
                <span className="text-xs text-[#64748B]">
                  {c.deltaLabel}
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-[#0F766E] bg-[#F5FAF9] border border-[#D6E5E2] px-2 py-0.5 rounded-md w-fit">
                  {c.snapshotNote}
                </span>
              )}
              <span className="text-xs text-[#64748B] truncate">
                {c.subtext}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
