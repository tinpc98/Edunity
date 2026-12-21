import { useEffect, useRef, useState } from "react";
import { useTracks } from "@livekit/components-react";
import { Track } from "livekit-client";
import { Button } from "antd";
import { EditOutlined } from "@ant-design/icons";
import BoardToolbar from "./BoardToolbar";
import InteractiveCanvas from "./InteractiveCanvas";
import { BOARD_STROKE_WIDTHS, getRenderedVideoRect, type BoardTool } from "./boardProtocol";
import type { ClassroomBoardController } from "./useClassroomBoard";

interface ScreenShareAnnotationOverlayProps {
  board: ClassroomBoardController;
  children: React.ReactNode;
}

interface OverlayBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export default function ScreenShareAnnotationOverlay({
  board,
  children,
}: ScreenShareAnnotationOverlayProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [annotating, setAnnotating] = useState(false);
  const [tool, setTool] = useState<BoardTool>("pen");
  const [color, setColor] = useState("#ef4444");
  const [strokeWidth, setStrokeWidth] = useState(BOARD_STROKE_WIDTHS[1].value);
  const [videoBox, setVideoBox] = useState<OverlayBox | null>(null);

  // Detect active screen share track in LiveKit room
  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], {
    onlySubscribed: false,
  });
  const activeScreenTrack = screenTracks[0] ?? null;
  const activeShareKey = activeScreenTrack
    ? `${activeScreenTrack.participant.identity}:${activeScreenTrack.publication?.trackSid || "share"}`
    : null;

  // Clear annotation strokes automatically whenever screen sharing stops or source changes
  useEffect(() => {
    board.syncAnnotationShareKey(activeShareKey);
    if (!activeShareKey) {
      setAnnotating(false);
    }
  }, [activeShareKey, board]);

  // Track exact rendered screen-share video rectangle (accounting for object-fit: contain & fullscreen/resizes)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !activeShareKey) {
      setVideoBox(null);
      return;
    }

    const locateScreenShareVideo = (): HTMLVideoElement | null => {
      const explicit = stage.querySelector<HTMLVideoElement>(
        '[data-lk-source="screen_share"] video, .lk-focus-layout-wrapper video'
      );
      if (explicit && explicit.clientWidth > 0 && explicit.clientHeight > 0) return explicit;
      const videos = Array.from(stage.querySelectorAll<HTMLVideoElement>("video"));
      let best: HTMLVideoElement | null = null;
      let bestArea = 0;
      for (const v of videos) {
        const area = v.clientWidth * v.clientHeight;
        if (area > bestArea) {
          best = v;
          bestArea = area;
        }
      }
      return best;
    };

    const measure = () => {
      const video = locateScreenShareVideo();
      if (!video) {
        setVideoBox(null);
        return;
      }
      const stageRect = stage.getBoundingClientRect();
      const vidRect = video.getBoundingClientRect();
      const inner = getRenderedVideoRect(video);
      if (inner.width <= 0 || inner.height <= 0) {
        setVideoBox(null);
        return;
      }
      setVideoBox({
        left: vidRect.left - stageRect.left + inner.left,
        top: vidRect.top - stageRect.top + inner.top,
        width: inner.width,
        height: inner.height,
      });
    };

    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(stage);
    const mutationObserver = new MutationObserver(measure);
    mutationObserver.observe(stage, { childList: true, subtree: true, attributes: true });
    const interval = setInterval(measure, 500);
    window.addEventListener("resize", measure);
    document.addEventListener("fullscreenchange", measure);

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      clearInterval(interval);
      window.removeEventListener("resize", measure);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, [activeShareKey]);

  const hasAnnotationContent =
    board.annotation.elements.length > 0 ||
    Object.values(board.liveStrokes).some((el) => el.surface === "annotation");

  const showCanvas = Boolean(activeShareKey && videoBox && (annotating || hasAnnotationContent));

  return (
    <div ref={stageRef} className="relative h-full w-full overflow-hidden">
      {children}

      {/* Teacher trigger button when screen sharing is active */}
      {board.canDrawAnnotation && activeShareKey && !annotating && (
        <div className="pointer-events-auto absolute left-1/2 top-3 z-30 -translate-x-1/2">
          <Button
            type="primary"
            icon={<EditOutlined />}
            className="border-none bg-teal-600 font-semibold shadow-lg hover:bg-teal-500"
            onClick={() => {
              setTool("pen");
              setAnnotating(true);
            }}
          >
            Vẽ trên màn hình
          </Button>
        </div>
      )}

      {/* Teacher floating annotation toolbar while annotating */}
      {board.canDrawAnnotation && activeShareKey && annotating && (
        <div className="pointer-events-auto absolute left-1/2 top-3 z-40 max-w-[96%] -translate-x-1/2">
          <BoardToolbar
            surface="annotation"
            tool={tool}
            color={color}
            strokeWidth={strokeWidth}
            canUndo={board.annotation.undoStack.length > 0}
            canRedo={board.annotation.redoStack.length > 0}
            canClear={board.isHost && board.annotation.elements.length > 0}
            onChangeTool={setTool}
            onChangeColor={setColor}
            onChangeStrokeWidth={setStrokeWidth}
            onUndo={() => board.undo("annotation")}
            onRedo={() => board.redo("annotation")}
            onClear={() => board.clearSurface("annotation", activeShareKey)}
            onExitAnnotation={() => setAnnotating(false)}
          />
        </div>
      )}

      {/* Transparent normalized Canvas overlay aligned to the exact rendered screen-share video */}
      {showCanvas && videoBox && (
        <div
          className="absolute z-20"
          style={{
            left: videoBox.left,
            top: videoBox.top,
            width: videoBox.width,
            height: videoBox.height,
            pointerEvents: annotating && board.canDrawAnnotation && tool !== "cursor" ? "auto" : "none",
          }}
        >
          <InteractiveCanvas
            surface="annotation"
            transparent
            elements={board.annotation.elements}
            liveStrokes={board.liveStrokes}
            interactive={annotating && board.canDrawAnnotation}
            tool={tool}
            color={color}
            strokeWidth={strokeWidth}
            authorId={board.localIdentity}
            onStartStroke={(el) => board.startStroke("annotation", el)}
            onMoveStroke={(id, pt) => board.moveStroke("annotation", id, pt)}
            onEndStroke={(el) => board.endStroke("annotation", el)}
            onAddElement={(el) => board.addElement("annotation", el)}
            onEraseElements={(ids) => board.eraseElements("annotation", ids)}
          />
        </div>
      )}
    </div>
  );
}
