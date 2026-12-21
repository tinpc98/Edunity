import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  clamp01,
  hitTestElement,
  renderBoardElements,
  type BoardBackground,
  type BoardElement,
  type BoardSurface,
  type BoardTool,
  type NormalizedPoint,
} from "./boardProtocol";

export interface InteractiveCanvasHandle {
  exportPng: (filename?: string) => void;
}

interface InteractiveCanvasProps {
  surface: BoardSurface;
  pageKey?: string;
  elements: BoardElement[];
  liveStrokes: Record<string, BoardElement>;
  interactive: boolean;
  transparent?: boolean;
  background?: BoardBackground;
  tool: BoardTool;
  color: string;
  strokeWidth: number;
  authorId: string;
  onStartStroke: (element: BoardElement) => void;
  onMoveStroke: (elementId: string, point: NormalizedPoint) => void;
  onEndStroke: (element: BoardElement) => void;
  onAddElement: (element: BoardElement) => void;
  onEraseElements: (elementIds: string[]) => void;
}

const InteractiveCanvas = forwardRef<InteractiveCanvasHandle, InteractiveCanvasProps>(
  function InteractiveCanvas(
    {
      surface,
      pageKey,
      elements,
      liveStrokes,
      interactive,
      transparent = false,
      background = "white",
      tool,
      color,
      strokeWidth,
      authorId,
      onStartStroke,
      onMoveStroke,
      onEndStroke,
      onAddElement,
      onEraseElements,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState({ width: 800, height: 500 });
    const [draftElement, setDraftElement] = useState<BoardElement | null>(null);
    const [textInput, setTextInput] = useState<{
      xPx: number;
      yPx: number;
      norm: NormalizedPoint;
      value: string;
    } | null>(null);

    const activeStrokeRef = useRef<BoardElement | null>(null);
    const erasedInDragRef = useRef<Set<string>>(new Set());
    const elementsRef = useRef(elements);
    useEffect(() => {
      elementsRef.current = elements;
    }, [elements]);

    // Observe container dimensions so canvas stays sharp on resize / fullscreen
    useEffect(() => {
      const node = containerRef.current;
      if (!node) return;
      const update = () => {
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
        }
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(node);
      window.addEventListener("resize", update);
      window.addEventListener("orientationchange", update);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", update);
        window.removeEventListener("orientationchange", update);
      };
    }, []);

    const combinedElements = useMemo(() => {
      const liveForSurface = Object.values(liveStrokes).filter(
        (el) => el.surface === surface && (!pageKey || el.pageKey === pageKey)
      );
      const list = [...elements, ...liveForSurface];
      if (draftElement) list.push(draftElement);
      return list;
    }, [draftElement, elements, liveStrokes, pageKey, surface]);

    // Render to 2D canvas with devicePixelRatio
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(size.width * dpr));
      const targetH = Math.max(1, Math.round(size.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderBoardElements(ctx, size.width, size.height, combinedElements, {
        background,
        transparent,
      });
    }, [background, combinedElements, size.height, size.width, transparent]);

    useImperativeHandle(
      ref,
      () => ({
        exportPng: (filename = `edunity-bang-trang-${Date.now()}.png`) => {
          const out = document.createElement("canvas");
          const exportW = Math.max(1600, size.width * 2);
          const exportH = Math.max(900, Math.round((exportW * size.height) / Math.max(1, size.width)));
          out.width = exportW;
          out.height = exportH;
          const ctx = out.getContext("2d");
          if (!ctx) return;
          renderBoardElements(ctx, exportW, exportH, combinedElements, {
            background,
            transparent: false,
          });
          const link = document.createElement("a");
          link.download = filename;
          link.href = out.toDataURL("image/png");
          link.click();
        },
      }),
      [background, combinedElements, size.height, size.width]
    );

    const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): NormalizedPoint => {
      const rect = e.currentTarget.getBoundingClientRect();
      return {
        x: clamp01((e.clientX - rect.left) / Math.max(1, rect.width)),
        y: clamp01((e.clientY - rect.top) / Math.max(1, rect.height)),
      };
    };

    const commitTextInput = () => {
      if (!textInput) return;
      const trimmed = textInput.value.trim();
      if (trimmed) {
        onAddElement({
          id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          surface,
          ...(pageKey ? { pageKey } : {}),
          tool: "text",
          authorId,
          color,
          strokeWidth,
          start: textInput.norm,
          text: trimmed,
          fontSize: 0.024,
          createdAt: Date.now(),
        });
      }
      setTextInput(null);
    };

    const canPointerDraw = interactive && tool !== "cursor";

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!canPointerDraw) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();

      const point = getNormalizedPoint(e);

      if (tool === "text") {
        if (textInput) commitTextInput();
        const rect = e.currentTarget.getBoundingClientRect();
        setTextInput({
          xPx: Math.max(8, Math.min(rect.width - 180, e.clientX - rect.left)),
          yPx: Math.max(24, Math.min(rect.height - 40, e.clientY - rect.top)),
          norm: point,
          value: "",
        });
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);

      if (tool === "eraser") {
        erasedInDragRef.current.clear();
        const hitIds = elementsRef.current
          .filter((el) => hitTestElement(el, point))
          .map((el) => el.id);
        if (hitIds.length > 0) {
          hitIds.forEach((id) => erasedInDragRef.current.add(id));
          onEraseElements(hitIds);
        }
        return;
      }

      const id = `el_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      if (tool === "pen" || tool === "highlighter") {
        const el: BoardElement = {
          id,
          surface,
          ...(pageKey ? { pageKey } : {}),
          tool,
          authorId,
          color,
          strokeWidth,
          opacity: tool === "highlighter" ? 0.35 : 1,
          points: [point],
          createdAt: Date.now(),
        };
        activeStrokeRef.current = el;
        onStartStroke(el);
        return;
      }

      // Shape tools: line, arrow, rect, circle
      const shape: BoardElement = {
        id,
        surface,
        ...(pageKey ? { pageKey } : {}),
        tool,
        authorId,
        color,
        strokeWidth,
        start: point,
        end: point,
        createdAt: Date.now(),
      };
      activeStrokeRef.current = shape;
      setDraftElement(shape);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!canPointerDraw) return;
      const point = getNormalizedPoint(e);

      if (tool === "eraser" && e.buttons > 0) {
        const hitIds = elementsRef.current
          .filter((el) => !erasedInDragRef.current.has(el.id) && hitTestElement(el, point))
          .map((el) => el.id);
        if (hitIds.length > 0) {
          hitIds.forEach((id) => erasedInDragRef.current.add(id));
          onEraseElements(hitIds);
        }
        return;
      }

      const current = activeStrokeRef.current;
      if (!current) return;

      if (current.tool === "pen" || current.tool === "highlighter") {
        const pts = current.points || [];
        const last = pts[pts.length - 1];
        if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.002) return;
        current.points = [...pts, point];
        onMoveStroke(current.id, point);
      } else {
        const updated: BoardElement = { ...current, end: point };
        activeStrokeRef.current = updated;
        setDraftElement(updated);
      }
    };

    const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (tool === "eraser") {
        erasedInDragRef.current.clear();
        return;
      }
      const current = activeStrokeRef.current;
      if (!current) return;
      activeStrokeRef.current = null;

      if (current.tool === "pen" || current.tool === "highlighter") {
        onEndStroke(current);
      } else {
        setDraftElement(null);
        if (
          current.start &&
          current.end &&
          Math.hypot(current.end.x - current.start.x, current.end.y - current.start.y) > 0.004
        ) {
          onAddElement(current);
        }
      }
    };

    const cursorClass = !canPointerDraw
      ? "cursor-default"
      : tool === "text"
        ? "cursor-text"
        : tool === "eraser"
          ? "cursor-cell"
          : "cursor-crosshair";

    return (
      <div
        ref={containerRef}
        className={`relative h-full w-full select-none overflow-hidden ${
          canPointerDraw ? "pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <canvas
          ref={canvasRef}
          className={`block h-full w-full ${cursorClass}`}
          style={{ touchAction: canPointerDraw ? "none" : "auto" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
        />

        {textInput && canPointerDraw && (
          <div
            className="pointer-events-auto absolute z-30"
            style={{ left: textInput.xPx, top: Math.max(4, textInput.yPx - 32) }}
          >
            <input
              autoFocus
              type="text"
              value={textInput.value}
              placeholder="Nhập chú thích rồi nhấn Enter..."
              onChange={(e) => setTextInput((prev) => (prev ? { ...prev, value: e.target.value } : null))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitTextInput();
                } else if (e.key === "Escape") {
                  setTextInput(null);
                }
              }}
              onBlur={commitTextInput}
              className="min-w-[180px] rounded-md border-2 border-teal-500 bg-white/95 px-2 py-1 text-sm font-semibold text-slate-900 shadow-lg outline-none"
              style={{ color: color === "#ffffff" ? "#0f172a" : color }}
            />
          </div>
        )}
      </div>
    );
  }
);

export default InteractiveCanvas;
