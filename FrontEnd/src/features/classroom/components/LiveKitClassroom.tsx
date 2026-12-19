import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoConference,
  useParticipants,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { useState } from "react";
import { DisconnectReason } from "livekit-client";
import ClassroomHeader from "./ClassroomHeader";
import ClassroomLearningWorkspace from "./ClassroomLearningWorkspace";
import type { ClassroomRole } from "../../../types/session";
import type { SessionControl } from "./ClassroomHeader";

interface LiveKitClassroomProps {
  serverUrl: string;
  token: string;
  sessionTitle: string;
  className?: string;
  sessionId: string;
  classId?: string;
  teacherId?: string;
  teacherMode: boolean;
  role: ClassroomRole;
  startDatetime?: string;
  initialVideoEnabled: boolean;
  initialAudioEnabled: boolean;
  onOpenAttendance?: () => void;
  onLeaveRoom: () => void;
  onEndSession?: () => void;
  isEndingSession?: boolean;
  sessionControl?: SessionControl;
  /**
   * Asks the backend for a fresh token (it re-checks the Session is still running); the new token remounts the room.
   * Undefined once the parent's retry limit is reached.
   */
  onReconnect?: () => void;
  /** The media connection is up: the parent resets its retry counter */
  onConnected?: () => void;
  /** The room was closed server-side (Teacher ended the Session): refresh the live status */
  onRoomClosed?: () => void;
  onAssessmentAttemptChange?: (active: boolean) => void;
  onClassroomSubmitted?: () => void;
}

function ClassroomInner({
  sessionTitle,
  className,
  sessionId,
  classId,
  teacherId,
  teacherMode,
  role,
  startDatetime,
  onOpenAttendance,
  onLeaveRoom,
  onEndSession,
  isEndingSession,
  sessionControl,
  connectionError,
  onReconnect,
  onAssessmentAttemptChange,
  onClassroomSubmitted,
}: Omit<
  LiveKitClassroomProps,
  | "serverUrl" | "token" | "initialVideoEnabled" | "initialAudioEnabled" | "onConnected" | "onRoomClosed"
> & { connectionError?: string | null }) {
  const participants = useParticipants();

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-950 overflow-hidden">
      <ClassroomHeader
        sessionTitle={sessionTitle}
        className={className}
        role={role}
        participantCount={participants.length}
        startDatetime={startDatetime}
        onOpenAttendance={onOpenAttendance}
        onLeaveRoom={onLeaveRoom}
        onEndSession={onEndSession}
        isEndingSession={isEndingSession}
        sessionControl={sessionControl}
      />
      {connectionError && (
        <div role="status" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-950 px-4 py-2 text-sm text-amber-100">
          <span>LiveKit đã ngắt kết nối: {connectionError}</span>
          <div className="flex gap-2">
            {onReconnect && <button type="button" className="rounded border border-amber-200/50 px-2 py-1" onClick={onReconnect}>Thử kết nối lại</button>}
            <button type="button" className="rounded border border-slate-300/50 px-2 py-1" onClick={onLeaveRoom}>Rời phòng</button>
          </div>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ClassroomLearningWorkspace
          sessionId={sessionId}
          classId={classId}
          teacherId={teacherId}
          teacherMode={teacherMode}
          classroomRole={role}
          renderTeaching={<VideoConference />}
          onAttemptActiveChange={onAssessmentAttemptChange}
          onClassroomSubmitted={onClassroomSubmitted}
        />
        <RoomAudioRenderer />
      </div>
    </div>
  );
}

const describeConnectionError = (reason?: DisconnectReason, error?: Error) => {
  if (error) return `Không kết nối được tới máy chủ LiveKit: ${error.message}`;
  switch (reason) {
    case DisconnectReason.DUPLICATE_IDENTITY:
      return "Tài khoản này vừa vào lớp ở một tab hoặc thiết bị khác, nên phiên ở đây đã bị ngắt.";
    case DisconnectReason.PARTICIPANT_REMOVED:
      return "Bạn đã bị đưa ra khỏi phòng học.";
    case DisconnectReason.ROOM_DELETED:
    case DisconnectReason.ROOM_CLOSED:
      return "Phòng học đã đóng.";
    case DisconnectReason.JOIN_FAILURE:
      return "Không vào được phòng LiveKit. Kiểm tra LIVEKIT_URL / API key / secret trong BackEnd/.env.";
    default:
      return "Mất kết nối tới phòng học.";
  }
};

export default function LiveKitClassroom(props: LiveKitClassroomProps) {
  // A failed or dropped LiveKit connection used to call onLeaveRoom and silently send the user back to the schedule.
  // Only a disconnect the user asked for leaves; anything else shows the reason with a retry.
  const [connectionError, setConnectionError] = useState<string | null>(null);

  return (
    <LiveKitRoom
      key={props.token}
      serverUrl={props.serverUrl}
      token={props.token}
      connect={true}
      video={props.initialVideoEnabled}
      audio={props.initialAudioEnabled}
      onConnected={props.onConnected}
      onDisconnected={(reason) => {
        if (reason === DisconnectReason.CLIENT_INITIATED) return props.onLeaveRoom();
        if (reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.ROOM_CLOSED) props.onRoomClosed?.();
        setConnectionError(describeConnectionError(reason));
      }}
      onError={(error) => {
        console.error("[LiveKit] error:", error);
        // Camera/microphone failures are reported here too; they must not close the room.
        if (["NotAllowedError", "NotFoundError", "NotReadableError", "OverconstrainedError"].includes(error.name)) return;
        setConnectionError(describeConnectionError(undefined, error));
      }}
      data-lk-theme="default"
      className="flex-1 flex flex-col h-screen w-screen bg-slate-950 overflow-hidden"
    >
      <ClassroomInner
        sessionTitle={props.sessionTitle}
        className={props.className}
        sessionId={props.sessionId}
        classId={props.classId}
        teacherId={props.teacherId}
        teacherMode={props.teacherMode}
        role={props.role}
        startDatetime={props.startDatetime}
        onOpenAttendance={props.onOpenAttendance}
        onLeaveRoom={props.onLeaveRoom}
        onEndSession={props.onEndSession}
        isEndingSession={props.isEndingSession}
        sessionControl={props.sessionControl}
        connectionError={connectionError}
        onReconnect={props.onReconnect ? () => {
          setConnectionError(null);
          props.onReconnect?.();
        } : undefined}
        onAssessmentAttemptChange={props.onAssessmentAttemptChange}
        onClassroomSubmitted={props.onClassroomSubmitted}
      />
    </LiveKitRoom>
  );
}
