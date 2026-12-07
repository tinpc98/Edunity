export interface Province {
  code: string;
  name: string;
  fullName: string;
  status: "ACTIVE" | "INACTIVE";
  datasetVersion?: string;
  effectiveFrom?: string;
}

export interface Ward {
  code: string;
  name: string;
  fullName: string;
  provinceCode: string;
  administrativeType?: "PHUONG" | "XA" | "THI_TRAN";
  status: "ACTIVE" | "INACTIVE";
  datasetVersion?: string;
  effectiveFrom?: string;
}

export interface LocationMetadata {
  source?: string;
  documentNumber?: string;
  version: string;
  effectiveDate: string;
  updatedAt?: string;
  totalProvinces: number;
  totalWards: number;
  wardCountByProvince?: Record<string, number>;
  provinceCount?: number;
  wardCount?: number;
}

export interface LocationValue {
  provinceCode?: string;
  provinceName?: string;
  wardCode?: string;
  wardName?: string;
}
