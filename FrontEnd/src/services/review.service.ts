import { apiClient } from "../api/apiClient";
import type {
  ApiReview,
  ReviewItem,
  ReviewListResponse,
  CreateReviewPayload,
  AdminReviewDetail,
  AdminReviewFilterQuery,
  AdminReviewListResponse,
} from "../types/communication";
import { adaptReview } from "../api/communicationAdapters";

export const reviewKeys = {
  all: ["reviews"] as const,
  byClass: (classId: string, params?: { page?: number; pageSize?: number }) =>
    ["reviews", "class", classId, params] as const,
  byTeacher: (teacherId: string, params?: { page?: number; pageSize?: number; classId?: string; rating?: number }) =>
    ["reviews", "teacher", teacherId, params] as const,
  mine: (userId: string) => ["reviews", "mine", userId] as const,
  adminList: (params?: AdminReviewFilterQuery) => ["adminReviews", params] as const,
  adminDetail: (id: string) => ["adminReviewDetail", id] as const,
};

interface BackendReviewPaged {
  items: ApiReview[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  ratingAverage?: number;
  ratingCount?: number;
  ratingDistribution?: Record<1 | 2 | 3 | 4 | 5, number>;
  reviewerCounts?: { STUDENT: number; PARENT: number };
  criterionAverages?: Record<"teachingQuality" | "teachingMethod" | "attitudeSupport" | "overallSatisfaction", number>;
}

export interface MyReview {
  id: string;
  classId: string;
  className?: string | null;
  studentId?: string;
  reviewerRole: "STUDENT" | "PARENT";
  rating: number;
  ratingDetails?: ApiReview["ratingDetails"];
  comment: string;
  createdAt: string;
}

export interface MyReviewsResponse {
  classReviews: MyReview[];
}

export const reviewService = {
  /**
   * POST /api/classes/:id/reviews
   * Student submits review for a class they attended.
   */
  async createReview(classId: string, payload: CreateReviewPayload): Promise<ReviewItem> {
    const data = await apiClient<ApiReview>(`/classes/${classId}/reviews`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return adaptReview(data);
  },

  /**
   * GET /api/classes/:id/reviews
   * Public: List reviews for a specific class with canonical ratingAverage and ratingCount.
   */
  async getClassReviews(
    classId: string,
    params?: { page?: number; pageSize?: number }
  ): Promise<ReviewListResponse> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.pageSize) query.set("pageSize", String(params.pageSize));

    const endpoint = `/classes/${classId}/reviews${query.toString() ? `?${query.toString()}` : ""}`;
    const data = await apiClient<BackendReviewPaged>(endpoint);

    return {
      items: (data.items || []).map(adaptReview),
      total: data.total || 0,
      page: data.page || 1,
      pageSize: data.pageSize || 10,
      totalPages: data.totalPages || 1,
      ratingAverage: typeof data.ratingAverage === "number" ? data.ratingAverage : 0,
      ratingCount: typeof data.ratingCount === "number" ? data.ratingCount : 0,
    };
  },

  /**
   * GET /api/teachers/:id/reviews
   * Public: List reviews for a specific teacher with canonical ratingAverage and ratingCount.
   */
  async getTeacherReviews(
    teacherId: string,
    params?: { page?: number; pageSize?: number; classId?: string; rating?: number }
  ): Promise<ReviewListResponse & Pick<BackendReviewPaged, "ratingDistribution" | "reviewerCounts" | "criterionAverages">> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.pageSize) query.set("pageSize", String(params.pageSize));
    if (params?.classId) query.set("classId", params.classId);
    if (params?.rating) query.set("rating", String(params.rating));

    const endpoint = `/teachers/${teacherId}/reviews${query.toString() ? `?${query.toString()}` : ""}`;
    const data = await apiClient<BackendReviewPaged>(endpoint);

    return {
      items: (data.items || []).map(adaptReview),
      total: data.total || 0,
      page: data.page || 1,
      pageSize: data.pageSize || 10,
      totalPages: data.totalPages || 1,
      ratingAverage: typeof data.ratingAverage === "number" ? data.ratingAverage : 0,
      ratingCount: typeof data.ratingCount === "number" ? data.ratingCount : 0,
      ratingDistribution: data.ratingDistribution,
      reviewerCounts: data.reviewerCounts,
      criterionAverages: data.criterionAverages,
    };
  },

  async getMyReviews(page = 1, pageSize = 100): Promise<MyReviewsResponse> {
    const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    return apiClient<MyReviewsResponse>(`/me/reviews?${query}`);
  },

  /**
   * GET /api/admin/reviews — List reviews for admin moderation
   */
  async adminListReviews(params: AdminReviewFilterQuery = {}): Promise<AdminReviewListResponse> {
    const query = new URLSearchParams();
    if (params.status && params.status !== "ALL") query.set("status", params.status);
    if (params.search) query.set("search", params.search);
    if (params.rating) query.set("rating", String(params.rating));
    if (params.classId) query.set("classId", params.classId);
    if (params.teacherId) query.set("teacherId", params.teacherId);
    if (params.studentId) query.set("studentId", params.studentId);
    if (params.page) query.set("page", String(params.page));
    if (params.pageSize) query.set("pageSize", String(params.pageSize));

    const qs = query.toString() ? `?${query.toString()}` : "";
    return apiClient<AdminReviewListResponse>(`/admin/reviews${qs}`);
  },

  /**
   * GET /api/admin/reviews/:id — Get detailed review info including reports and audit log
   */
  async adminGetReviewDetail(id: string): Promise<AdminReviewDetail> {
    return apiClient<AdminReviewDetail>(`/admin/reviews/${id}`);
  },

  /**
   * POST /api/admin/reviews/:id/hide — Hide a review from public listing
   */
  async hideReview(id: string, reason?: string): Promise<{ success: boolean; message: string }> {
    return apiClient<{ success: boolean; message: string }>(`/admin/reviews/${id}/hide`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  },

  /**
   * POST /api/admin/reviews/:id/unhide — Restore visibility of a hidden review
   */
  async unhideReview(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient<{ success: boolean; message: string }>(`/admin/reviews/${id}/unhide`, {
      method: "POST",
    });
  },

  /**
   * DELETE /api/admin/reviews/:id — Soft-delete review to trash
   */
  async deleteReview(id: string, reason?: string): Promise<{ success: boolean; message: string }> {
    return apiClient<{ success: boolean; message: string }>(`/admin/reviews/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ reason }),
    });
  },

  /**
   * POST /api/admin/reviews/:id/restore — Restore soft-deleted review
   */
  async restoreReview(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient<{ success: boolean; message: string }>(`/admin/reviews/${id}/restore`, {
      method: "POST",
    });
  },
};
