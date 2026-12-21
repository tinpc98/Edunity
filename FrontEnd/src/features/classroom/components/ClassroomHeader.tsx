import { useState, useEffect } from "react";
import { Button, Tag, Popconfirm, Tooltip } from "antd";

import {
  PoweroffOutlined,
  LogoutOutlined,
  TeamOutlined,
  ClockCircleOutlined,
  VideoCameraOutlined,
  PlayCircleOutlined,
} from "@ant-design/icons";
import type { ClassroomRole } from "../../../types/session";

/** Teaching state of the Session as reported by live-status, and the Teacher's "Bắt đầu buổi học" action */
export interface SessionControl {
  status?: string;
  recordingStatus?: string | null;
  onStart?: () => void;
  isStarting?: boolean;
}

interface ClassroomHeaderProps {
  sessionTitle: string;
  className?: string;
  role: ClassroomRole;
  participantCount: number;
  startDatetime?: string;
  onOpenAttendance?: () => void;
  onLeaveRoom: () => void;
  onEndSession?: () => void;
  isEndingSession?: boolean;
  sessionControl?: SessionControl;
}

export default function ClassroomHeader({
  sessionTitle,
  className,
  role,
  participantCount,
  startDatetime,
  onOpenAttendance,
  onLeaveRoom,
  onEndSession,
  isEndingSession,
  sessionControl,
}: ClassroomHeaderProps) {
  const isTeacher = role === "HOST";
  const status = sessionControl?.status;
  const isWaiting = status === "SCHEDULED" || status === "WAITING";
  const isRecording = sessionControl?.recordingStatus === "RECORDING";

  // Real-time elapsed time calculation
  const [elapsedTime, setElapsedTime] = useState<string>("00:00");

  useEffect(() => {
    const startTime = startDatetime ? new Date(startDatetime).getTime() : Date.now();
    const updateTimer = () => {
      const now = Date.now();
      const diffSeconds = Math.max(0, Math.floor((now - startTime) / 1000));
      const hours = Math.floor(diffSeconds / 3600);
      const minutes = Math.floor((diffSeconds % 3600) / 60);
      const seconds = diffSeconds % 60;

      if (hours > 0) {
        setElapsedTime(
          `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`
        );
      } else {
        setElapsedTime(
          `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`
        );
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [startDatetime]);

  return (
    <header className="z-20 flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2 text-white backdrop-blur-md md:px-5">
      {/* Left: Session / Class info */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-600/30 text-teal-400 sm:flex">
          <VideoCameraOutlined className="text-base" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 overflow-hidden">
            <span className="truncate text-sm font-bold text-slate-100 md:text-base" title={sessionTitle}>
              {sessionTitle}
            </span>
            {/* LIVE only once the backend confirmed the Teacher's Start; unknown status is not LIVE */}
            {status !== "IN_PROGRESS" ? (
              <Tag color="gold" className="m-0 shrink-0 border-0 px-1.5 py-0 text-[10px] font-bold uppercase tracking-wider">
                {isWaiting || !status ? "Chưa bắt đầu" : status === "INTERRUPTED" ? "Gián đoạn" : "Đã kết thúc"}
              </Tag>
            ) : (
              <Tag color="error" className="m-0 flex shrink-0 items-center gap-1 border-0 px-1.5 py-0 text-[10px] font-bold uppercase tracking-wider">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                LIVE
              </Tag>
            )}
            {isRecording && (
              <Tooltip title="Buổi học đang được ghi hình. Bản ghi chỉ dành cho giáo viên, học viên của lớp và quản trị viên.">
                <Tag color="red" className="m-0 hidden shrink-0 items-center gap-1 px-1.5 py-0 text-[10px] font-semibold md:flex">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
                  Đang ghi hình
                </Tag>
              </Tooltip>
            )}
          </div>

          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
            {className && <span className="hidden truncate sm:inline sm:max-w-[160px] md:max-w-[240px]">{className}</span>}
            {className && <span className="hidden sm:inline">•</span>}
            <span className="flex shrink-0 items-center gap-1 font-mono text-slate-300">
              <ClockCircleOutlined className="text-[11px]" />
              {elapsedTime}
            </span>
          </div>
        </div>
      </div>

      {/* Right: Actions */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {/* Participant Counter */}
        <Tooltip title="Số người đang trong phòng">
          <div className="flex items-center gap-1 rounded-xl border border-slate-700/60 bg-slate-800/80 px-2 py-1 text-xs font-semibold text-slate-300 sm:px-2.5">
            <TeamOutlined className="text-teal-400" />
            <span>{participantCount}</span>
          </div>
        </Tooltip>

        {/* Teacher-only: View Attendance button */}
        {isTeacher && onOpenAttendance && (
          <Tooltip title="Điểm danh">
            <Button
              size="small"
              onClick={onOpenAttendance}
              icon={<TeamOutlined />}
              aria-label="Điểm danh"
              className="rounded-xl border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <span className="hidden lg:inline">Điểm danh</span>
            </Button>
          </Tooltip>
        )}

        {/* Leave Room action (Available to both Teacher and Student) */}
        <Tooltip title="Rời phòng">
          <Button
            size="small"
            onClick={onLeaveRoom}
            icon={<LogoutOutlined />}
            aria-label="Rời phòng"
            className="rounded-xl border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <span className="hidden lg:inline">Rời phòng</span>
          </Button>
        </Tooltip>

        {/* Teacher-only: start teaching (starts the recording first) */}
        {isTeacher && isWaiting && sessionControl?.onStart && (
          <Popconfirm
            title="Bắt đầu buổi học?"
            description="Hệ thống sẽ bật ghi hình và chuyển buổi học sang trạng thái đang diễn ra. Ghi hình chạy đến khi kết thúc buổi học."
            onConfirm={sessionControl.onStart}
            okText="Bắt đầu"
            cancelText="Hủy"
            okButtonProps={{ loading: sessionControl.isStarting }}
          >
            <Tooltip title="Bắt đầu buổi học">
              <Button
                size="small"
                type="primary"
                icon={<PlayCircleOutlined />}
                loading={sessionControl.isStarting}
                aria-label="Bắt đầu buổi học"
                className="rounded-xl border-none bg-teal-600 text-xs font-semibold hover:bg-teal-700 focus-visible:ring-2 focus-visible:ring-teal-300"
              >
                <span className="hidden md:inline">Bắt đầu buổi học</span>
                <span className="hidden sm:inline md:hidden">Bắt đầu</span>
              </Button>
            </Tooltip>
          </Popconfirm>
        )}

        {/* Teacher-only: End Session for Everyone */}
        {isTeacher && onEndSession && (
          <Tooltip title="Kết thúc buổi học">
            <Button
              size="small"
              danger
              type="primary"
              icon={<PoweroffOutlined />}
              loading={isEndingSession}
              onClick={onEndSession}
              aria-label="Kết thúc buổi học"
              className="rounded-xl bg-rose-600 text-xs font-semibold hover:bg-rose-700"
            >
              <span className="hidden md:inline">Kết thúc buổi học</span>
              <span className="hidden sm:inline md:hidden">Kết thúc</span>
            </Button>
          </Tooltip>
        )}
      </div>
    </header>
  );
}
