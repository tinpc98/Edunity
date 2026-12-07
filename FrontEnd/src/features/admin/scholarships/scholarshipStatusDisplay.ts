import type { QueryClient } from "@tanstack/react-query";
import type { ScholarshipApplication } from "../../../types/scholarship";
import { SCHOLARSHIP_APP_STATUS_COLORS } from "../../../types/scholarship";
import { scholarshipApplicationKeys } from "../../../services/scholarshipApplication.service";
import { verificationReviewKeys } from "../../../services/verificationReview.service";
import { scholarshipAwardKeys } from "../../../services/scholarshipAward.service";
import { assignmentKeys } from "../../../services/verificationAssignment.service";
import { campaignKeys } from "../../../services/campaign.service";
import { campaignTransparencyKeys } from "../../../services/campaignTransparency.service";
import { notificationKeys } from "../../../services/notification.service";
import { adminDashboardKeys } from "../../../services/adminDashboard.service";

export interface AdminApplicationStatusDisplay {
  label: string;
  color: string;
  isPendingAdminReview: boolean;
  isVerifiedEligible: boolean;
  isSelectedForAward: boolean;
  isAwarded: boolean;
}

const LEGACY_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Bản nháp",
  SUBMITTED: "Chờ xét duyệt",
  NEED_MORE_INFORMATION: "Cần bổ sung",
  DOSSIER_VERIFIED: "Đủ điều kiện xét chọn",
  APPROVED: "Đã cấp học bổng",
  REJECTED: "Đã từ chối",
  WITHDRAWN: "Đã rút hồ sơ",
};

/**
 * Resolves consistent Admin display status across list, campaign tabs, and dossier detail.
 * Clearly distinguishes: waiting review, eligible for selection, selected for award, and awarded.
 */
export function resolveAdminApplicationStatusDisplay(
  app: ScholarshipApplication,
): AdminApplicationStatusDisplay {
  const isOrgBased = app.verificationWorkflow !== "LEGACY_DIRECT";
  const report = app.verificationReport;
  const assign = app.currentAssignment;
  const vStatus = app.verificationStatus || report?.verificationStatus || null;
  const hStatus = app.handoverStatus || report?.handoverStatus || null;
  const conclusion =
    report?.adminAcceptedConclusion ||
    report?.approvedConclusion ||
    app.approvedConclusion ||
    null;

  const isAwarded =
    app.status === "APPROVED" ||
    app.disbursementStatus === "SUCCESS" ||
    Boolean(app.scholarship);

  if (isAwarded) {
    return {
      label: "Đã cấp học bổng",
      color: "green",
      isPendingAdminReview: false,
      isVerifiedEligible: true,
      isSelectedForAward: true,
      isAwarded: true,
    };
  }

  if (app.status === "REJECTED") {
    return {
      label: "Không được duyệt",
      color: "red",
      isPendingAdminReview: false,
      isVerifiedEligible: false,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (app.status === "WITHDRAWN") {
    return {
      label: "Đã rút hồ sơ",
      color: "default",
      isPendingAdminReview: false,
      isVerifiedEligible: false,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (!isOrgBased) {
    return {
      label: LEGACY_STATUS_LABELS[app.status] || app.status,
      color: SCHOLARSHIP_APP_STATUS_COLORS[app.status] || "default",
      isPendingAdminReview: false,
      isVerifiedEligible: app.status === "DOSSIER_VERIFIED",
      isSelectedForAward: app.selectionStatus === "SELECTED",
      isAwarded: false,
    };
  }

  if (app.selectionStatus === "SELECTED") {
    return {
      label: "Được chọn nhận học bổng",
      color: "blue",
      isPendingAdminReview: false,
      isVerifiedEligible: true,
      isSelectedForAward: true,
      isAwarded: false,
    };
  }

  if (app.selectionStatus === "WAITLISTED") {
    return {
      label: "Danh sách dự phòng",
      color: "gold",
      isPendingAdminReview: false,
      isVerifiedEligible: true,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (hStatus === "ADMIN_ACCEPTED" || app.status === "DOSSIER_VERIFIED") {
    if (conclusion === "INELIGIBLE") {
      return {
        label: "Không đủ điều kiện",
        color: "red",
        isPendingAdminReview: false,
        isVerifiedEligible: false,
        isSelectedForAward: false,
        isAwarded: false,
      };
    }
    if (conclusion === "UNABLE_TO_VERIFY") {
      return {
        label: "Chưa đủ căn cứ",
        color: "orange",
        isPendingAdminReview: false,
        isVerifiedEligible: false,
        isSelectedForAward: false,
        isAwarded: false,
      };
    }
    return {
      label: "Đủ điều kiện xét chọn",
      color: "green",
      isPendingAdminReview: false,
      isVerifiedEligible: true,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (hStatus === "SUBMITTED_TO_ADMIN" || hStatus === "ADMIN_REVIEWING") {
    return {
      label: "Chờ Admin duyệt",
      color: "blue",
      isPendingAdminReview: true,
      isVerifiedEligible: false,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (hStatus === "ADMIN_REVISION_REQUIRED") {
    return {
      label: "Yêu cầu đơn vị chỉnh sửa",
      color: "orange",
      isPendingAdminReview: false,
      isVerifiedEligible: false,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (vStatus === "MANAGER_APPROVED" || hStatus === "LOCKED_IN_BATCH") {
    return {
      label: "Đơn vị đã duyệt",
      color: "cyan",
      isPendingAdminReview: false,
      isVerifiedEligible: false,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (app.status === "NEED_MORE_INFORMATION") {
    return {
      label: "Cần bổ sung",
      color: "warning",
      isPendingAdminReview: false,
      isVerifiedEligible: false,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  if (assign) {
    if (
      assign.staffName ||
      assign.staff?.fullName ||
      vStatus === "IN_PROGRESS" ||
      vStatus === "READY_FOR_REVIEW" ||
      vStatus === "MANAGER_REVIEWING" ||
      vStatus === "REVISION_REQUIRED"
    ) {
      return {
        label: "Đơn vị đang xác minh",
        color: "processing",
        isPendingAdminReview: false,
        isVerifiedEligible: false,
        isSelectedForAward: false,
        isAwarded: false,
      };
    }
    if (assign.status === "RECEIVED_BY_ORGANIZATION") {
      return {
        label: "Đơn vị đã tiếp nhận",
        color: "cyan",
        isPendingAdminReview: false,
        isVerifiedEligible: false,
        isSelectedForAward: false,
        isAwarded: false,
      };
    }
    return {
      label: "Đã phân công đơn vị",
      color: "blue",
      isPendingAdminReview: false,
      isVerifiedEligible: false,
      isSelectedForAward: false,
      isAwarded: false,
    };
  }

  return {
    label: "Chờ phân công đơn vị",
    color: "gold",
    isPendingAdminReview: false,
    isVerifiedEligible: false,
    isSelectedForAward: false,
    isAwarded: false,
  };
}

/** Invalidates all related caches so dossier details, lists, ranking, and KPIs stay synchronized. */
export function invalidateAllScholarshipWorkflowCaches(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: scholarshipApplicationKeys.all });
  void queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
  void queryClient.invalidateQueries({ queryKey: scholarshipAwardKeys.all });
  void queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
  void queryClient.invalidateQueries({ queryKey: campaignKeys.all });
  void queryClient.invalidateQueries({ queryKey: campaignTransparencyKeys.all });
  void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  void queryClient.invalidateQueries({ queryKey: adminDashboardKeys.all });
}
