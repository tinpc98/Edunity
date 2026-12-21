import type { Participant } from "livekit-client";

export const BOARD_DATA_TOPIC = "edunity-board-v1";

export type BoardSurface = "annotation" | "whiteboard" | "presenter";
export type BoardBackground = "white" | "grid";
export type BoardMode = "lesson" | "whiteboard" | "presenter";
export type BoardTool =
  | "cursor"
  | "pen"
  | "highlighter"
  | "eraser"
  | "text"
  | "line"
  | "arrow"
  | "rect"
  | "circle";

export interface NormalizedPoint {
  /** Normalized [0..1] horizontal position relative to the logical surface */
  x: number;
  /** Normalized [0..1] vertical position relative to the logical surface */
  y: number;
}

export interface BoardElement {
  id: string;
  surface: BoardSurface;
  /** Optional page/document key for presenter surface so strokes never bleed across pages/files */
  pageKey?: string;
  tool: Exclude<BoardTool, "cursor" | "eraser">;
  authorId: string;
  color: string;
  /** Normalized width relative to a 1000px reference width (e.g. 0.003 = 3px at 1000px) */
  strokeWidth: number;
  opacity?: number;
  /** Freehand points for pen/highlighter */
  points?: NormalizedPoint[];
  /** Start/end for line/arrow/rect/circle */
  start?: NormalizedPoint;
  end?: NormalizedPoint;
  /** Text payload for text tool */
  text?: string;
  /** Normalized font size relative to 1000px reference width */
  fontSize?: number;
  createdAt: number;
}

export interface SurfaceState {
  elements: BoardElement[];
  redoStack: BoardElement[][];
  undoStack: BoardElement[][];
  background: BoardBackground;
  shareKey: string | null;
}

export interface BoardPermissionState {
  allowedStudentId: string | null;
  allowedStudentName: string | null;
  version: number;
}

export interface PresentedFileMeta {
  fileName: string;
  mimeType?: string | null;
  downloadPath?: string | null;
}

export interface PresentedContentState {
  kind: "material" | "assignment";
  id: string;
  title: string;
  description?: string;
  instructions?: string;
  dueAt?: string;
  maxScore?: number;
  /** -1 = assignment prompt text view, 0..N-1 = attachment index */
  attachmentIndex: number;
  attachments?: PresentedFileMeta[];
  /** 1-indexed page number for multi-page documents (e.g. PDF) */
  page: number;
  zoom: number;
  /** Normalized scroll ratio [0..1] for long documents */
  scrollRatio?: number;
  file?: PresentedFileMeta | null;
}

export function getPresenterPageKey(content: PresentedContentState | null): string {
  if (!content) return "none";
  if (content.kind === "material") {
    return `mat:${content.id}:p${content.page}`;
  }
  return `asg:${content.id}:att${content.attachmentIndex}:p${content.page}`;
}

export interface BoardSnapshotPayload {
  whiteboard: {
    elements: BoardElement[];
    background: BoardBackground;
  };
  annotation: {
    elements: BoardElement[];
    shareKey: string | null;
  };
  presenter: {
    elements: BoardElement[];
    content: PresentedContentState | null;
  };
  permission: BoardPermissionState;
  activeSurface: BoardMode;
}

export type BoardPacket =
  | {
      type: "stroke_start";
      sessionId: string;
      opId: string;
      surface: BoardSurface;
      element: BoardElement;
    }
  | {
      type: "stroke_move";
      sessionId: string;
      surface: BoardSurface;
      elementId: string;
      points: NormalizedPoint[];
    }
  | {
      type: "stroke_end";
      sessionId: string;
      opId: string;
      surface: BoardSurface;
      element: BoardElement;
    }
  | {
      type: "element_add";
      sessionId: string;
      opId: string;
      surface: BoardSurface;
      element: BoardElement;
    }
  | {
      type: "erase";
      sessionId: string;
      opId: string;
      surface: BoardSurface;
      elementIds: string[];
    }
  | {
      type: "undo";
      sessionId: string;
      opId: string;
      surface: BoardSurface;
      pageKey?: string;
    }
  | {
      type: "redo";
      sessionId: string;
      opId: string;
      surface: BoardSurface;
      pageKey?: string;
    }
  | {
      type: "clear";
      sessionId: string;
      opId: string;
      surface: BoardSurface;
      shareKey?: string | null;
      pageKey?: string;
    }
  | {
      type: "bg_change";
      sessionId: string;
      opId: string;
      background: BoardBackground;
    }
  | {
      type: "permission_set";
      sessionId: string;
      opId: string;
      permission: BoardPermissionState;
    }
  | {
      type: "board_mode";
      sessionId: string;
      opId: string;
      activeSurface: BoardMode;
    }
  | {
      type: "present_content";
      sessionId: string;
      opId: string;
      content: PresentedContentState | null;
    }
  | {
      type: "sync_request";
      sessionId: string;
      opId: string;
    }
  | {
      type: "sync_snapshot";
      sessionId: string;
      opId: string;
      snapshot: BoardSnapshotPayload;
    };

export const BOARD_COLORS = [
  "#0f172a", // Slate 900
  "#ef4444", // Red 500
  "#f97316", // Orange 500
  "#eab308", // Yellow 500
  "#10b981", // Emerald 500
  "#0ea5e9", // Sky 500
  "#6366f1", // Indigo 500
  "#ffffff", // White
];

export const BOARD_STROKE_WIDTHS = [
  { label: "Mảnh", value: 0.0022 },
  { label: "Vừa", value: 0.004 },
  { label: "Đậm", value: 0.007 },
  { label: "Rất đậm", value: 0.012 },
];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeBoardPacket(packet: BoardPacket): Uint8Array<ArrayBuffer> {
  const encoded = encoder.encode(JSON.stringify(packet));
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  return copy;
}

export function decodeBoardPacket(bytes: Uint8Array): BoardPacket | null {
  try {
    const parsed = JSON.parse(decoder.decode(bytes)) as BoardPacket;
    if (!parsed || typeof parsed !== "object" || typeof parsed.type !== "string" || typeof parsed.sessionId !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/**
 * Verifies whether a LiveKit participant is the session HOST using the backend-signed
 * LiveKit JWT metadata `{ role: "HOST", sessionId }` and/or explicit teacherId match.
 */
export function isHostParticipant(participant: Participant | undefined, teacherId?: string): boolean {
  if (!participant) return false;
  if (participant.metadata) {
    try {
      const meta = JSON.parse(participant.metadata) as { role?: string };
      if (meta?.role === "HOST") return true;
      if (meta?.role === "PARTICIPANT") return false;
    } catch {
      // Fallback to teacherId check below if metadata is absent/unparseable
    }
  }
  return Boolean(teacherId && participant.identity === teacherId);
}

/**
 * Authorizes an incoming BoardPacket against the verified LiveKit sender identity
 * and current teacher-granted permission state.
 */
export function isPacketAuthorized(
  packet: BoardPacket,
  senderIdentity: string | undefined,
  senderIsHost: boolean,
  permission: BoardPermissionState
): boolean {
  if (!senderIdentity) return false;
  if (packet.type === "sync_request") return true;

  // Host-only administrative packets
  if (
    packet.type === "permission_set" ||
    packet.type === "board_mode" ||
    packet.type === "present_content" ||
    packet.type === "sync_snapshot" ||
    packet.type === "bg_change"
  ) {
    return senderIsHost;
  }

  // Host can always draw/erase/clear on all surfaces
  if (senderIsHost) return true;

  // Students can ONLY draw on whiteboard or presenter when explicitly granted permission by the Host
  if (packet.surface !== "whiteboard" && packet.surface !== "presenter") return false;
  if (!permission.allowedStudentId || permission.allowedStudentId !== senderIdentity) return false;

  // Granted student may draw, add shapes/text, erase, undo/redo, or clear their whiteboard work
  return (
    packet.type === "stroke_start" ||
    packet.type === "stroke_move" ||
    packet.type === "stroke_end" ||
    packet.type === "element_add" ||
    packet.type === "erase" ||
    packet.type === "undo" ||
    packet.type === "redo"
  );
}

/**
 * Computes the exact rendered video rectangle inside an HTMLVideoElement using object-fit: contain,
 * returning pixel offsets relative to the video element's bounding box.
 */
export function getRenderedVideoRect(video: HTMLVideoElement): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  const boxW = video.clientWidth;
  const boxH = video.clientHeight;
  const vidW = video.videoWidth;
  const vidH = video.videoHeight;

  if (!boxW || !boxH || !vidW || !vidH) {
    return { left: 0, top: 0, width: boxW, height: boxH };
  }

  const boxRatio = boxW / boxH;
  const vidRatio = vidW / vidH;

  if (vidRatio > boxRatio) {
    // Letterboxed top/bottom
    const width = boxW;
    const height = boxW / vidRatio;
    return { left: 0, top: (boxH - height) / 2, width, height };
  }
  // Pillarboxed left/right
  const height = boxH;
  const width = boxH * vidRatio;
  return { left: (boxW - width) / 2, top: 0, width, height };
}

/**
 * Checks whether a normalized eraser point hits a BoardElement within a normalized radius.
 */
export function hitTestElement(el: BoardElement, point: NormalizedPoint, radius = 0.018): boolean {
  const r2 = radius * radius;
  const distSq = (a: NormalizedPoint, b: NormalizedPoint) => {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return dx * dx + dy * dy;
  };
  const distToSegmentSq = (p: NormalizedPoint, a: NormalizedPoint, b: NormalizedPoint) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return distSq(p, a);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
    return distSq(p, { x: a.x + t * dx, y: a.y + t * dy });
  };

  if ((el.tool === "pen" || el.tool === "highlighter") && el.points && el.points.length > 0) {
    const effRadius = Math.max(radius, el.strokeWidth * 1.5);
    const effR2 = effRadius * effRadius;
    if (el.points.length === 1) return distSq(point, el.points[0]) <= effR2;
    for (let i = 1; i < el.points.length; i++) {
      if (distToSegmentSq(point, el.points[i - 1], el.points[i]) <= effR2) return true;
    }
    return false;
  }

  if ((el.tool === "line" || el.tool === "arrow") && el.start && el.end) {
    return distToSegmentSq(point, el.start, el.end) <= r2;
  }

  if (el.tool === "rect" && el.start && el.end) {
    const minX = Math.min(el.start.x, el.end.x) - radius;
    const maxX = Math.max(el.start.x, el.end.x) + radius;
    const minY = Math.min(el.start.y, el.end.y) - radius;
    const maxY = Math.max(el.start.y, el.end.y) + radius;
    if (point.x < minX || point.x > maxX || point.y < minY || point.y > maxY) return false;
    // Check near any of the 4 edges or inside
    return true;
  }

  if (el.tool === "circle" && el.start && el.end) {
    const cx = (el.start.x + el.end.x) / 2;
    const cy = (el.start.y + el.end.y) / 2;
    const rx = Math.max(Math.abs(el.end.x - el.start.x) / 2, 0.005) + radius;
    const ry = Math.max(Math.abs(el.end.y - el.start.y) / 2, 0.005) + radius;
    const norm = ((point.x - cx) ** 2) / (rx * rx) + ((point.y - cy) ** 2) / (ry * ry);
    return norm <= 1;
  }

  if (el.tool === "text" && el.start) {
    const approxW = Math.max(0.06, (el.text?.length || 1) * (el.fontSize || 0.022) * 0.65);
    const approxH = (el.fontSize || 0.022) * 1.6;
    return (
      point.x >= el.start.x - radius &&
      point.x <= el.start.x + approxW + radius &&
      point.y >= el.start.y - approxH - radius &&
      point.y <= el.start.y + radius
    );
  }

  return false;
}

/**
 * Renders a list of normalized BoardElements onto a 2D canvas context.
 */
export function renderBoardElements(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elements: BoardElement[],
  options?: { background?: BoardBackground; transparent?: boolean }
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (!options?.transparent) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    if (options?.background === "grid") {
      const step = Math.max(20, Math.round(width / 32));
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = step; x < width; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
      }
      for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();
    }
  }

  const scaleRef = Math.max(width, 320);

  for (const el of elements) {
    ctx.save();
    ctx.strokeStyle = el.color;
    ctx.fillStyle = el.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const pxWidth = Math.max(1.5, el.strokeWidth * scaleRef);

    if (el.tool === "highlighter") {
      ctx.globalAlpha = el.opacity ?? 0.35;
      ctx.lineWidth = pxWidth * 3.2;
    } else {
      ctx.globalAlpha = el.opacity ?? 1;
      ctx.lineWidth = pxWidth;
    }

    if ((el.tool === "pen" || el.tool === "highlighter") && el.points && el.points.length > 0) {
      ctx.beginPath();
      const p0 = el.points[0];
      ctx.moveTo(p0.x * width, p0.y * height);
      if (el.points.length === 1) {
        ctx.lineTo(p0.x * width + 0.1, p0.y * height + 0.1);
      } else {
        for (let i = 1; i < el.points.length; i++) {
          ctx.lineTo(el.points[i].x * width, el.points[i].y * height);
        }
      }
      ctx.stroke();
    } else if ((el.tool === "line" || el.tool === "arrow") && el.start && el.end) {
      const x1 = el.start.x * width;
      const y1 = el.start.y * height;
      const x2 = el.end.x * width;
      const y2 = el.end.y * height;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      if (el.tool === "arrow") {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const headLen = Math.max(10, pxWidth * 3.5);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      }
    } else if (el.tool === "rect" && el.start && el.end) {
      const x = Math.min(el.start.x, el.end.x) * width;
      const y = Math.min(el.start.y, el.end.y) * height;
      const w = Math.abs(el.end.x - el.start.x) * width;
      const h = Math.abs(el.end.y - el.start.y) * height;
      ctx.strokeRect(x, y, w, h);
    } else if (el.tool === "circle" && el.start && el.end) {
      const cx = ((el.start.x + el.end.x) / 2) * width;
      const cy = ((el.start.y + el.end.y) / 2) * height;
      const rx = (Math.abs(el.end.x - el.start.x) / 2) * width;
      const ry = (Math.abs(el.end.y - el.start.y) / 2) * height;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (el.tool === "text" && el.start && el.text) {
      const fontPx = Math.max(14, Math.round((el.fontSize || 0.022) * scaleRef));
      ctx.font = `600 ${fontPx}px Inter, system-ui, -apple-system, sans-serif`;
      ctx.textBaseline = "bottom";
      const lines = el.text.split("\n");
      lines.forEach((line, idx) => {
        ctx.fillText(line, el.start!.x * width, el.start!.y * height + idx * fontPx * 1.25);
      });
    }

    ctx.restore();
  }

  ctx.restore();
}
