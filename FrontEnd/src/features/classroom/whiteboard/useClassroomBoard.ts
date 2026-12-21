import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMaybeRoomContext } from "@livekit/components-react";
import { ConnectionState, RoomEvent, type Participant, type RemoteParticipant } from "livekit-client";
import {
  BOARD_DATA_TOPIC,
  decodeBoardPacket,
  encodeBoardPacket,
  isHostParticipant,
  isPacketAuthorized,
  type BoardBackground,
  type BoardElement,
  type BoardMode,
  type BoardPacket,
  type BoardPermissionState,
  type BoardSurface,
  type NormalizedPoint,
  type PresentedContentState,
  type SurfaceState,
} from "./boardProtocol";

const MAX_UNDO_STEPS = 40;
const MOVE_THROTTLE_MS = 35;

const createEmptySurface = (): SurfaceState => ({
  elements: [],
  undoStack: [],
  redoStack: [],
  background: "white",
  shareKey: null,
});

export interface ClassroomBoardController {
  whiteboard: SurfaceState;
  annotation: SurfaceState;
  presenter: SurfaceState;
  presentedContent: PresentedContentState | null;
  liveStrokes: Record<string, BoardElement>;
  permission: BoardPermissionState;
  activeSurface: BoardMode;
  canDrawAnnotation: boolean;
  canDrawWhiteboard: boolean;
  canDrawPresenter: boolean;
  isHost: boolean;
  localIdentity: string;
  startStroke: (surface: BoardSurface, element: BoardElement) => void;
  moveStroke: (surface: BoardSurface, elementId: string, point: NormalizedPoint) => void;
  endStroke: (surface: BoardSurface, element: BoardElement) => void;
  addElement: (surface: BoardSurface, element: BoardElement) => void;
  eraseElements: (surface: BoardSurface, elementIds: string[]) => void;
  undo: (surface: BoardSurface, pageKey?: string) => void;
  redo: (surface: BoardSurface, pageKey?: string) => void;
  clearSurface: (surface: BoardSurface, shareKey?: string | null, pageKey?: string) => void;
  setWhiteboardBackground: (background: BoardBackground) => void;
  setStudentPermission: (studentId: string | null, studentName: string | null) => void;
  broadcastBoardMode: (mode: BoardMode) => void;
  setPresentedContent: (content: PresentedContentState | null) => void;
  syncAnnotationShareKey: (shareKey: string | null) => void;
}

export function useClassroomBoard({
  sessionId,
  teacherId,
  isHost,
  onHostBoardModeChange,
}: {
  sessionId: string;
  teacherId?: string;
  isHost: boolean;
  onHostBoardModeChange?: (mode: BoardMode) => void;
}): ClassroomBoardController {
  const room = useMaybeRoomContext();
  const [whiteboard, setWhiteboard] = useState<SurfaceState>(createEmptySurface);
  const [annotation, setAnnotation] = useState<SurfaceState>(createEmptySurface);
  const [presenter, setPresenter] = useState<SurfaceState>(createEmptySurface);
  const [presentedContent, setPresentedContentState] = useState<PresentedContentState | null>(null);
  const [liveStrokes, setLiveStrokes] = useState<Record<string, BoardElement>>({});
  const [permission, setPermission] = useState<BoardPermissionState>({
    allowedStudentId: null,
    allowedStudentName: null,
    version: 0,
  });
  const [activeSurface, setActiveSurface] = useState<BoardMode>("lesson");

  const opSeqRef = useRef(0);
  const appliedOpsRef = useRef<Set<string>>(new Set());
  const pendingPointsRef = useRef<Map<string, { surface: BoardSurface; points: NormalizedPoint[] }>>(new Map());
  const moveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs for latest state inside LiveKit event listeners without re-subscribing
  const whiteboardRef = useRef(whiteboard);
  const annotationRef = useRef(annotation);
  const presenterRef = useRef(presenter);
  const presentedContentRef = useRef(presentedContent);
  const permissionRef = useRef(permission);
  const activeSurfaceRef = useRef(activeSurface);
  const onHostBoardModeChangeRef = useRef(onHostBoardModeChange);

  useEffect(() => {
    whiteboardRef.current = whiteboard;
    annotationRef.current = annotation;
    presenterRef.current = presenter;
    presentedContentRef.current = presentedContent;
    permissionRef.current = permission;
    activeSurfaceRef.current = activeSurface;
    onHostBoardModeChangeRef.current = onHostBoardModeChange;
  }, [activeSurface, annotation, onHostBoardModeChange, permission, presentedContent, presenter, whiteboard]);

  // Reset all board state whenever sessionId changes (prevents state leakage between sessions)
  useEffect(() => {
    setWhiteboard(createEmptySurface());
    setAnnotation(createEmptySurface());
    setPresenter(createEmptySurface());
    setPresentedContentState(null);
    setLiveStrokes({});
    setPermission({ allowedStudentId: null, allowedStudentName: null, version: 0 });
    setActiveSurface("lesson");
    appliedOpsRef.current.clear();
    pendingPointsRef.current.clear();
    if (moveTimerRef.current) {
      clearTimeout(moveTimerRef.current);
      moveTimerRef.current = null;
    }
  }, [sessionId]);

  const localIdentity = room?.localParticipant?.identity || "";

  const nextOpId = useCallback(() => {
    opSeqRef.current += 1;
    return `${localIdentity || "local"}:${Date.now()}:${opSeqRef.current}`;
  }, [localIdentity]);

  const publishPacket = useCallback(
    (packet: BoardPacket, reliable = true, destinationIdentities?: string[]) => {
      if (!room || room.state !== ConnectionState.Connected) return;
      try {
        const bytes = encodeBoardPacket(packet);
        void room.localParticipant.publishData(bytes, {
          reliable,
          topic: BOARD_DATA_TOPIC,
          ...(destinationIdentities && destinationIdentities.length > 0 ? { destinationIdentities } : {}),
        });
      } catch (err) {
        console.warn("[ClassroomBoard] Failed to publish data packet:", err);
      }
    },
    [room]
  );

  const updateSurface = useCallback(
    (surface: BoardSurface, updater: (prev: SurfaceState) => SurfaceState) => {
      if (surface === "whiteboard") {
        setWhiteboard(updater);
      } else if (surface === "presenter") {
        setPresenter(updater);
      } else {
        setAnnotation(updater);
      }
    },
    []
  );

  const pushElementCommit = useCallback(
    (surface: BoardSurface, element: BoardElement) => {
      updateSurface(surface, (prev) => {
        const existsIdx = prev.elements.findIndex((item) => item.id === element.id);
        const nextElements =
          existsIdx >= 0
            ? prev.elements.map((item, idx) => (idx === existsIdx ? element : item))
            : [...prev.elements, element];
        return {
          ...prev,
          elements: nextElements,
          undoStack: [...prev.undoStack.slice(-(MAX_UNDO_STEPS - 1)), prev.elements],
          redoStack: [],
        };
      });
      setLiveStrokes((prev) => {
        if (!prev[element.id]) return prev;
        const copy = { ...prev };
        delete copy[element.id];
        return copy;
      });
    },
    [updateSurface]
  );

  const applyLocalOrRemotePacket = useCallback(
    (packet: BoardPacket, sender?: Participant) => {
      if (packet.sessionId !== sessionId) return;

      if ("opId" in packet && packet.opId) {
        if (appliedOpsRef.current.has(packet.opId)) return;
        appliedOpsRef.current.add(packet.opId);
        if (appliedOpsRef.current.size > 4000) {
          const trimmed = Array.from(appliedOpsRef.current).slice(-2000);
          appliedOpsRef.current = new Set(trimmed);
        }
      }

      switch (packet.type) {
        case "stroke_start":
          setLiveStrokes((prev) => ({ ...prev, [packet.element.id]: packet.element }));
          break;
        case "stroke_move":
          setLiveStrokes((prev) => {
            const existing = prev[packet.elementId];
            if (!existing) return prev;
            return {
              ...prev,
              [packet.elementId]: {
                ...existing,
                points: [...(existing.points || []), ...packet.points],
              },
            };
          });
          break;
        case "stroke_end":
        case "element_add":
          pushElementCommit(packet.surface, packet.element);
          break;
        case "erase": {
          const removeSet = new Set(packet.elementIds);
          if (removeSet.size === 0) break;
          updateSurface(packet.surface, (prev) => {
            const nextElements = prev.elements.filter((el) => !removeSet.has(el.id));
            if (nextElements.length === prev.elements.length) return prev;
            return {
              ...prev,
              elements: nextElements,
              undoStack: [...prev.undoStack.slice(-(MAX_UNDO_STEPS - 1)), prev.elements],
              redoStack: [],
            };
          });
          break;
        }
        case "undo":
          updateSurface(packet.surface, (prev) => {
            if (prev.undoStack.length === 0) return prev;
            const previous = prev.undoStack[prev.undoStack.length - 1];
            return {
              ...prev,
              elements: previous,
              undoStack: prev.undoStack.slice(0, -1),
              redoStack: [...prev.redoStack.slice(-(MAX_UNDO_STEPS - 1)), prev.elements],
            };
          });
          break;
        case "redo":
          updateSurface(packet.surface, (prev) => {
            if (prev.redoStack.length === 0) return prev;
            const next = prev.redoStack[prev.redoStack.length - 1];
            return {
              ...prev,
              elements: next,
              redoStack: prev.redoStack.slice(0, -1),
              undoStack: [...prev.undoStack.slice(-(MAX_UNDO_STEPS - 1)), prev.elements],
            };
          });
          break;
        case "clear":
          updateSurface(packet.surface, (prev) => {
            const nextElements = packet.pageKey
              ? prev.elements.filter((el) => el.pageKey !== packet.pageKey)
              : [];
            return {
              ...prev,
              elements: nextElements,
              undoStack:
                prev.elements.length !== nextElements.length
                  ? [...prev.undoStack.slice(-(MAX_UNDO_STEPS - 1)), prev.elements]
                  : prev.undoStack,
              redoStack: [],
              ...(packet.shareKey !== undefined ? { shareKey: packet.shareKey } : {}),
            };
          });
          setLiveStrokes((prev) => {
            const next: Record<string, BoardElement> = {};
            for (const [key, val] of Object.entries(prev)) {
              const matchesSurface = val.surface === packet.surface;
              const matchesPage = !packet.pageKey || val.pageKey === packet.pageKey;
              if (!(matchesSurface && matchesPage)) next[key] = val;
            }
            return next;
          });
          break;
        case "bg_change":
          setWhiteboard((prev) => ({ ...prev, background: packet.background }));
          break;
        case "permission_set":
          setPermission((prev) => {
            if (packet.permission.version < prev.version) return prev;
            return packet.permission;
          });
          break;
        case "board_mode":
          setActiveSurface(packet.activeSurface);
          onHostBoardModeChangeRef.current?.(packet.activeSurface);
          break;
        case "present_content":
          setPresentedContentState(packet.content);
          if (packet.content) {
            setActiveSurface("presenter");
            onHostBoardModeChangeRef.current?.("presenter");
          } else {
            setActiveSurface("lesson");
            onHostBoardModeChangeRef.current?.("lesson");
          }
          break;
        case "sync_request":
          if (isHost && sender?.identity) {
            publishPacket(
              {
                type: "sync_snapshot",
                sessionId,
                opId: nextOpId(),
                snapshot: {
                  whiteboard: {
                    elements: whiteboardRef.current.elements,
                    background: whiteboardRef.current.background,
                  },
                  annotation: {
                    elements: annotationRef.current.elements,
                    shareKey: annotationRef.current.shareKey,
                  },
                  presenter: {
                    elements: presenterRef.current.elements,
                    content: presentedContentRef.current,
                  },
                  permission: permissionRef.current,
                  activeSurface: activeSurfaceRef.current,
                },
              },
              true,
              [sender.identity]
            );
          }
          break;
        case "sync_snapshot":
          if (!isHost) {
            setWhiteboard((prev) => ({
              ...prev,
              elements: packet.snapshot.whiteboard.elements || [],
              background: packet.snapshot.whiteboard.background || "white",
              undoStack: [],
              redoStack: [],
            }));
            setAnnotation((prev) => ({
              ...prev,
              elements: packet.snapshot.annotation.elements || [],
              shareKey: packet.snapshot.annotation.shareKey ?? null,
              undoStack: [],
              redoStack: [],
            }));
            if (packet.snapshot.presenter) {
              setPresenter((prev) => ({
                ...prev,
                elements: packet.snapshot.presenter.elements || [],
                undoStack: [],
                redoStack: [],
              }));
              setPresentedContentState(packet.snapshot.presenter.content ?? null);
            }
            setPermission((prev) =>
              packet.snapshot.permission.version >= prev.version ? packet.snapshot.permission : prev
            );
            setActiveSurface(packet.snapshot.activeSurface || "lesson");
            if (
              packet.snapshot.activeSurface === "whiteboard" ||
              packet.snapshot.activeSurface === "presenter"
            ) {
              onHostBoardModeChangeRef.current?.(packet.snapshot.activeSurface);
            }
          }
          break;
      }
    },
    [isHost, nextOpId, publishPacket, pushElementCommit, sessionId, updateSurface]
  );

  // Subscribe to LiveKit DataReceived & reconnect/late-join sync
  useEffect(() => {
    if (!room) return;

    const handleData = (payload: Uint8Array, participant?: RemoteParticipant, _kind?: unknown, topic?: string) => {
      if (topic && topic !== BOARD_DATA_TOPIC) return;
      const packet = decodeBoardPacket(payload);
      if (!packet || packet.sessionId !== sessionId) return;

      const senderIsHost = isHostParticipant(participant, teacherId);
      if (!isPacketAuthorized(packet, participant?.identity, senderIsHost, permissionRef.current)) {
        return;
      }

      applyLocalOrRemotePacket(packet, participant);
    };

    const requestSync = () => {
      if (isHost) return;
      publishPacket({ type: "sync_request", sessionId, opId: nextOpId() }, true);
    };

    // If a participant who had drawing permission disconnects, revoke gracefully on Host
    const handleParticipantDisconnected = (participant: RemoteParticipant) => {
      if (!isHost) return;
      if (permissionRef.current.allowedStudentId === participant.identity) {
        const nextPerm: BoardPermissionState = {
          allowedStudentId: null,
          allowedStudentName: null,
          version: permissionRef.current.version + 1,
        };
        const pkt: BoardPacket = {
          type: "permission_set",
          sessionId,
          opId: nextOpId(),
          permission: nextPerm,
        };
        applyLocalOrRemotePacket(pkt);
        publishPacket(pkt, true);
      }
    };

    room.on(RoomEvent.DataReceived, handleData);
    room.on(RoomEvent.Connected, requestSync);
    room.on(RoomEvent.Reconnected, requestSync);
    room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

    // If already connected when hook mounts (e.g. student joined late), request snapshot immediately
    if (room.state === ConnectionState.Connected && !isHost) {
      const timer = setTimeout(requestSync, 400);
      return () => {
        clearTimeout(timer);
        room.off(RoomEvent.DataReceived, handleData);
        room.off(RoomEvent.Connected, requestSync);
        room.off(RoomEvent.Reconnected, requestSync);
        room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
      };
    }

    return () => {
      room.off(RoomEvent.DataReceived, handleData);
      room.off(RoomEvent.Connected, requestSync);
      room.off(RoomEvent.Reconnected, requestSync);
      room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
    };
  }, [applyLocalOrRemotePacket, isHost, nextOpId, publishPacket, room, sessionId, teacherId]);

  const canDrawAnnotation = isHost;
  const canDrawWhiteboard = isHost || Boolean(localIdentity && permission.allowedStudentId === localIdentity);
  const canDrawPresenter = canDrawWhiteboard;

  const canDrawSurface = useCallback(
    (surface: BoardSurface) =>
      surface === "annotation" ? canDrawAnnotation : surface === "presenter" ? canDrawPresenter : canDrawWhiteboard,
    [canDrawAnnotation, canDrawPresenter, canDrawWhiteboard]
  );

  const flushPendingMoves = useCallback(() => {
    moveTimerRef.current = null;
    for (const [elementId, entry] of pendingPointsRef.current.entries()) {
      if (entry.points.length === 0) continue;
      publishPacket(
        {
          type: "stroke_move",
          sessionId,
          surface: entry.surface,
          elementId,
          points: entry.points,
        },
        false
      );
    }
    pendingPointsRef.current.clear();
  }, [publishPacket, sessionId]);

  const startStroke = useCallback(
    (surface: BoardSurface, element: BoardElement) => {
      if (!canDrawSurface(surface)) return;
      const pkt: BoardPacket = {
        type: "stroke_start",
        sessionId,
        opId: nextOpId(),
        surface,
        element,
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, canDrawSurface, nextOpId, publishPacket, sessionId]
  );

  const moveStroke = useCallback(
    (surface: BoardSurface, elementId: string, point: NormalizedPoint) => {
      if (!canDrawSurface(surface)) return;

      setLiveStrokes((prev) => {
        const existing = prev[elementId];
        if (!existing) return prev;
        return {
          ...prev,
          [elementId]: { ...existing, points: [...(existing.points || []), point] },
        };
      });

      const existingBatch = pendingPointsRef.current.get(elementId);
      if (existingBatch) {
        existingBatch.points.push(point);
      } else {
        pendingPointsRef.current.set(elementId, { surface, points: [point] });
      }
      if (!moveTimerRef.current) {
        moveTimerRef.current = setTimeout(flushPendingMoves, MOVE_THROTTLE_MS);
      }
    },
    [canDrawSurface, flushPendingMoves]
  );

  const endStroke = useCallback(
    (surface: BoardSurface, element: BoardElement) => {
      if (!canDrawSurface(surface)) return;
      pendingPointsRef.current.delete(element.id);
      const pkt: BoardPacket = {
        type: "stroke_end",
        sessionId,
        opId: nextOpId(),
        surface,
        element,
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, canDrawSurface, nextOpId, publishPacket, sessionId]
  );

  const addElement = useCallback(
    (surface: BoardSurface, element: BoardElement) => {
      if (!canDrawSurface(surface)) return;
      const pkt: BoardPacket = {
        type: "element_add",
        sessionId,
        opId: nextOpId(),
        surface,
        element,
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, canDrawSurface, nextOpId, publishPacket, sessionId]
  );

  const eraseElements = useCallback(
    (surface: BoardSurface, elementIds: string[]) => {
      if (!canDrawSurface(surface) || elementIds.length === 0) return;
      const pkt: BoardPacket = {
        type: "erase",
        sessionId,
        opId: nextOpId(),
        surface,
        elementIds,
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, canDrawSurface, nextOpId, publishPacket, sessionId]
  );

  const undo = useCallback(
    (surface: BoardSurface, pageKey?: string) => {
      if (!canDrawSurface(surface)) return;
      const pkt: BoardPacket = {
        type: "undo",
        sessionId,
        opId: nextOpId(),
        surface,
        ...(pageKey ? { pageKey } : {}),
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, canDrawSurface, nextOpId, publishPacket, sessionId]
  );

  const redo = useCallback(
    (surface: BoardSurface, pageKey?: string) => {
      if (!canDrawSurface(surface)) return;
      const pkt: BoardPacket = {
        type: "redo",
        sessionId,
        opId: nextOpId(),
        surface,
        ...(pageKey ? { pageKey } : {}),
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, canDrawSurface, nextOpId, publishPacket, sessionId]
  );

  const clearSurface = useCallback(
    (surface: BoardSurface, shareKey?: string | null, pageKey?: string) => {
      if (!isHost) return;
      const pkt: BoardPacket = {
        type: "clear",
        sessionId,
        opId: nextOpId(),
        surface,
        ...(shareKey !== undefined ? { shareKey } : {}),
        ...(pageKey ? { pageKey } : {}),
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, isHost, nextOpId, publishPacket, sessionId]
  );

  const setWhiteboardBackground = useCallback(
    (background: BoardBackground) => {
      if (!isHost) return;
      const pkt: BoardPacket = { type: "bg_change", sessionId, opId: nextOpId(), background };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, isHost, nextOpId, publishPacket, sessionId]
  );

  const setStudentPermission = useCallback(
    (studentId: string | null, studentName: string | null) => {
      if (!isHost) return;
      const nextPerm: BoardPermissionState = {
        allowedStudentId: studentId,
        allowedStudentName: studentId ? studentName : null,
        version: permissionRef.current.version + 1,
      };
      const pkt: BoardPacket = {
        type: "permission_set",
        sessionId,
        opId: nextOpId(),
        permission: nextPerm,
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, isHost, nextOpId, publishPacket, sessionId]
  );

  const broadcastBoardMode = useCallback(
    (mode: BoardMode) => {
      if (!isHost) return;
      const pkt: BoardPacket = {
        type: "board_mode",
        sessionId,
        opId: nextOpId(),
        activeSurface: mode,
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, isHost, nextOpId, publishPacket, sessionId]
  );

  const setPresentedContent = useCallback(
    (content: PresentedContentState | null) => {
      if (!isHost) return;
      const pkt: BoardPacket = {
        type: "present_content",
        sessionId,
        opId: nextOpId(),
        content,
      };
      applyLocalOrRemotePacket(pkt);
      publishPacket(pkt, true);
    },
    [applyLocalOrRemotePacket, isHost, nextOpId, publishPacket, sessionId]
  );

  const syncAnnotationShareKey = useCallback(
    (shareKey: string | null) => {
      const currentKey = annotationRef.current.shareKey;
      if (currentKey === shareKey) return;

      // For non-hosts, never wipe a freshly received sync_snapshot just because the local
      // screen-share video track hasn't finished subscribing yet (shareKey === null).
      if (!isHost) {
        if (shareKey && currentKey && shareKey !== currentKey) {
          setAnnotation((prev) => ({
            ...prev,
            elements: [],
            undoStack: [],
            redoStack: [],
            shareKey,
          }));
        }
        return;
      }

      // Host: whenever share source stops or changes, clear annotations locally and broadcast clear
      setAnnotation((prev) => ({
        ...prev,
        elements: [],
        undoStack: [],
        redoStack: [],
        shareKey,
      }));
      setLiveStrokes((prev) => {
        const next: Record<string, BoardElement> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (v.surface !== "annotation") next[k] = v;
        }
        return next;
      });
      publishPacket(
        { type: "clear", sessionId, opId: nextOpId(), surface: "annotation", shareKey },
        true
      );
    },
    [isHost, nextOpId, publishPacket, sessionId]
  );

  return useMemo(
    () => ({
      whiteboard,
      annotation,
      presenter,
      presentedContent,
      liveStrokes,
      permission,
      activeSurface,
      canDrawAnnotation,
      canDrawWhiteboard,
      canDrawPresenter,
      isHost,
      localIdentity,
      startStroke,
      moveStroke,
      endStroke,
      addElement,
      eraseElements,
      undo,
      redo,
      clearSurface,
      setWhiteboardBackground,
      setStudentPermission,
      broadcastBoardMode,
      setPresentedContent,
      syncAnnotationShareKey,
    }),
    [
      activeSurface,
      addElement,
      annotation,
      broadcastBoardMode,
      canDrawAnnotation,
      canDrawPresenter,
      canDrawWhiteboard,
      clearSurface,
      endStroke,
      eraseElements,
      isHost,
      liveStrokes,
      localIdentity,
      moveStroke,
      permission,
      presentedContent,
      presenter,
      redo,
      setPresentedContent,
      setStudentPermission,
      setWhiteboardBackground,
      startStroke,
      syncAnnotationShareKey,
      undo,
      whiteboard,
    ]
  );
}
