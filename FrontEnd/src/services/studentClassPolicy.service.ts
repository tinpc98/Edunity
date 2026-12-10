import { apiClient } from "../api/apiClient";
import type { RefundStatus } from "../types/payment";

export interface ScheduleConfirmation {
  id: string;
  className: string;
  version: number;
  respondBy: string;
  previousFirstSessionAt: string;
  firstSessionAt: string;
  reason: string;
  paid: number | null;
  eligible: number | null;
  requiresParent: boolean;
  sessions: { sessionId: string; title: string; previousStart: string; previousEnd: string; nextStart: string; nextEnd: string }[];
}

export interface StudentRefund {
  id: string;
  caseNumber: string;
  className?: string;
  reason: string;
  reasonDetails?: string;
  status: RefundStatus;
  originalAmount: number;
  eligibleAmount: number;
  approvedAmount: number | null;
  refundMethod: string;
  beneficiary: { bankName: string; accountNumberMasked: string } | null;
  createdAt: string;
  updatedAt: string;
  timeline: { action: string; timestamp: string }[];
}

interface RefundRequestPreview {
  paid: number;
  eligible: number;
  existingId?: string;
  status?: RefundStatus;
  canSubmit: boolean;
  parentStatus: "READY" | "WAITING_LINK" | "WAITING_VERIFICATION";
}

export const studentClassPolicy = {
  confirmations: () => apiClient<ScheduleConfirmation[]>("/student/schedule-confirmations"),
  respond: (id: string, version: number, decision: "ACCEPTED" | "DECLINED", note?: string) =>
    apiClient<{ status: string }>(`/student/schedule-confirmations/${id}/respond`, { method: "POST", body: JSON.stringify({ version, decision, note }) }),
  refunds: (page: number) => apiClient<{ items: StudentRefund[]; total: number; pageSize: number }>(`/student/refunds?page=${page}&pageSize=10`),
  refund: (id: string) => apiClient<StudentRefund>(`/student/refunds/${id}`),
  previewRefund: (paymentId: string) => apiClient<RefundRequestPreview>(`/student/payments/${paymentId}/refund-request`),
  requestRefund: (paymentId: string, reason: string) => apiClient<{ id: string; status: RefundStatus }>(`/student/payments/${paymentId}/refund-request`,
    { method: "POST", body: JSON.stringify({ reason }) }),
};
