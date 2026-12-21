import { useState } from "react";
import { Chat, ControlBar, ParticipantTile, useParticipants, useTracks } from "@livekit/components-react";
import { Track } from "livekit-client";
import { Button, Tooltip } from "antd";
import { DownOutlined, MessageOutlined, UpOutlined } from "@ant-design/icons";
import type { ClassroomRole } from "../../../types/session";

export default function ClassroomMediaRail({
  role,
  teacherId,
  enableChat = false,
}: {
  role: ClassroomRole;
  teacherId?: string;
  enableChat?: boolean;
}) {
  const participants = useParticipants();
  const [chatOpen, setChatOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const visibleTracks = role === "PARTICIPANT"
    ? tracks.filter((track) => track.participant.isLocal || (teacherId && track.participant.identity === teacherId)).slice(0, 2)
    : tracks.slice(0, 5);

  return (
    <aside className="flex w-full shrink-0 flex-col gap-2 rounded-2xl border border-slate-700 bg-slate-900 p-2.5 text-white lg:h-full lg:min-h-0 lg:w-72 lg:gap-3 lg:overflow-y-auto lg:p-3 xl:w-80">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold sm:text-sm">Camera trong lớp</span>
          <span className="shrink-0 text-xs text-slate-400">{participants.length} kết nối</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {enableChat && (
            <Button
              size="small"
              type={chatOpen ? "primary" : "default"}
              icon={<MessageOutlined />}
              className={chatOpen ? "border-none bg-teal-600" : "border-slate-600 bg-slate-800 text-slate-200"}
              onClick={() => {
                setChatOpen((prev) => !prev);
                if (collapsed) setCollapsed(false);
              }}
            >
              <span className="hidden sm:inline">Chat</span>
            </Button>
          )}
          <Tooltip title={collapsed ? "Mở rộng camera" : "Thu gọn camera"}>
            <Button
              size="small"
              type="text"
              aria-label={collapsed ? "Mở rộng camera" : "Thu gọn camera"}
              icon={collapsed ? <UpOutlined /> : <DownOutlined />}
              className="text-slate-300 hover:bg-slate-800 hover:text-white lg:hidden"
              onClick={() => setCollapsed((prev) => !prev)}
            />
          </Tooltip>
        </div>
      </div>

      {!collapsed && (
        enableChat && chatOpen ? (
          <div className="h-44 max-h-[32vh] overflow-hidden rounded-xl border border-slate-700 bg-slate-950 lg:h-auto lg:max-h-none lg:min-h-[260px] lg:flex-1">
            <Chat />
          </div>
        ) : (
          <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-1 lg:overflow-x-visible lg:pb-0">
            {visibleTracks.map((track) => (
              <div
                key={`${track.participant.identity}:${track.source}`}
                className="relative h-20 w-32 shrink-0 overflow-hidden rounded-xl bg-slate-800 sm:h-24 sm:w-40 lg:aspect-video lg:h-auto lg:w-full"
              >
                <ParticipantTile trackRef={track} />
              </div>
            ))}
          </div>
        )
      )}

      <div className="rounded-xl bg-slate-800/80 px-2 py-1.5 lg:mt-auto lg:p-2">
        <div className="mb-1 hidden text-xs text-slate-300 lg:mb-2 lg:block">Điều khiển camera và micro</div>
        <ControlBar
          variation="minimal"
          controls={{ microphone: true, camera: true, settings: true, chat: false, screenShare: false, leave: false }}
          className="flex-wrap justify-center gap-1"
        />
      </div>
    </aside>
  );
}
