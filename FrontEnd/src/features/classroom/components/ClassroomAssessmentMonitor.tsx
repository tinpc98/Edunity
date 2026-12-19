import { Empty, Tag } from "antd";
import { ParticipantTile, useParticipants, useTracks } from "@livekit/components-react";
import { Track } from "livekit-client";
import dayjs from "dayjs";
import type { ClassroomAssessmentRosterItem } from "../../../types/session";

function formatRemaining(seconds: number | null) {
  if (seconds === null) return "—";
  const safe = Math.max(0, seconds);
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

const STATUS: Record<ClassroomAssessmentRosterItem["status"], { label: string; color: string }> = {
  NOT_STARTED: { label: "Chưa bắt đầu", color: "default" },
  IN_PROGRESS: { label: "Đang làm", color: "processing" },
  SUBMITTED: { label: "Đã nộp", color: "success" },
};

export default function ClassroomAssessmentMonitor({ roster }: { roster: ClassroomAssessmentRosterItem[] }) {
  const participants = useParticipants();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const connected = new Set(participants.map((participant) => participant.identity));
  const trackByStudent = new Map(tracks.map((track) => [track.participant.identity, track]));

  if (roster.length === 0) return <Empty className="py-8" description="Chưa có học sinh ghi danh để giám sát." />;

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
      {roster.map((row) => {
        const state = STATUS[row.status];
        const track = trackByStudent.get(row.student.id);
        const isConnected = connected.has(row.student.id);
        const hasWarnings = row.warningCount > 0;
        return (
          <article key={row.student.id} className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${hasWarnings ? "border-orange-400 ring-1 ring-orange-200" : "border-slate-200"}`}>
            <div className="relative aspect-video bg-slate-900">
              {track ? (
                <ParticipantTile trackRef={track} />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">
                  {isConnected ? "Camera đang tắt" : "Chưa kết nối camera"}
                </div>
              )}
            </div>
            <div className="space-y-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="truncate text-sm text-slate-900">{row.student.fullName}</strong>
                <Tag color={state.color} className="!m-0">{state.label}</Tag>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                <span>Đã trả lời: <strong>{row.answeredCount}/{row.questionCount}</strong></span>
                <span>Còn lại: <strong className="tabular-nums">{formatRemaining(row.remainingSeconds)}</strong></span>
                <span>
                  Rời tab / trang: <strong className={row.tabSwitchCount > 0 ? "text-orange-700" : ""}>{row.tabSwitchCount}</strong>
                </span>
                <span>
                  Thoát toàn màn hình: <strong className={row.fullscreenExitCount > 0 ? "text-rose-700" : ""}>{row.fullscreenExitCount}</strong>
                </span>
                <span className="col-span-2">
                  LiveKit: <strong className={isConnected ? "text-emerald-700" : "text-rose-700"}>
                    {isConnected ? "Đã kết nối" : "Mất kết nối"}
                  </strong>
                </span>
              </div>
              {hasWarnings && (
                <div className="space-y-1 rounded-lg bg-orange-50 p-2 text-xs text-orange-950" role="status">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Tag color="orange" className="!m-0">{row.warningCount} cảnh báo đã ghi nhận</Tag>
                    {row.latestWarningAt && <span>Lần gần nhất: {dayjs(row.latestWarningAt).format("HH:mm:ss DD/MM/YYYY")}</span>}
                  </div>
                  {row.warnings.length > 0 && (
                    <ul className="m-0 space-y-0.5 pl-4">
                      {row.warnings.slice(-3).reverse().map((warning, index) => (
                        <li key={`${warning.type}-${warning.occurredAt}-${index}`}>
                          {warning.type === "FULLSCREEN_EXIT"
                            ? "Thoát toàn màn hình"
                            : warning.type === "PAGE_LEAVE"
                              ? "Rời khỏi trang làm bài"
                              : warning.type === "WINDOW_HIDDEN"
                                ? "Cửa sổ kiểm tra bị ẩn"
                                : "Chuyển tab"}
                          {" · "}{dayjs(warning.occurredAt).format("HH:mm:ss")}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
