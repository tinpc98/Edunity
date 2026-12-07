import dayjs, { type Dayjs } from "dayjs";

const VIETNAM_OFFSET_HOURS = 7;

/** Convert a calendar date selected in the UI to its UTC+7 boundary. */
export const toVietnamCampaignBoundary = (value: Dayjs | null | undefined, endOfDay = false): string | null => {
  if (!value?.isValid()) return null;
  const hour = endOfDay ? 16 : -VIETNAM_OFFSET_HOURS;
  return new Date(Date.UTC(
    value.year(),
    value.month(),
    value.date(),
    hour,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  )).toISOString();
};

/** Display an ISO timestamp as its Vietnam calendar date, independent of browser timezone. */
export const fromVietnamCampaignTimestamp = (value: string | Date | null | undefined): Dayjs | null => {
  if (!value) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  return year && month && day ? dayjs(`${year}-${month}-${day}`) : null;
};

/**
 * Returns the Vietnam calendar date formatted as YYYY-MM-DD for date-only comparison.
 */
export const getVietnamDateKey = (value: Dayjs | Date | string | null | undefined): string | null => {
  if (!value) return null;
  const d = dayjs.isDayjs(value) ? value.toDate() : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
};

export interface CampaignDateValidationResult {
  valid: boolean;
  errorField?: "fundingStart" | "fundingEnd" | "applicationStart" | "applicationEnd";
  errorMessage?: string;
}

/**
 * Validates the strict chronological order and Vietnam calendar day separation:
 * 1. fundingStart < fundingEnd
 * 2. In SEQUENTIAL mode: fundingEnd < applicationStart AND applicationStart on a later Vietnam calendar day than fundingEnd
 * 3. applicationStart < applicationEnd
 */
export const validateCampaignDates = (dates: {
  fundingStart?: Dayjs | Date | string | null;
  fundingEnd?: Dayjs | Date | string | null;
  applicationStart?: Dayjs | Date | string | null;
  applicationEnd?: Dayjs | Date | string | null;
  timelineMode?: "SEQUENTIAL" | "PARALLEL";
}): CampaignDateValidationResult => {
  const fStart = dates.fundingStart ? (dayjs.isDayjs(dates.fundingStart) ? dates.fundingStart.toDate() : new Date(dates.fundingStart)) : null;
  const fEnd = dates.fundingEnd ? (dayjs.isDayjs(dates.fundingEnd) ? dates.fundingEnd.toDate() : new Date(dates.fundingEnd)) : null;
  const aStart = dates.applicationStart ? (dayjs.isDayjs(dates.applicationStart) ? dates.applicationStart.toDate() : new Date(dates.applicationStart)) : null;
  const aEnd = dates.applicationEnd ? (dayjs.isDayjs(dates.applicationEnd) ? dates.applicationEnd.toDate() : new Date(dates.applicationEnd)) : null;
  const mode = dates.timelineMode || "SEQUENTIAL";

  if (fStart && fEnd) {
    if (fStart.getTime() >= fEnd.getTime()) {
      return {
        valid: false,
        errorField: "fundingEnd",
        errorMessage: "Thời gian kết thúc gây quỹ phải sau thời gian bắt đầu gây quỹ.",
      };
    }
  }

  if (fEnd && aStart && mode === "SEQUENTIAL") {
    if (fEnd.getTime() >= aStart.getTime()) {
      return {
        valid: false,
        errorField: "applicationStart",
        errorMessage: "Thời gian mở nhận hồ sơ phải sau thời gian kết thúc gây quỹ.",
      };
    }
    const vnFundingEndDay = getVietnamDateKey(fEnd);
    const vnAppStartDay = getVietnamDateKey(aStart);
    if (vnFundingEndDay && vnAppStartDay && vnAppStartDay <= vnFundingEndDay) {
      return {
        valid: false,
        errorField: "applicationStart",
        errorMessage: "Ngày mở nhận hồ sơ phải sau ngày kết thúc gây quỹ theo múi giờ Việt Nam (phải từ ngày hôm sau trở đi, không được mở cùng ngày kể cả khác giờ).",
      };
    }
  }

  if (aStart && aEnd) {
    if (aStart.getTime() >= aEnd.getTime()) {
      return {
        valid: false,
        errorField: "applicationEnd",
        errorMessage: "Thời gian đóng nhận hồ sơ phải sau thời gian mở nhận hồ sơ.",
      };
    }
  }

  return { valid: true };
};
