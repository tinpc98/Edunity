export interface ActivityImageItem {
  _id?: string;
  url: string;
  caption: string;
  uploadedAt: string;
  isPublic: boolean;
}

export interface FinancialOverview {
  targetBudget: number;
  fundedAmount: number;
  refundedAmount: number;
  netFundAmount: number;
  allocatedAmount: number;
  totalScholarshipValueGranted: number;
  usedAmount: number;
  unusedScholarshipValue: number;
  remainingAvailableFund: number;
  contributionCount: number;
  awardAmountPerStudent: number;
  officialSlotCount: number;
  expectedSlots: number;
  snapshotDate: string;
}

export interface ProgressTimelineStage {
  stage: string;
  label: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
  description: string;
}

export interface ParticipatingOrganizationItem {
  id: string;
  name: string;
  type: string;
  provinceName?: string | null;
}

export interface ProgressOverview {
  currentStage: string;
  totalApplications: number;
  verifiedApplications: number;
  eligibleApplications: number;
  selectedStudents: number;
  disbursedStudents: number;
  participatingOrganizationsCount: number;
  participatingOrganizations?: ParticipatingOrganizationItem[];
  schoolNominationProgress?: Array<{
    organizationId: string;
    schoolName: string;
    quota: number;
    nominatedCount: number;
    acceptedCount: number;
    awardedCount: number;
    returnedSlots: number;
    status: string;
    submittedAt?: string | null;
  }>;
  participatingProvincesCount: number;
  timeline: ProgressTimelineStage[];
  snapshotDate: string;
}

export interface PublicTransparencyData {
  campaign: {
    id: string;
    title: string;
    description?: string;
    eligibilityCriteria?: string;
    status: string;
    awardStatus: string;
    fundingStart?: string;
    fundingEnd?: string;
    applicationStart?: string;
    applicationEnd?: string;
  };
  isReportPublished: boolean;
  reportStatus: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED' | 'NOT_PUBLISHED';
  publishedAt: string | null;
  title: string;
  summaryContent: string;
  communityMessage: string;
  activityImages: ActivityImageItem[];
  financial: FinancialOverview;
  progress: ProgressOverview;
}

export interface SchoolScholarshipSummaryItem {
  schoolName: string;
  studentCount: number;
  totalAwardAmount: number;
  disclosedInListCount: number;
  summaryOnlyCount: number;
}

export interface PublicBeneficiaryItem {
  id: string;
  publicBeneficiaryCode: string;
  displayName: string;
  hasPublicConsent?: boolean;
  isSchoolDisclosedInList?: boolean;
  onlyInSummaryTable?: boolean;
  photoUrl: string | null;
  provinceName: string;
  wardName?: string | null;
  schoolName: string | null;
  gradeLevel: string;
  awardAmount: number;
  remainingAmount: number;
  disbursedAt: string;
  expiresAt: string | null;
  status: string;
}

export interface AdminRecipientPreviewItem extends PublicBeneficiaryItem {
  realFullName: string;
  actualSchoolName: string;
}

export interface PublicResultsResponse {
  isPublished: boolean;
  publishedAt?: string;
  message?: string;
  schoolSummary?: SchoolScholarshipSummaryItem[];
  summaryTotals?: {
    totalSchools: number;
    totalStudents: number;
    totalAwardAmount: number;
    disclosedInListCount: number;
    summaryOnlyCount: number;
  };
  items: PublicBeneficiaryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminTransparencyData {
  campaign: {
    id: string;
    title: string;
    status: string;
    awardStatus: string;
  };
  report: {
    _id?: string;
    campaignId: string;
    version: number;
    status: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED';
    title: string;
    summaryContent: string;
    communityMessage: string;
    activityImages: ActivityImageItem[];
    financialSnapshot: FinancialOverview | null;
    progressSnapshot: ProgressOverview | null;
    publishedAt: string | null;
    unpublishedAt?: string | null;
    unpublishReason?: string | null;
    revisions: Array<{
      version: number;
      action: string;
      changedAt: string;
      notes: string;
      previousStatus?: string;
      newStatus?: string;
    }>;
  };
  liveFinancial: FinancialOverview;
  liveProgress: ProgressOverview;
  recipientPreview?: AdminRecipientPreviewItem[];
  schoolSummary?: SchoolScholarshipSummaryItem[];
  canPublish: boolean;
  publishBlockReason: string | null;
}
