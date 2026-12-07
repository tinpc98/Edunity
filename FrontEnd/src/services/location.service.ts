import { apiClient } from "../api/apiClient";
import type { Province, Ward, LocationMetadata } from "../types/location";

export const locationKeys = {
  all: ["locations"] as const,
  provinces: () => ["locations", "provinces"] as const,
  wards: (provinceCode?: string) => ["locations", "wards", provinceCode] as const,
  metadata: () => ["locations", "metadata"] as const,
};

export const locationService = {
  async getProvinces(): Promise<Province[]> {
    const res = await apiClient<Province[]>("/locations/provinces");
    return Array.isArray(res) ? res : ((res as any)?.data || []);
  },

  async getWards(provinceCode: string): Promise<Ward[]> {
    if (!provinceCode) return [];
    const res = await apiClient<Ward[]>(`/locations/provinces/${provinceCode}/wards`);
    return Array.isArray(res) ? res : ((res as any)?.data || []);
  },

  async getMetadata(): Promise<LocationMetadata> {
    const res = await apiClient<LocationMetadata>("/locations/metadata");
    return (res as any)?.data || res;
  },
};
