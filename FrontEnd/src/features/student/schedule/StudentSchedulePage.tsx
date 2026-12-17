import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../../stores/auth.store";
import { sessionService, sessionKeys } from "../../../services/session.service";
import { ROUTES } from "../../../routes/routePaths";
import type { Session } from "../../../types/session";
import { isSessionLive } from "../../../utils/sessionLive";
import ScheduleCalendar from "./ScheduleCalendar";
import { getVietnamDayRange, getVietnamWeekRange } from "./scheduleDateUtils";

export interface StudentScheduleEntry {
  session: Session;
  sessionNumber?: number;
}

export default function StudentSchedulePage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [baseDate, setBaseDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<"TODAY" | "WEEK">("WEEK");
  const range = viewMode === "TODAY"
    ? getVietnamDayRange(new Date())
    : getVietnamWeekRange(baseDate);
  const rangeStart = "start" in range ? range.start : range.monday;
  const rangeEnd = "end" in range ? range.end : range.sunday;

  const { data: sessions = [], isLoading } = useQuery<Session[]>({
    queryKey: sessionKeys.studentMySessions(rangeStart.toISOString(), rangeEnd.toISOString()),
    queryFn: () => sessionService.getMySessions(rangeStart.toISOString(), rangeEnd.toISOString()),
    enabled: Boolean(user?.userId && user?.role === "STUDENT"),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  return (
    <ScheduleCalendar
      sessions={sessions}
      loading={isLoading}
      title="Lịch học của tôi"
      emptyDescription="Bạn chưa có buổi học nào trong khoảng thời gian này. Hãy đăng ký tham gia các lớp học để xem lịch học trực tuyến."
      emptyAction={<Link to={ROUTES.CLASSES} className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Khám phá lớp học</Link>}
      onOpenSession={(session) => navigate(ROUTES.STUDENT.CLASS_SESSIONS.replace(":classId", session.classId))}
      canEnterLive={isSessionLive}
      onEnterLiveSession={(session) => navigate(`/classroom/${session.id}`)}
      baseDate={baseDate}
      onBaseDateChange={setBaseDate}
      viewMode={viewMode}
      onViewModeChange={setViewMode}
    />
  );
}
