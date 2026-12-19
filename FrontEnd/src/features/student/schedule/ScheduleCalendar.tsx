import { useMemo, useState, type ReactNode } from "react";
import { CalendarOutlined, ClockCircleOutlined } from "@ant-design/icons";
import type { Session } from "../../../types/session";
import { fromVietnamDateKey, getVietnamDateKey as dateKey, getVietnamWeekRange } from "./scheduleDateUtils";

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";
type ViewMode = "TODAY" | "WEEK";

export type ScheduleCalendarSession = Pick<Session,
  "id" | "classId" | "className" | "title" | "startDatetime" | "endDatetime" | "status"
> & { sessionNumber?: number };

const statusDisplay: Record<Session["status"], { label: string; className: string }> = {
  SCHEDULED: { label: "Đã lên lịch", className: "border-slate-200 bg-slate-50 text-slate-600" },
  WAITING: { label: "Đang chờ", className: "border-amber-200 bg-amber-50 text-amber-700" },
  IN_PROGRESS: { label: "Đang diễn ra", className: "border-rose-200 bg-rose-50 text-rose-700" },
  INTERRUPTED: { label: "Tạm gián đoạn", className: "border-orange-200 bg-orange-50 text-orange-700" },
  COMPLETED: { label: "Đã hoàn thành", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  CANCELLED: { label: "Đã hủy", className: "border-rose-200 bg-rose-50 text-rose-600" },
};

function shiftWeek(value: Date, amount: number) {
  const shifted = fromVietnamDateKey(dateKey(value));
  shifted.setUTCDate(shifted.getUTCDate() + amount * 7);
  return shifted;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(value));
}

function formatWeek(monday: Date, sunday: Date) {
  const format = new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIME_ZONE, day: "2-digit", month: "2-digit",
  });
  const year = new Intl.DateTimeFormat("vi-VN", { timeZone: VN_TIME_ZONE, year: "numeric" }).format(sunday);
  return `${format.format(monday)} – ${format.format(sunday)}/${year}`;
}

function formatGroupDate(key: string, todayKey: string) {
  const date = fromVietnamDateKey(key);
  const tomorrow = fromVietnamDateKey(todayKey);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowKey = dateKey(tomorrow);
  const weekday = new Intl.DateTimeFormat("vi-VN", { timeZone: VN_TIME_ZONE, weekday: "long" }).format(date);
  const dateText = new Intl.DateTimeFormat("vi-VN", { timeZone: VN_TIME_ZONE, day: "2-digit", month: "2-digit" }).format(date);
  return { weekday, dateText, isToday: key === todayKey, isTomorrow: key === tomorrowKey };
}

export default function ScheduleCalendar({
  sessions,
  loading = false,
  title = "Lịch học",
  emptyDescription = "Chưa có buổi học trong khoảng thời gian này.",
  emptyAction,
  onOpenSession,
  canEnterLive,
  onEnterLiveSession,
  baseDate: controlledBaseDate,
  onBaseDateChange,
  viewMode: controlledViewMode,
  onViewModeChange,
}: {
  sessions: ScheduleCalendarSession[];
  loading?: boolean;
  title?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onOpenSession: (session: ScheduleCalendarSession) => void;
  canEnterLive?: (session: ScheduleCalendarSession) => boolean;
  onEnterLiveSession?: (session: ScheduleCalendarSession) => void;
  baseDate?: Date;
  onBaseDateChange?: (date: Date) => void;
  viewMode?: ViewMode;
  onViewModeChange?: (mode: ViewMode) => void;
}) {
  const [localViewMode, setLocalViewMode] = useState<ViewMode>("WEEK");
  const [localBaseDate, setLocalBaseDate] = useState(() => new Date());
  const viewMode = controlledViewMode ?? localViewMode;
  const baseDate = controlledBaseDate ?? localBaseDate;
  const changeViewMode = (mode: ViewMode) => {
    setLocalViewMode(mode);
    onViewModeChange?.(mode);
  };
  const changeBaseDate = (date: Date) => {
    setLocalBaseDate(date);
    onBaseDateChange?.(date);
  };
  const { monday, sunday } = useMemo(() => getVietnamWeekRange(baseDate), [baseDate]);
  const todayKey = dateKey(new Date());

  const filteredSessions = useMemo(() => sessions.filter((session) => {
    const key = dateKey(session.startDatetime);
    return viewMode === "TODAY" ? key === todayKey : key >= dateKey(monday) && key <= dateKey(sunday);
  }).sort((a, b) => new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime()),
  [sessions, viewMode, todayKey, monday, sunday]);

  const groupedSessions = useMemo(() => filteredSessions.reduce<Record<string, ScheduleCalendarSession[]>>((groups, session) => {
    const key = dateKey(session.startDatetime);
    (groups[key] ??= []).push(session);
    return groups;
  }, {}), [filteredSessions]);

  const goToWeek = (offset: number) => {
    changeBaseDate(shiftWeek(baseDate, offset));
    changeViewMode("WEEK");
  };
  const goToCurrentWeek = () => {
    changeBaseDate(new Date());
    changeViewMode("WEEK");
  };

  return (
    <div className="w-full min-w-0 space-y-5 overflow-x-hidden">
      <div className="flex min-w-0 flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <h1 className="m-0 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        <div className="flex w-fit items-center gap-1 rounded-xl border border-slate-200/60 bg-slate-100 p-1">
          {(["TODAY", "WEEK"] as const).map((mode) => (
            <button key={mode} type="button" onClick={() => {
              if (mode === "TODAY") changeBaseDate(new Date());
              changeViewMode(mode);
            }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${viewMode === mode ? "bg-white text-teal-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"}`}>
              {mode === "TODAY" ? "Hôm nay" : "Tuần này"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs sm:flex-row sm:items-center sm:p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={goToCurrentWeek}
            className="flex h-10 items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200/80">
            <CalendarOutlined className="text-slate-500" /> Hiện tại
          </button>
          <span className="text-sm font-bold text-slate-800 sm:text-base">{formatWeek(monday, sunday)}</span>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={() => goToWeek(-1)}
            className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700 sm:px-4">
            <span aria-hidden="true">←</span> Tuần trước
          </button>
          <button type="button" onClick={() => goToWeek(1)}
            className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700 sm:px-4">
            Tuần tới <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      <div className="text-[13px] font-medium text-slate-500">
        {filteredSessions.length} buổi học trong {viewMode === "TODAY" ? "hôm nay" : "tuần này"}
      </div>

      {loading ? (
        <div className="space-y-3" aria-label="Đang tải lịch học">
          {[1, 2].map((key) => <div key={key} className="h-20 animate-pulse rounded-xl border border-slate-100 bg-slate-50" />)}
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="mx-auto flex min-h-44 w-full max-w-xl flex-col items-center justify-center rounded-2xl border border-slate-100 bg-white p-6 text-center shadow-2xs">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-xl text-teal-700"><CalendarOutlined /></div>
          <h2 className="mb-1 text-[15px] font-bold text-slate-800">Chưa có lịch học</h2>
          <p className="mb-3 max-w-sm text-[13px] text-slate-500">{emptyDescription}</p>
          {emptyAction}
        </div>
      ) : (
        <div className="min-w-0 space-y-5">
          {Object.entries(groupedSessions).map(([key, items]) => {
            const day = formatGroupDate(key, todayKey);
            return (
              <section key={key} className="min-w-0 space-y-2.5">
                <h2 className="m-0 flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-700">
                  <span>{day.weekday}, {day.dateText}</span>
                  {day.isToday && <span className="rounded-md border border-teal-100 bg-teal-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-700">Hôm nay</span>}
                  {day.isTomorrow && <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Ngày mai</span>}
                </h2>
                <div className="min-w-0 space-y-2">
                  {items.map((session) => {
                    const status = statusDisplay[session.status];
                    const inProgress = session.status === "IN_PROGRESS";
                    return (
                      <article key={session.id} onClick={() => onOpenSession(session)} role="button" tabIndex={0}
                        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpenSession(session); } }}
                        className={`grid w-full min-w-0 cursor-pointer grid-cols-1 items-center gap-3 rounded-xl border bg-white px-3 py-3 shadow-2xs transition-colors hover:border-teal-200 sm:grid-cols-[76px_minmax(0,1fr)_auto] sm:gap-x-4 sm:px-4 ${inProgress ? "border-teal-300" : "border-slate-200"}`}>
                        <div className={`flex min-h-14 w-full flex-row items-center justify-center gap-2 rounded-[10px] px-2 py-2 sm:w-[76px] sm:flex-col sm:gap-0 ${inProgress ? "bg-teal-700 text-white" : "bg-slate-50 text-slate-700"}`}>
                          <span className="text-sm font-bold tabular-nums leading-tight">{formatTime(session.startDatetime)}</span>
                          <span className="hidden h-0.5 w-3 rounded-full bg-current opacity-25 sm:my-1 sm:block" />
                          <span aria-hidden className="text-xs text-current/50 sm:hidden">–</span>
                          <span className="text-sm font-semibold tabular-nums leading-tight">{formatTime(session.endDatetime)}</span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="max-w-full truncate rounded-md border border-teal-100 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">{session.className}</span>
                          </div>
                          <h3 className="m-0 mt-1 truncate text-[13.5px] font-bold text-slate-900">{session.title || `Buổi học ${session.sessionNumber ?? ""}`}</h3>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:justify-end">
                          <span className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${status.className}`}>{status.label}</span>
                          {canEnterLive?.(session) && onEnterLiveSession && (
                            <button type="button" onClick={(event) => { event.stopPropagation(); onEnterLiveSession(session); }}
                              className="rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-800">Vào lớp</button>
                          )}
                          <span className="hidden items-center gap-1 text-[11px] text-slate-400 md:inline-flex"><ClockCircleOutlined /> Chi tiết</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
