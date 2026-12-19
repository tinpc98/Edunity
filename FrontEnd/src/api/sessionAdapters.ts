import type { 
  ApiSession, 
  Session, 
  SessionContent, 
  ScheduleItem 
} from '../types/session';

/**
 * Normalizes raw Backend ApiSession DTO to frontend clean Session domain entity.
 * Hides raw MongoDB `_id` behind `id`.
 */
export function adaptSession(api: ApiSession, index?: number): Session {
  const classId = typeof api.classId === 'object' && api.classId !== null
    ? String(api.classId._id || '')
    : String(api.classId || '');

  const teacherId = typeof api.teacherId === 'object' && api.teacherId !== null
    ? String(api.teacherId._id || '')
    : String(api.teacherId || '');

  const contents: SessionContent[] = Array.isArray(api.contents)
    ? api.contents.map((c, cIdx) => ({
        id: String(c._id || c.id || `content_${cIdx}`),
        title: c.title,
        type: c.type,
        description: c.description || undefined,
        storageKey: c.storageKey || null,
        order: c.order || cIdx + 1,
      }))
    : [];

  return {
    id: String(api._id || api.id || ''),
    classId,
    className: api.className || '',
    teacherId,
    title: api.title || '',
    description: api.description || undefined,
    contents,
    startDatetime: api.startDatetime,
    endDatetime: api.endDatetime,
    meetingRoomId: api.meetingRoomId,
    status: api.status,
    roomState: api.roomState,
    recording: api.recording || null,
    createdAt: api.createdAt,
    updatedAt: api.updatedAt,
    canJoin: api.canJoin,
    sessionNumber: typeof index === 'number' ? index + 1 : undefined,
  };
}

/**
 * Normalizes an array of ApiSessions, sorting chronologically by startDatetime ASC.
 */
export function adaptSessions(list: ApiSession[] = []): Session[] {
  if (!Array.isArray(list)) return [];
  const sorted = [...list].sort((a, b) => {
    const timeA = new Date(a.startDatetime).getTime();
    const timeB = new Date(b.startDatetime).getTime();
    return timeA - timeB;
  });
  return sorted.map((item, idx) => adaptSession(item, idx));
}

/**
 * Derives FE-only ScheduleItem read models from an array of Session models.
 * Note: Schedule is derived purely on client and is not persisted.
 */
export function deriveScheduleItemsFromSessions(
  sessions: Session[],
  roleContext: 'TEACHER' | 'STUDENT'
): ScheduleItem[] {
  if (!Array.isArray(sessions)) return [];
  return sessions
    .filter((s) => s.status !== 'CANCELLED')
    .map((s) => ({
      id: `schedule_${s.id}`,
      sessionId: s.id,
      classId: s.classId,
      className: s.className,
      title: s.title,
      startDatetime: s.startDatetime,
      endDatetime: s.endDatetime,
      status: s.status,
      canJoin: s.canJoin,
      roleContext,
    }))
    .sort((a, b) => new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime());
}

/**
 * Formats time range "19:00 - 21:00" from ISO datetime strings.
 */
export function formatSessionTimeRange(startIso: string, endIso: string): string {
  try {
    const start = new Date(startIso);
    const end = new Date(endIso);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return '';
    const startStr = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
    const endStr = `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`;
    return `${startStr} - ${endStr}`;
  } catch {
    return '';
  }
}

/** Same as the Backend (JOIN_WINDOW_BEFORE_MS): the room opens this many minutes before a session starts */
export const JOIN_EARLY_MINUTES = 10;
/** Same as the Backend (POST_END_GRACE_PERIOD_MS): overtime grace period for an already-started session */
export const POST_END_GRACE_MINUTES = 30;

export const isSessionOverdueNotHosted = (
  session: { status?: string; endDatetime?: string | Date | null },
  now: number = Date.now()
): boolean => {
  if (!session.status || (session.status !== "SCHEDULED" && session.status !== "WAITING")) return false;
  if (!session.endDatetime) return false;
  const endMs = new Date(session.endDatetime).getTime();
  return !Number.isFinite(endMs) || now > endMs;
};

export interface TeacherRoomGate {
  canEnter: boolean;
  expired: boolean;
  opensAt: Date | null;
}

export const getTeacherRoomGate = (
  session: { status?: string; roomState?: string; startDatetime?: string; endDatetime?: string },
  now: number = Date.now()
): TeacherRoomGate => {
  const status = session.status || "";
  if (status === "COMPLETED" || status === "CANCELLED") {
    return { canEnter: false, expired: false, opensAt: null };
  }
  if (status === "INTERRUPTED" && session.roomState === "ENDED") {
    return { canEnter: false, expired: true, opensAt: null };
  }
  const startMs = session.startDatetime ? new Date(session.startDatetime).getTime() : NaN;
  const endMs = session.endDatetime ? new Date(session.endDatetime).getTime() : NaN;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { canEnter: false, expired: true, opensAt: null };
  }
  if (status === "SCHEDULED" || status === "WAITING") {
    if (now > endMs) return { canEnter: false, expired: true, opensAt: null };
    const opensAtMs = startMs - JOIN_EARLY_MINUTES * 60_000;
    if (now < opensAtMs) return { canEnter: false, expired: false, opensAt: new Date(opensAtMs) };
    return { canEnter: true, expired: false, opensAt: null };
  }
  if (status === "IN_PROGRESS" || status === "INTERRUPTED") {
    const graceEndMs = endMs + POST_END_GRACE_MINUTES * 60_000;
    if (now > graceEndMs) return { canEnter: false, expired: true, opensAt: null };
    return { canEnter: true, expired: false, opensAt: null };
  }
  return { canEnter: false, expired: false, opensAt: null };
};

/** When a scheduled or waiting room can be entered, or null if the opening time has passed. */
export const roomOpensLater = (session: { status: string; startDatetime: string }, now: number): Date | null => {
  if (session.status !== "SCHEDULED" && session.status !== "WAITING") return null;
  const startMs = new Date(session.startDatetime).getTime();
  if (!Number.isFinite(startMs)) return null;
  const opensAt = new Date(startMs - JOIN_EARLY_MINUTES * 60_000);
  return now < opensAt.getTime() ? opensAt : null;
};

export const formatOpensAt = (opensAt: Date) =>
  opensAt.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
