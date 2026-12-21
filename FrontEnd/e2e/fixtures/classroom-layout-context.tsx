import { useMemo } from "react";
import { createRoot } from "react-dom/client";
import { App } from "antd";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LiveKitRoom, VideoConference, useRoomContext } from "@livekit/components-react";
import "@livekit/components-styles";
import "../../src/styles/globals.css";
import ClassroomLearningWorkspace from "../../src/features/classroom/components/ClassroomLearningWorkspace";
import type { ClassroomRole } from "../../src/types/session";

const roomIds = new WeakMap<object, string>();
let nextRoomId = 1;

export function RoomInstanceMarker() {
  const room = useRoomContext();
  let id = roomIds.get(room);
  if (!id) {
    id = `room-${nextRoomId++}`;
    roomIds.set(room, id);
  }
  return <output className="sr-only" data-testid="room-instance">{id}</output>;
}

export function RegressionHarness() {
  const queryClient = useMemo(() => new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  }), []);
  const teacherMode = new URLSearchParams(window.location.search).get("role") === "teacher";
  const classroomRole: ClassroomRole = teacherMode ? "HOST" : "PARTICIPANT";

  return (
    <QueryClientProvider client={queryClient}>
      <App>
        <LiveKitRoom serverUrl="ws://127.0.0.1:7880" token="layout-context-test" connect={false} data-lk-theme="default">
          <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950">
            <RoomInstanceMarker />
            <ClassroomLearningWorkspace
              sessionId="session-e2e"
              classId="class-e2e"
              teacherMode={teacherMode}
              classroomRole={classroomRole}
              renderTeaching={<VideoConference data-testid="teaching-panel" />}
            />
          </div>
        </LiveKitRoom>
      </App>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(<RegressionHarness />);
