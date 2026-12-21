import { ControlBar, ParticipantTile, useParticipants, useTracks } from "@livekit/components-react";
import { Track } from "livekit-client";
import type { ClassroomRole } from "../../../types/session";

export default function ClassroomMediaRail({
  role,
  teacherId,
}: {
  role: ClassroomRole;
  teacherId?: string;
}) {
  const participants = useParticipants();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const visibleTracks = role === "PARTICIPANT"
    ? tracks.filter((track) => track.participant.isLocal || (teacherId && track.participant.identity === teacherId)).slice(0, 2)
    : tracks.slice(0, 5);

  return (
    <aside className="flex min-h-0 w-full shrink-0 flex-col gap-2 rounded-2xl border border-slate-700 bg-slate-900 p-3 text-white lg:h-full lg:w-72 lg:gap-3">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <span className="text-sm font-semibold">Camera trong lớp</span>
        <span className="text-xs text-slate-400">{participants.length} kết nối</span>
      </div>
      <div className="flex min-h-0 gap-2 overflow-x-auto lg:flex-1 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto">
        {visibleTracks.map((track) => (
          <div key={`${track.participant.identity}:${track.source}`} className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-xl bg-slate-800 sm:w-36 lg:w-full">
            <ParticipantTile trackRef={track} className="h-full w-full" />
          </div>
        ))}
      </div>
      <div className="shrink-0 rounded-xl bg-slate-800/80 p-2">
        <div className="mb-2 text-xs text-slate-300">Điều khiển camera và micro</div>
        <ControlBar
          variation="minimal"
          controls={{ microphone: true, camera: true, settings: true, chat: false, screenShare: false, leave: false }}
          className="flex-wrap justify-center gap-1"
        />
      </div>
    </aside>
  );
}
