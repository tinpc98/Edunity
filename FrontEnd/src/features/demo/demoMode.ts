import { apiClient } from "../../api/apiClient";
import type { PagedResult } from "../../types/catalog";

export interface DemoSession {
  id: string;
  title: string;
  teacherId: string;
  status: string;
  roomState: string;
  startDatetime: string;
  actualStartAt?: string | null;
  actualEndAt?: string | null;
}

export interface DemoStatus {
  enabled: boolean;
  configured: boolean;
  classId?: string;
  className?: string;
  courseId?: string;
  courseTitle?: string;
  canChangeCourse?: boolean;
  controllerIds?: string[];
  durationMinutes: number;
  canControl: boolean;
  canJoin: boolean;
  canPrepare: boolean;
  state: "READY" | "LIVE" | "COMPLETED";
  session: DemoSession | null;
}

export interface DemoParticipant {
  _id: string;
  studentId?: { studentProfile?: { fullName?: string } };
  isCurrentlyConnected?: boolean;
  attendancePercentage?: number;
}

export const demoKey = ["demo-mode"] as const;
export const demoStatus = () => apiClient<DemoStatus | null>("/demo-mode");
export const demoLabels = { READY: "Chưa bắt đầu", LIVE: "Đang diễn ra", COMPLETED: "Đã kết thúc" };
export const startDemo = () => apiClient<DemoSession>("/teacher/demo-mode/start", { method: "POST" });
export const demoHistory = (page: number) => apiClient<PagedResult<DemoSession>>(`/admin/demo-mode/sessions?page=${page}`);
export const demoParticipants = (id: string, page: number) =>
  apiClient<PagedResult<DemoParticipant>>(`/admin/demo-mode/sessions/${id}/participants?page=${page}`);
export const demoTime = (value: string) => new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
