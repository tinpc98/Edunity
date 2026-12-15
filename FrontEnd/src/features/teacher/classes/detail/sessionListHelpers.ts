import type { Session } from "../../../../types/session";
import { getTeacherRoomGate, isSessionOverdueNotHosted } from "../../../../api/sessionAdapters";

export const SESSION_ERROR_MESSAGES: Record<string, string> = {
  SESSION_TIME_CONFLICT: "Thời gian buổi học bị trùng với một buổi học khác của bạn.",
  SESSION_IN_PAST: "Không thể xếp buổi học vào thời điểm đã qua.",
  RESCHEDULE_REQUIRED: "Lớp đã mở tuyển sinh: muốn đổi giờ hoặc hủy buổi học, hãy gửi yêu cầu dời lịch để quản trị viên duyệt.",
  SESSION_OUT_OF_CLASS_RANGE: "Buổi học phải nằm trong thời gian khai giảng - kết thúc của lớp.",
};

export const sessionErrorMessage = (err: { code?: string; message?: string } | null | undefined, fallback: string) =>
  (err?.code && SESSION_ERROR_MESSAGES[err.code]) || err?.message || fallback;

export const formatSessionHeading = (number: number, rawTitle?: string | null) => {
  const trimmed = (rawTitle || "").trim();
  if (!trimmed) return "";
  const prefix = new RegExp(`^buổi(?:\\s+học)?\\s*0*${number}(?:\\s*[:\\-–—·]\\s*|\\s+|$)`, "i");
  if (prefix.test(trimmed)) {
    return trimmed.replace(prefix, "").trim();
  }
  return trimmed;
};

export interface IndexedTeacherSession {
  session: Session;
  sessionNumber: number;
}

const getSortableTimeMs = (value?: string | null, fallback = Number.MAX_SAFE_INTEGER) => {
  if (!value) return fallback;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : fallback;
};

const isHistorySession = (session: Session, now: number) => {
  if (session.status === "COMPLETED" || session.status === "CANCELLED") return true;
  if (isSessionOverdueNotHosted(session, now)) return true;
  if (session.status === "INTERRUPTED" && session.roomState === "ENDED") return true;
  if ((session.status === "IN_PROGRESS" || session.status === "INTERRUPTED") && getTeacherRoomGate(session, now).expired) {
    return true;
  }
  return false;
};

const getUpcomingPriority = (session: Session) => {
  if (session.status === "IN_PROGRESS" || (session.status === "INTERRUPTED" && session.roomState !== "ENDED")) {
    return 0;
  }
  if (session.status === "WAITING") return 1;
  return 2;
};

export function partitionTeacherSessions(sessions: Session[], now: number): {
  upcoming: IndexedTeacherSession[];
  history: IndexedTeacherSession[];
  nearestUpcomingId?: string;
} {
  const indexed: IndexedTeacherSession[] = sessions.map((session, index) => ({
    session,
    sessionNumber: session.sessionNumber || index + 1,
  }));

  const upcoming: IndexedTeacherSession[] = [];
  const history: IndexedTeacherSession[] = [];

  for (const item of indexed) {
    if (isHistorySession(item.session, now)) {
      history.push(item);
    } else {
      upcoming.push(item);
    }
  }

  upcoming.sort((a, b) => {
    const priorityDiff = getUpcomingPriority(a.session) - getUpcomingPriority(b.session);
    if (priorityDiff !== 0) return priorityDiff;
    const timeDiff = getSortableTimeMs(a.session.startDatetime) - getSortableTimeMs(b.session.startDatetime);
    if (timeDiff !== 0) return timeDiff;
    return a.sessionNumber - b.sessionNumber;
  });

  history.sort((a, b) => {
    const timeDiff =
      getSortableTimeMs(b.session.startDatetime || b.session.endDatetime, 0) -
      getSortableTimeMs(a.session.startDatetime || a.session.endDatetime, 0);
    if (timeDiff !== 0) return timeDiff;
    return b.sessionNumber - a.sessionNumber;
  });

  const nearestUpcomingId = upcoming.find(
    ({ session }) => session.status === "SCHEDULED" || session.status === "WAITING"
  )?.session.id;

  return { upcoming, history, nearestUpcomingId };
}

export interface SessionEntityLike {
  _id: string;
  status: string;
  startDatetime: string;
  endDatetime: string;
  roomState?: string;
  sessionNumber?: number;
}

export interface IndexedSessionEntity<T extends SessionEntityLike> {
  session: T;
  sessionNumber: number;
}

export function partitionSessionEntities<T extends SessionEntityLike>(sessions: T[], now: number): {
  upcoming: IndexedSessionEntity<T>[];
  history: IndexedSessionEntity<T>[];
  nearestUpcomingId?: string;
} {
  const chronological = [...sessions]
    .sort((a, b) => getSortableTimeMs(a.startDatetime) - getSortableTimeMs(b.startDatetime))
    .map((session, index) => ({
      session,
      sessionNumber: session.sessionNumber || index + 1,
    }));

  const upcoming: IndexedSessionEntity<T>[] = [];
  const history: IndexedSessionEntity<T>[] = [];

  for (const item of chronological) {
    const { session } = item;
    const isCancelledOrCompleted = session.status === "COMPLETED" || session.status === "CANCELLED";
    const isEndedInterrupted = session.status === "INTERRUPTED" && session.roomState === "ENDED";
    const isOverdue = isSessionOverdueNotHosted(session as unknown as Parameters<typeof isSessionOverdueNotHosted>[0], now);
    const isExpiredActive =
      (session.status === "IN_PROGRESS" || session.status === "INTERRUPTED") &&
      getTeacherRoomGate(session as unknown as Parameters<typeof getTeacherRoomGate>[0], now).expired;

    if (isCancelledOrCompleted || isEndedInterrupted || isOverdue || isExpiredActive) {
      history.push(item);
    } else {
      upcoming.push(item);
    }
  }

  upcoming.sort((a, b) => {
    const prio = (s: T) =>
      s.status === "IN_PROGRESS" || (s.status === "INTERRUPTED" && s.roomState !== "ENDED")
        ? 0
        : s.status === "WAITING"
          ? 1
          : 2;
    const pDiff = prio(a.session) - prio(b.session);
    if (pDiff !== 0) return pDiff;
    const tDiff = getSortableTimeMs(a.session.startDatetime) - getSortableTimeMs(b.session.startDatetime);
    if (tDiff !== 0) return tDiff;
    return a.sessionNumber - b.sessionNumber;
  });

  history.sort((a, b) => {
    const tDiff =
      getSortableTimeMs(b.session.startDatetime || b.session.endDatetime, 0) -
      getSortableTimeMs(a.session.startDatetime || a.session.endDatetime, 0);
    if (tDiff !== 0) return tDiff;
    return b.sessionNumber - a.sessionNumber;
  });

  const nearestUpcomingId = upcoming.find(
    ({ session }) => session.status === "SCHEDULED" || session.status === "WAITING"
  )?.session._id;

  return { upcoming, history, nearestUpcomingId };
}
