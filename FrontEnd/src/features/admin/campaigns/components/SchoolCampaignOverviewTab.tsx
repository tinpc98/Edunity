import { useState, type ReactNode } from "react";
import { Alert, Button, Progress, Tag } from "antd";
import {
  BankOutlined,
  BarChartOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DollarCircleOutlined,
  FileTextOutlined,
  GiftOutlined,
  PieChartOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import AdminKpiCard from "../../../../components/admin/AdminKpiCard";
import type { ScholarshipCampaign } from "../../../../types/campaign";
import { formatVND } from "../../../../types/payment";
import type { AdminNominationOverview } from "../../../../services/scholarshipNomination.service";

interface SchoolCampaignOverviewTabProps {
  campaign: ScholarshipCampaign;
  overview?: AdminNominationOverview;
  isOverviewError: boolean;
  onRetryOverview: () => void;
  lifecycleControls?: ReactNode;
}

export function SchoolCampaignOverviewTab({
  campaign,
  overview,
  isOverviewError,
  onRetryOverview,
  lifecycleControls,
}: SchoolCampaignOverviewTabProps) {
  const [nowMs] = useState(() => Date.now());
  const netEligibleFund = overview?.netEligibleFund ?? campaign.netEligibleFund ?? campaign.fundedAmount ?? 0;
  const targetBudget = campaign.targetBudget ?? 0;
  const awardPerStudent = campaign.awardAmountPerStudent ?? 0;
  const fundingEnded = Boolean(
    overview?.fundingEnded ||
      campaign.fundingClosed ||
      campaign.fundingStatus === "CLOSED" ||
      campaign.status === "CLOSED" ||
      (campaign.fundingEnd && new Date(campaign.fundingEnd).getTime() <= nowMs)
  );
  const officialSlots = fundingEnded
    ? overview?.officialSlots ?? campaign.officialSlotCount ?? campaign.projectedSlots ?? 0
    : campaign.officialSlotCount ?? null;

  const organizations = overview?.organizations ?? [];
  const totalSchools = organizations.length;
  const completedSchools = overview?.completedSchools ?? 0;

  // Scholarship progress metrics (directly from server helpers)
  const allocatedQuota = overview?.totalQuota ?? 0;
  const nominatedTotal = organizations.reduce((sum, org) => sum + (org.nominatedCount || 0), 0);
  const acceptedTotal = overview?.acceptedCount ?? 0;
  const awardedTotal = campaign.awardedScholarshipCount ?? 0;
  const slotDenominator = Math.max(
    officialSlots ?? campaign.expectedSlots ?? 0,
    allocatedQuota,
    nominatedTotal,
    acceptedTotal,
    awardedTotal,
    1
  );

  const scholarshipBars = [
    { key: "allocated", label: "Đã phân bổ", value: allocatedQuota, color: "#0D9488", bg: "bg-[#0D9488]" },
    { key: "nominated", label: "Đã đề cử", value: nominatedTotal, color: "#14B8A6", bg: "bg-[#14B8A6]" },
    { key: "accepted", label: "Đã chấp nhận", value: acceptedTotal, color: "#0F766E", bg: "bg-[#0F766E]" },
    { key: "awarded", label: "Đã cấp", value: awardedTotal, color: "#10B981", bg: "bg-[#10B981]" },
  ];

  // School progress donut breakdown
  const completedSchoolCount = organizations.filter((o) => o.complete).length;
  const reviewingSchoolCount = organizations.filter(
    (o) => !o.complete && (o.status === "SUBMITTED" || o.status === "ADMIN_REVIEWING")
  ).length;
  const revisionSchoolCount = organizations.filter((o) => !o.complete && o.status === "REVISION_REQUIRED").length;
  const pendingSchoolCount = Math.max(
    0,
    totalSchools - completedSchoolCount - reviewingSchoolCount - revisionSchoolCount
  );

  const donutSegments = [
    { key: "completed", label: "Đã hoàn tất nghiệm thu", count: completedSchoolCount, stroke: "#0D9488", dot: "bg-[#0D9488]" },
    { key: "reviewing", label: "Đã gửi / Đang kiểm tra", count: reviewingSchoolCount, stroke: "#14B8A6", dot: "bg-[#14B8A6]" },
    { key: "revision", label: "Yêu cầu chỉnh sửa", count: revisionSchoolCount, stroke: "#F59E0B", dot: "bg-[#F59E0B]" },
    { key: "pending", label: "Chưa gửi danh sách", count: pendingSchoolCount, stroke: "#CBD5E1", dot: "bg-slate-300" },
  ];

  const donutSize = 168;
  const strokeWidth = 22;
  const radius = (donutSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Timeline stages & current active step calculation
  const isDraft = campaign.status === "DRAFT";
  const isReconciled = Boolean(campaign.fundingReconciledAt);
  const hasQuotas = allocatedQuota > 0;
  const allSchoolsComplete = totalSchools > 0 && completedSchools === totalSchools;
  const isNominationClosed = Boolean(
    campaign.applicationClosed ||
      campaign.applicationStatus === "CLOSED" ||
      campaign.status === "CLOSED" ||
      (campaign.applicationEnd && new Date(campaign.applicationEnd).getTime() <= nowMs)
  );
  const isDisbursed =
    campaign.awardStatus === "DISBURSED" ||
    campaign.awardStatus === "PARTIALLY_DISBURSED" ||
    (awardedTotal > 0 && allSchoolsComplete);
  const isReportPublished = Boolean(campaign.isReportPublished);

  let currentStageIndex = 0;
  if (isDraft || !fundingEnded) {
    currentStageIndex = 0;
  } else if (!isReconciled || !hasQuotas) {
    currentStageIndex = 1;
  } else if (!allSchoolsComplete || !isNominationClosed) {
    currentStageIndex = 2;
  } else if (!isDisbursed) {
    currentStageIndex = 3;
  } else if (!isReportPublished) {
    currentStageIndex = 4;
  } else {
    currentStageIndex = 5; // all completed
  }

  const timelineStages = [
    {
      title: "Gây quỹ tài trợ",
      subtitle:
        campaign.fundingStart && campaign.fundingEnd
          ? `${dayjs(campaign.fundingStart).format("DD/MM/YYYY")} – ${dayjs(campaign.fundingEnd).format("DD/MM/YYYY")}`
          : "Chưa cấu hình lịch",
      detail: isDraft ? "Đang ở trạng thái bản nháp" : fundingEnded ? "Đã kết thúc kêu gọi" : "Đang mở nhận đóng góp",
    },
    {
      title: "Đối soát & Phân bổ suất",
      subtitle: isReconciled
        ? `Chốt quỹ ${dayjs(campaign.fundingReconciledAt).format("DD/MM/YYYY")}`
        : "Sau khi đóng cổng gây quỹ",
      detail: hasQuotas
        ? `Đã phân bổ ${allocatedQuota}/${officialSlots ?? campaign.expectedSlots} suất cho ${totalSchools} trường`
        : isReconciled
          ? "Đã đối soát quỹ · Chờ phân bổ trường"
          : "Chờ đối soát ngân sách",
    },
    {
      title: "Đề cử & Nghiệm thu",
      subtitle:
        campaign.applicationStart && campaign.applicationEnd
          ? `${dayjs(campaign.applicationStart).format("DD/MM/YYYY")} – ${dayjs(campaign.applicationEnd).format("DD/MM/YYYY")}`
          : "Theo lịch đề cử",
      detail:
        totalSchools > 0
          ? `${completedSchools}/${totalSchools} trường hoàn tất · ${acceptedTotal} hồ sơ được duyệt`
          : "Chờ gửi chỉ tiêu về trường",
    },
    {
      title: "Chốt & Cấp học bổng",
      subtitle:
        campaign.awardStatus === "BATCH_LOCKED"
          ? "Đã khóa ngân sách chờ giải ngân"
          : isDisbursed
            ? `Đã cấp ${awardedTotal} suất học bổng`
            : "Sau khi các trường hoàn tất",
      detail: isDisbursed
        ? "Hoàn tất trao học bổng"
        : allSchoolsComplete && isNominationClosed
          ? "Sẵn sàng chốt danh sách & cấp học bổng"
          : "Chờ hoàn tất nghiệm thu toàn chiến dịch",
    },
    {
      title: "Báo cáo minh bạch",
      subtitle: isReportPublished ? "Đã công bố công khai" : "Tổng kết chiến dịch",
      detail: isReportPublished ? "Nhà tài trợ có thể tra cứu báo cáo" : "Thực hiện sau khi cấp học bổng",
    },
  ];

  const scopeLabels = [
    ...(campaign.scopeDetail?.categories || []).map((entry) => `Danh mục: ${entry.name}`),
    ...(campaign.scopeDetail?.subjects || []).map((entry) => `Môn học: ${entry.name}`),
    ...(campaign.scopeDetail?.courses || []).map((entry) => `Khóa học: ${entry.title}`),
  ];

  let cumulativeFraction = 0;

  return (
    <div className="space-y-5 pt-2">
      {isOverviewError && (
        <Alert
          type="error"
          showIcon
          title="Không tải được tiến độ phân bổ nhà trường"
          action={<Button size="small" onClick={onRetryOverview}>Thử lại</Button>}
        />
      )}

      {/* 1. 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <AdminKpiCard
          title="Quỹ thực nhận"
          value={formatVND(netEligibleFund)}
          icon={<DollarCircleOutlined />}
          detail={`Mục tiêu: ${formatVND(targetBudget)}`}
          variant="teal"
        />
        <AdminKpiCard
          title="Giá trị mỗi suất"
          value={formatVND(awardPerStudent)}
          icon={<GiftOutlined />}
          detail={`Hiệu lực ${campaign.entitlementValidityDays ?? 180} ngày sau cấp`}
          variant="sky"
        />
        <AdminKpiCard
          title="Số suất chính thức"
          value={officialSlots !== null ? `${officialSlots} suất` : "Chờ chốt quỹ"}
          icon={<TrophyOutlined />}
          detail={`Quy mô dự kiến: ${campaign.expectedSlots} suất`}
          variant="mint"
        />
        <AdminKpiCard
          title="Số trường tham gia"
          value={`${totalSchools} trường`}
          icon={<BankOutlined />}
          detail={totalSchools > 0 ? `${completedSchools}/${totalSchools} trường đã hoàn tất` : "Chưa phân bổ trường"}
          variant="teal"
        />
      </div>

      {/* 2. Fundraising Progress Bar */}
      <div className="rounded-2xl border border-[#D6E5E2] bg-gradient-to-r from-[#F5FAF9] to-white p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#163B40] text-sm sm:text-base">Tiến độ huy động quỹ học bổng</span>
            <Tag
              color={isReconciled ? "success" : fundingEnded ? "warning" : "processing"}
              icon={isReconciled ? <CheckCircleOutlined /> : undefined}
              className="m-0 rounded-full px-2.5 font-medium text-xs"
            >
              {isReconciled
                ? "Đã đối soát ngân sách"
                : fundingEnded
                  ? "Đã kết thúc kêu gọi · Chờ đối soát"
                  : "Đang gây quỹ"}
            </Tag>
          </div>
          <span className="text-sm font-extrabold text-[#0F766E] tabular-nums">
            {campaign.fundingProgress ?? 0}% mục tiêu
          </span>
        </div>

        <Progress
          percent={campaign.fundingProgress ?? 0}
          showInfo={false}
          strokeColor={{ "0%": "#0D9488", "100%": "#0F766E" }}
          railColor="#E2E8F0"
          size={["100%", 12]}
        />

        <div className="flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm">
          <div>
            <span className="text-[#64748B]">Số tiền thực nhận: </span>
            <strong className="text-[#163B40] tabular-nums">{formatVND(netEligibleFund)}</strong>
          </div>
          <div>
            <span className="text-[#64748B]">Mục tiêu gây quỹ: </span>
            <strong className="text-[#163B40] tabular-nums">{formatVND(targetBudget)}</strong>
          </div>
        </div>
      </div>

      {/* 3. Two Side-by-Side Charts on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Scholarship Progress Bar Chart */}
        <div className="rounded-2xl border border-[#D6E5E2] bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#E5F5F1] flex items-center justify-center text-[#0F766E]">
                  <BarChartOutlined />
                </span>
                <span className="font-bold text-[#163B40] text-sm sm:text-base">Tiến độ suất học bổng</span>
              </div>
              <span className="text-xs font-semibold text-[#0F766E] bg-[#F5FAF9] border border-[#D6E5E2] px-2.5 py-0.5 rounded-full">
                Định mức: {officialSlots ?? campaign.expectedSlots} suất
              </span>
            </div>
            <p className="text-xs text-[#64748B] m-0 mb-5">
              Đối chiếu số lượng suất qua từng bước phân bổ, đề cử, nghiệm thu và cấp phát
            </p>
          </div>

          <div className="space-y-4 my-auto">
            {scholarshipBars.map((bar) => {
              const pct = Math.min(100, Math.round((bar.value / slotDenominator) * 100));
              return (
                <div key={bar.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <span className="font-semibold text-[#163B40]">{bar.label}</span>
                    <span className="tabular-nums font-bold" style={{ color: bar.color }}>
                      {bar.value} suất{" "}
                      <span className="text-[11px] font-normal text-[#64748B]">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${bar.bg}`}
                      style={{ width: `${bar.value > 0 ? Math.max(pct, 4) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 pt-3 border-t border-[#F0F8F6] flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
            <span>Còn chưa phân bổ: <strong className="text-[#163B40]">{overview?.remainingSlots ?? 0} suất</strong></span>
            <span>Suất trả lại / thu hồi khả dụng: <strong className="text-[#0F766E]">{overview?.returnedSlotsAvailable ?? 0} suất</strong></span>
          </div>
        </div>

        {/* Right: School Progress Donut Chart */}
        <div className="rounded-2xl border border-[#D6E5E2] bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-1">
              <span className="w-8 h-8 rounded-xl bg-[#E5F5F1] flex items-center justify-center text-[#0F766E]">
                <PieChartOutlined />
              </span>
              <span className="font-bold text-[#163B40] text-sm sm:text-base">Tiến độ nhà trường đối tác</span>
            </div>
            <p className="text-xs text-[#64748B] m-0">
              Trạng thái gửi công văn và nghiệm thu danh sách ứng viên của các trường
            </p>
          </div>

          {totalSchools === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center rounded-xl bg-[#F5FAF9] border border-dashed border-[#D6E5E2] text-[#64748B] text-xs my-4">
              <BankOutlined className="text-2xl text-[#0D9488] mb-1.5" />
              <span className="font-semibold">Chưa có nhà trường được phân bổ trong chiến dịch</span>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-6 my-4">
              <div className="relative flex items-center justify-center shrink-0">
                <svg width={donutSize} height={donutSize} className="transform -rotate-90">
                  <circle
                    cx={donutSize / 2}
                    cy={donutSize / 2}
                    r={radius}
                    fill="transparent"
                    stroke="#F1F5F9"
                    strokeWidth={strokeWidth}
                  />
                  {donutSegments.map((seg) => {
                    if (seg.count <= 0) return null;
                    const fraction = seg.count / totalSchools;
                    const dash = fraction * circumference;
                    const offset = circumference * (1 - cumulativeFraction);
                    cumulativeFraction += fraction;
                    return (
                      <circle
                        key={seg.key}
                        cx={donutSize / 2}
                        cy={donutSize / 2}
                        r={radius}
                        fill="transparent"
                        stroke={seg.stroke}
                        strokeWidth={strokeWidth}
                        strokeDasharray={`${dash} ${circumference}`}
                        strokeDashoffset={offset - circumference}
                        className="transition-all duration-500"
                      />
                    );
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                  <span className="text-xl font-extrabold text-[#163B40] tabular-nums leading-none">
                    {completedSchools}/{totalSchools}
                  </span>
                  <span className="text-[11px] font-semibold text-[#64748B] mt-1">trường hoàn tất</span>
                </div>
              </div>

              <div className="w-full space-y-2.5 text-xs">
                {donutSegments.map((seg) => {
                  const pct = totalSchools > 0 ? Math.round((seg.count / totalSchools) * 100) : 0;
                  return (
                    <div key={seg.key} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 font-medium text-[#163B40]">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${seg.dot}`} />
                        <span>{seg.label}</span>
                      </span>
                      <span className="tabular-nums font-bold text-[#163B40] whitespace-nowrap">
                        {seg.count} <span className="font-normal text-[#64748B]">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-[#F0F8F6] text-xs text-[#64748B] flex items-center justify-between">
            <span>Tổng trường được giao chỉ tiêu: <strong className="text-[#163B40]">{totalSchools}</strong></span>
            <span>Tỷ lệ hoàn tất: <strong className="text-[#0D9488]">{totalSchools > 0 ? Math.round((completedSchools / totalSchools) * 100) : 0}%</strong></span>
          </div>
        </div>
      </div>

      {/* 4. Campaign Execution Timeline */}
      <div className="rounded-2xl border border-[#D6E5E2] bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#E5F5F1] flex items-center justify-center text-[#0F766E]">
              <ClockCircleOutlined />
            </span>
            <div>
              <div className="font-bold text-[#163B40] text-sm sm:text-base">Lộ trình thực hiện chiến dịch</div>
              <div className="text-xs text-[#64748B]">Theo dõi tiến trình vận hành thực tế và giai đoạn hiện tại</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {timelineStages.map((stage, idx) => {
            const isCompleted = idx < currentStageIndex;
            const isCurrent = idx === currentStageIndex;
            return (
              <div
                key={stage.title}
                className={`relative rounded-xl border p-3.5 transition-all ${
                  isCurrent
                    ? "border-[#0D9488] bg-[#F0FDFA] shadow-xs ring-1 ring-[#0D9488]/30"
                    : isCompleted
                      ? "border-[#D6E5E2] bg-[#F5FAF9]/70"
                      : "border-slate-200 bg-slate-50/50 opacity-80"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                      isCurrent
                        ? "bg-[#0D9488] text-white"
                        : isCompleted
                          ? "bg-[#CCFBF1] text-[#0F766E]"
                          : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {isCompleted ? <CheckCircleFilled /> : idx + 1}
                  </span>
                  {isCurrent && (
                    <span className="text-[11px] font-bold text-[#0F766E] bg-[#CCFBF1] px-2 py-0.5 rounded-full">
                      Bước hiện tại
                    </span>
                  )}
                  {isCompleted && (
                    <span className="text-[11px] font-medium text-[#0D9488]">Hoàn thành</span>
                  )}
                </div>
                <div className="font-bold text-xs sm:text-sm text-[#163B40] leading-snug">{stage.title}</div>
                <div className="text-[11px] text-[#0F766E] font-medium mt-1">{stage.subtitle}</div>
                <div className="text-[11px] text-[#64748B] mt-1 leading-relaxed">{stage.detail}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. Program Information Section */}
      <div className="rounded-2xl border border-[#D6E5E2] bg-white p-5 shadow-xs space-y-5">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-[#E5F5F1] flex items-center justify-center text-[#0F766E]">
            <FileTextOutlined />
          </span>
          <div>
            <div className="font-bold text-[#163B40] text-sm sm:text-base">Thông tin chương trình học bổng</div>
            <div className="text-xs text-[#64748B]">Đối tượng, điều kiện xét chọn, phạm vi áp dụng và nội dung giới thiệu</div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#F5FAF9]/70 border border-[#D6E5E2] p-4 space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">Đối tượng thụ hưởng</div>
            <p className="text-sm text-[#163B40] m-0 whitespace-pre-line leading-relaxed">
              {campaign.targetAudience || "Chưa cập nhật đối tượng cụ thể."}
            </p>
          </div>

          <div className="rounded-xl bg-[#F5FAF9]/70 border border-[#D6E5E2] p-4 space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">Điều kiện nhận học bổng</div>
            <p className="text-sm text-[#163B40] m-0 whitespace-pre-line leading-relaxed">
              {campaign.eligibilityCriteria || "Theo quy chế đề cử học bổng của chiến dịch."}
            </p>
          </div>

          {scopeLabels.length > 0 && (
            <div className="rounded-xl bg-slate-50/80 border border-slate-200 p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Phạm vi áp dụng học bổng</div>
              <div className="flex flex-wrap gap-1.5">
                {scopeLabels.map((item) => (
                  <Tag key={item} className="m-0 rounded-lg border-[#D6E5E2] bg-white text-[#163B40] font-medium">
                    {item}
                  </Tag>
                ))}
              </div>
            </div>
          )}

          <div
            className={`rounded-xl bg-slate-50/80 border border-slate-200 p-4 space-y-1.5 text-xs sm:text-sm ${
              scopeLabels.length === 0 ? "md:col-span-2" : ""
            }`}
          >
            <div className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
              <CalendarOutlined />
              <span>Thời hạn & Khung thời gian</span>
            </div>
            <div className="text-[#163B40]">
              <span className="text-[#64748B]">Thời hạn sử dụng học bổng: </span>
              <strong>{campaign.entitlementValidityDays ?? 180} ngày</strong> kể từ thời điểm cấp
              {scopeLabels.length === 0 && (
                <span className="text-[#0F766E] font-medium"> · Áp dụng cho mọi khóa học hỗ trợ thanh toán học bổng trên Edunity</span>
              )}
            </div>
            <div className="text-xs text-[#64748B]">
              Gây quỹ:{" "}
              <strong className="text-[#163B40]">
                {campaign.fundingStart ? dayjs(campaign.fundingStart).format("DD/MM/YYYY") : "—"} –{" "}
                {campaign.fundingEnd ? dayjs(campaign.fundingEnd).format("DD/MM/YYYY") : "—"}
              </strong>{" "}
              · Nhận đề cử:{" "}
              <strong className="text-[#163B40]">
                {campaign.applicationStart ? dayjs(campaign.applicationStart).format("DD/MM/YYYY") : "—"} –{" "}
                {campaign.applicationEnd ? dayjs(campaign.applicationEnd).format("DD/MM/YYYY") : "—"}
              </strong>
            </div>
          </div>
        </div>

        {(campaign.coverImageUrl || campaign.description) && (
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 flex flex-col sm:flex-row gap-4 items-start">
            {campaign.coverImageUrl && (
              <img
                src={campaign.coverImageUrl}
                alt="Ảnh chiến dịch"
                className="h-32 w-full sm:w-52 rounded-xl object-cover shrink-0 border border-[#D6E5E2]"
              />
            )}
            {campaign.description && (
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Mô tả chương trình</div>
                <p className="text-sm text-slate-700 m-0 whitespace-pre-wrap leading-relaxed">
                  {campaign.description}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {lifecycleControls && (
        <details className="rounded-2xl border border-[#D6E5E2] bg-white px-5 py-3.5 shadow-xs group">
          <summary className="cursor-pointer font-semibold text-sm text-[#0F766E] select-none">
            Điều khiển vòng đời gây quỹ & tiếp nhận đề cử
          </summary>
          <div className="pt-3">{lifecycleControls}</div>
        </details>
      )}
    </div>
  );
}

export default SchoolCampaignOverviewTab;
