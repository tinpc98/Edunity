import type { ScholarshipCampaign } from "../types/campaign";

/**
 * Application window of a campaign, derived the same way as the backend
 * (campaignService.isAcceptingApplications): status OPEN_FOR_FUNDING + applicationStart/End.
 */
export type ApplicationPhase = "UPCOMING" | "OPEN" | "ENDED" | "CLOSED";

export const APPLICATION_PHASE_LABELS: Record<ApplicationPhase, string> = {
  UPCOMING: "Sắp mở nhận hồ sơ",
  OPEN: "Đang nhận hồ sơ",
  ENDED: "Hết hạn nhận hồ sơ",
  CLOSED: "Đã đóng",
};

export const APPLICATION_PHASE_COLORS: Record<ApplicationPhase, string> = {
  UPCOMING: "blue",
  OPEN: "green",
  ENDED: "default",
  CLOSED: "red",
};

export function getApplicationPhase(campaign: ScholarshipCampaign, now: Date = new Date()): ApplicationPhase {
  if (campaign.status === "CLOSED") return "CLOSED";
  if (campaign.isAcceptingApplications) return "OPEN";
  if (campaign.applicationStart && new Date(campaign.applicationStart) > now) return "UPCOMING";
  return "ENDED";
}

export interface CampaignDisplayStatus {
  label: string;
  color: string;
  phaseKey:
    | "DRAFT"
    | "REPORT_PUBLISHED"
    | "DISBURSED"
    | "IN_SELECTION"
    | "APPLICATIONS_OPEN"
    | "FUNDING_OPEN"
    | "PAUSED"
    | "UPCOMING"
    | "CLOSED";
  isFundingOpen: boolean;
  isFundingClosed: boolean;
  isFundingUpcoming: boolean;
  isFundingPaused: boolean;
  isApplicationsOpen: boolean;
  isApplicationsClosed: boolean;
}

/**
 * Derive accurate Vietnamese status tag reflecting fundraising, pause, application window,
 * selection, award disbursement, and public report publication phases.
 */
export function getCampaignDisplayStatus(
  campaign: Pick<
    ScholarshipCampaign,
    | "status"
    | "awardStatus"
    | "isReportPublished"
    | "fundingStatus"
    | "applicationStatus"
    | "fundingClosed"
    | "applicationClosed"
    | "isFundingPaused"
    | "isApplicationPaused"
    | "isAcceptingFunding"
    | "isAcceptingApplications"
    | "fundingStart"
    | "fundingEnd"
    | "applicationStart"
    | "applicationEnd"
  >,
  now: Date = new Date()
): CampaignDisplayStatus {
  const emptyFlags = {
    isFundingOpen: false,
    isFundingClosed: true,
    isFundingUpcoming: false,
    isFundingPaused: false,
    isApplicationsOpen: false,
    isApplicationsClosed: true,
  };

  if (campaign.status === "DRAFT") {
    return {
      label: "Bản nháp",
      color: "default",
      phaseKey: "DRAFT",
      ...emptyFlags,
      isFundingClosed: false,
      isApplicationsClosed: false,
    };
  }

  const nowMs = now.getTime();
  const isClosedCampaign = campaign.status === "CLOSED";
  const isFundingClosed = Boolean(
    isClosedCampaign ||
      campaign.fundingClosed ||
      campaign.fundingStatus === "CLOSED" ||
      (campaign.fundingEnd && new Date(campaign.fundingEnd).getTime() <= nowMs)
  );
  const isFundingUpcoming = Boolean(
    !isFundingClosed &&
      (campaign.fundingStatus === "NOT_STARTED" ||
        (campaign.fundingStart && new Date(campaign.fundingStart).getTime() > nowMs))
  );
  const isFundingPaused = Boolean(
    !isFundingClosed &&
      !isFundingUpcoming &&
      (campaign.isFundingPaused || campaign.fundingStatus === "PAUSED")
  );
  const isFundingOpen = Boolean(
    !isClosedCampaign &&
      !isFundingClosed &&
      !isFundingUpcoming &&
      !isFundingPaused &&
      (campaign.isAcceptingFunding || campaign.fundingStatus === "OPEN")
  );

  const isApplicationsClosed = Boolean(
    isClosedCampaign ||
      campaign.applicationClosed ||
      campaign.applicationStatus === "CLOSED" ||
      (campaign.applicationEnd && new Date(campaign.applicationEnd).getTime() <= nowMs)
  );
  const isApplicationsUpcoming = Boolean(
    !isApplicationsClosed &&
      (campaign.applicationStatus === "NOT_STARTED" ||
        (campaign.applicationStart && new Date(campaign.applicationStart).getTime() > nowMs))
  );
  const isApplicationsPaused = Boolean(
    !isApplicationsClosed &&
      !isApplicationsUpcoming &&
      (campaign.isApplicationPaused || campaign.applicationStatus === "PAUSED")
  );
  const isApplicationsOpen = Boolean(
    !isClosedCampaign &&
      !isApplicationsClosed &&
      !isApplicationsUpcoming &&
      !isApplicationsPaused &&
      (campaign.isAcceptingApplications || campaign.applicationStatus === "OPEN")
  );

  const flags = {
    isFundingOpen,
    isFundingClosed,
    isFundingUpcoming,
    isFundingPaused,
    isApplicationsOpen,
    isApplicationsClosed,
  };

  if (campaign.isReportPublished) {
    return { label: "Đã công bố kết quả", color: "cyan", phaseKey: "REPORT_PUBLISHED", ...flags };
  }
  if (campaign.awardStatus === "DISBURSED" || campaign.awardStatus === "PARTIALLY_DISBURSED") {
    return { label: "Đã trao học bổng", color: "green", phaseKey: "DISBURSED", ...flags };
  }
  if (campaign.awardStatus === "IN_SELECTION" || campaign.awardStatus === "BATCH_LOCKED") {
    return { label: "Đang xét chọn", color: "gold", phaseKey: "IN_SELECTION", ...flags };
  }
  if (isFundingPaused || isApplicationsPaused) {
    return { label: "Tạm dừng", color: "orange", phaseKey: "PAUSED", ...flags };
  }
  if (isApplicationsOpen && isFundingOpen) {
    return {
      label: "Đang gây quỹ & nhận hồ sơ",
      color: "green",
      phaseKey: "APPLICATIONS_OPEN",
      ...flags,
    };
  }
  if (isApplicationsOpen) {
    return { label: "Đang nhận hồ sơ", color: "cyan", phaseKey: "APPLICATIONS_OPEN", ...flags };
  }
  if (isFundingOpen) {
    return { label: "Đang gây quỹ", color: "green", phaseKey: "FUNDING_OPEN", ...flags };
  }
  if (isFundingUpcoming || isApplicationsUpcoming) {
    return {
      label: isFundingUpcoming ? "Sắp mở gây quỹ" : "Chờ mở nhận hồ sơ",
      color: "blue",
      phaseKey: "UPCOMING",
      ...flags,
    };
  }
  if (isClosedCampaign || (isFundingClosed && isApplicationsClosed)) {
    return { label: "Đang xét chọn", color: "gold", phaseKey: "IN_SELECTION", ...flags };
  }
  return { label: "Đang hoạt động", color: "cyan", phaseKey: "FUNDING_OPEN", ...flags };
}

/** Whole days left until `date` (0 on the last day), or null when there is no date. */
export function daysUntil(date: string | null | undefined, now: Date = new Date()): number | null {
  if (!date) return null;
  const target = new Date(date).getTime();
  if (Number.isNaN(target)) return null;
  return Math.max(0, Math.ceil((target - now.getTime()) / (24 * 60 * 60 * 1000)));
}

export function formatDateVN(date: string | null | undefined): string {
  if (!date) return "Chưa xác định";
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? "Chưa xác định" : d.toLocaleDateString("vi-VN");
}

/** 3.200.000.000 → "3,2 Tỷ", 2.000.000 → "2 Tr". */
export function formatCompactVND(amount: number): string {
  const format = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
  if (amount >= 1_000_000_000) return `${format(amount / 1_000_000_000)} Tỷ`;
  if (amount >= 1_000_000) return `${format(amount / 1_000_000)} Tr`;
  return `${amount.toLocaleString("vi-VN")} đ`;
}
