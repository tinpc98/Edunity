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
  paid: number;
  eligible: number;
  sessions: { sessionId: string; title: string; previousStart: string; previousEnd: string; nextStart: string; nextEnd: string }[];
}

export interface Beneficiary {
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
}

export interface StudentRefund {
  id: string;
  caseNumber: string;
  className?: string;
  reason: string;
  status: RefundStatus;
  originalAmount: number;
  eligibleAmount: number;
  approvedAmount: number | null;
  refundMethod: string;
  beneficiary: { bankName: string; accountNumberMasked: string } | null;
  canSupplyBeneficiary: boolean;
  beneficiaryRequested: boolean;
  createdAt: string;
  updatedAt: string;
  timeline: { action: string; timestamp: string }[];
}

export const studentClassPolicy = {
  confirmations: () => apiClient<ScheduleConfirmation[]>("/student/schedule-confirmations"),
  respond: (id: string, version: number, decision: "ACCEPTED" | "DECLINED") =>
    apiClient(`/student/schedule-confirmations/${id}/respond`, { method: "POST", body: JSON.stringify({ version, decision }) }),
  refunds: (page: number) => apiClient<{ items: StudentRefund[]; total: number; pageSize: number }>(`/student/refunds?page=${page}&pageSize=10`),
  refund: (id: string) => apiClient<StudentRefund>(`/student/refunds/${id}`),
  beneficiary: (id: string, data: Beneficiary) => apiClient<StudentRefund>(`/student/refunds/${id}/beneficiary`, { method: "PUT", body: JSON.stringify(data) }),
};
