import { apiClient, uploadFormDataWithProgress } from "../api/apiClient";
import type {
  PublicTransparencyData,
  PublicResultsResponse,
  AdminTransparencyData,
  ActivityImageItem,
} from "../types/campaignTransparency";

export interface UploadedActivityImageResponse {
  url: string;
  path: string;
  mimeType: string;
  size: number;
}

export const campaignTransparencyKeys = {
  all: ["campaignTransparency"] as const,
  publicTransparency: (campaignId: string) => ["campaignTransparency", "public", campaignId] as const,
  publicResults: (campaignId: string, params?: Record<string, any>) =>
    ["campaignTransparency", "publicResults", campaignId, params] as const,
  adminTransparency: (campaignId: string) => ["campaignTransparency", "admin", campaignId] as const,
};

export const campaignTransparencyService = {
  async getPublicTransparency(campaignId: string): Promise<PublicTransparencyData> {
    return apiClient<PublicTransparencyData>(
      `/public/campaigns/${campaignId}/transparency`
    );
  },

  async getPublicResults(
    campaignId: string,
    params?: {
      page?: number;
      pageSize?: number;
      provinceCode?: string;
      schoolName?: string;
      schoolQuery?: string;
    }
  ): Promise<PublicResultsResponse> {
    const query = new URLSearchParams();
    if (params?.page) query.append("page", String(params.page));
    if (params?.pageSize) query.append("pageSize", String(params.pageSize));
    if (params?.provinceCode) query.append("provinceCode", params.provinceCode);
    if (params?.schoolName) query.append("schoolName", params.schoolName);
    if (params?.schoolQuery) query.append("schoolQuery", params.schoolQuery);

    const qs = query.toString();
    return apiClient<PublicResultsResponse>(
      `/public/campaigns/${campaignId}/results${qs ? `?${qs}` : ""}`
    );
  },

  async getAdminTransparency(campaignId: string): Promise<AdminTransparencyData> {
    return apiClient<AdminTransparencyData>(
      `/admin/campaigns/${campaignId}/transparency`
    );
  },

  async uploadActivityImage(
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<UploadedActivityImageResponse> {
    const formData = new FormData();
    formData.append("purpose", "CAMPAIGN_ACTIVITY");
    formData.append("file", file);
    return uploadFormDataWithProgress<UploadedActivityImageResponse>(
      "/uploads/public",
      formData,
      onProgress
    );
  },

  async saveAdminDraft(
    campaignId: string,
    payload: {
      title?: string;
      summaryContent?: string;
      communityMessage?: string;
      activityImages?: ActivityImageItem[];
    }
  ): Promise<any> {
    return apiClient(`/admin/campaigns/${campaignId}/transparency`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async publishReport(
    campaignId: string,
    payload?: {
      title?: string;
      summaryContent?: string;
      communityMessage?: string;
      activityImages?: ActivityImageItem[];
      allowPartialPublish?: boolean;
      notes?: string;
    }
  ): Promise<any> {
    return apiClient(`/admin/campaigns/${campaignId}/transparency/publish`, {
      method: "POST",
      body: JSON.stringify(payload || {}),
    });
  },

  async unpublishReport(
    campaignId: string,
    payload: { reason: string }
  ): Promise<any> {
    return apiClient(`/admin/campaigns/${campaignId}/transparency/unpublish`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
