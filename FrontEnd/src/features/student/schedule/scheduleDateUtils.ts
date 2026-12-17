const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

export function getVietnamDateKey(value: Date | string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: VN_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((item) => item.type === name)?.value || "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function fromVietnamDateKey(key: string, time = "12:00:00.000") {
  return new Date(`${key}T${time}+07:00`);
}

export function getVietnamWeekRange(value: Date) {
  const monday = fromVietnamDateKey(getVietnamDateKey(value));
  const weekday = monday.getUTCDay() || 7;
  monday.setUTCDate(monday.getUTCDate() - weekday + 1);
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return {
    monday: fromVietnamDateKey(getVietnamDateKey(monday), "00:00:00.000"),
    sunday: fromVietnamDateKey(getVietnamDateKey(sunday), "23:59:59.999"),
  };
}

export function getVietnamDayRange(value: Date) {
  const key = getVietnamDateKey(value);
  return {
    start: fromVietnamDateKey(key, "00:00:00.000"),
    end: fromVietnamDateKey(key, "23:59:59.999"),
  };
}
