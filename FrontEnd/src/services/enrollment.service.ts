import { apiClient } from "../api/apiClient";
import type {
  ApiEnrollment,
  Enrollment,
  ClassAvailability,
  PagedEnrollmentsResponse,
  TransferOptionsResponse,
  CancellationResolutionResult,
} from "../types/enrollment";
import { adaptEnrollment, adaptEnrollments } from "../api/enrollmentAdapters";
import type { TuitionEnrollmentAccess } from "../types/enrollment";
import { adaptClassAvailability } from "../api/classAdapters";

export const enrollmentKeys = {
  all: ["enrollments"] as const,
  myList: (page = 1, limit = 20) => ["enrollments", "myList", page, limit] as const,
  detail: (id: string) => ["enrollments", "detail", id] as const,
  tuitionAccess: (userId?: string) => ["enrollments", "tuitionAccess", userId] as const,
  availability: (classId: string) => ["classes", "availability", classId] as const,
};

export const enrollmentService = {
  getTuitionAccess: () => apiClient<{ mode: TuitionEnrollmentAccess }>("/me/tuition-enrollment-access"),
  /**
   * Public: Get real class capacity, enrolledCount, remaining seats and open window.
   * GET /api/classes/:classId/availability
   */
  async getClassAvailability(classId: string): Promise<ClassAvailability> {
    const data = await apiClient<ClassAvailability>(`/classes/${classId}/availability`);
    return adaptClassAvailability(data);
  },

  /**
   * Student: Create enrollment in a class.
   * POST /api/classes/:classId/enrollments
   * - FREE class: returns CONFIRMED immediately.
   * - PAID class: returns PENDING_PAYMENT with the configured holdExpiresAt.
   */
  async createEnrollment(classId: string, scheduleVersion?: number): Promise<Enrollment> {
    const data = await apiClient<ApiEnrollment>(`/classes/${classId}/enrollments`, {
      method: "POST",
      ...(scheduleVersion !== undefined && { body: JSON.stringify({ scheduleVersion }) }),
    });
    return adaptEnrollment(data);
  },

  /**
   * Student: Get authenticated student's enrollments.
   * GET /api/me/enrollments?page=...&limit=...&include=class
   */
  async getMyEnrollments(
    page = 1,
    limit = 20,
    include = "class"
  ): Promise<PagedEnrollmentsResponse> {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (include) {
      query.set("include", include);
    }
    const data = await apiClient<{
      items: ApiEnrollment[];
      page: number;
      limit: number;
      total: number;
    }>(`/me/enrollments?${query.toString()}`);

    return {
      items: adaptEnrollments(data.items || []),
      page: data.page || page,
      limit: data.limit || limit,
      total: data.total || 0,
    };
  },

  /**
   * Student: Get single enrollment detail by ID.
   * GET /api/enrollments/:id
   */
  async getEnrollmentById(id: string): Promise<Enrollment> {
    const data = await apiClient<ApiEnrollment>(`/enrollments/${id}`);
    return adaptEnrollment(data);
  },

  /**
   * Student: Cancel a PENDING_PAYMENT enrollment to release reserved seat.
   * POST /api/enrollments/:id/cancel
   */
  async cancelEnrollment(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient<{ success: boolean; message: string }>(`/enrollments/${id}/cancel`, {
      method: "POST",
    });
  },

  async getTransferOptions(enrollmentId: string): Promise<TransferOptionsResponse> {
    return apiClient<TransferOptionsResponse>(`/student/enrollments/${encodeURIComponent(enrollmentId)}/transfer-options`);
  },

  async confirmTransfer(
    enrollmentId: string,
    payload: { targetClassId: string; idempotencyKey?: string }
  ): Promise<CancellationResolutionResult> {
    const key = payload.idempotencyKey || `xfer-${enrollmentId}-${payload.targetClassId}-${Date.now()}`;
    return apiClient<CancellationResolutionResult>(`/student/enrollments/${encodeURIComponent(enrollmentId)}/transfer`, {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: JSON.stringify({ targetClassId: payload.targetClassId, idempotencyKey: key }),
    });
  },

  async requestCancellationRefund(
    enrollmentId: string,
    payload: { reason?: string; idempotencyKey?: string } = {}
  ): Promise<CancellationResolutionResult> {
    const key = payload.idempotencyKey || `ref-${enrollmentId}-${Date.now()}`;
    return apiClient<CancellationResolutionResult>(`/student/enrollments/${encodeURIComponent(enrollmentId)}/cancellation-refund`, {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: JSON.stringify({ reason: payload.reason, idempotencyKey: key }),
    });
  },

  /**
   * Helper for student learning view: fetches all active enrollments with class details.
   */
  async getEnrollmentsByStudent(_studentId?: string): Promise<Enrollment[]> {
    const res = await this.getMyEnrollments(1, 100, "class");
    return res.items;
  },

  async createFreeEnrollment(payload: { classId: string; studentId?: string; scheduleVersion?: number }): Promise<Enrollment> {
    return this.createEnrollment(payload.classId, payload.scheduleVersion);
  },
};

