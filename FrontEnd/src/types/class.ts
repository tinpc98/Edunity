import type { PricingPolicySnapshot } from "./courseGovernance";

export type ClassStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "OPEN"
  | "NEED_CHANGES"
  | "REJECTED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export type ClassType = "FREE" | "PAID";
export type EnrollmentPolicyVersion = "V3" | "V4";
export type EnrollmentState =
  | "OPEN_ENROLLING"
  | "UNDERFILLED"
  | "READY_TO_START"
  | "FULL"
  | "CLOSED"
  | "CANCELLED"
  | "NOT_OPEN_YET"
  | "IN_PROGRESS"
  | "COMPLETED";

export interface ScheduleEntry {
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  startTime: string; // "HH:mm"
  endTime: string;   // "HH:mm"
}

export type EnrollmentPlanAction = "CONTINUE" | "CANCEL" | "RESCHEDULE";

export interface ClassEnrollmentPlan {
  _id: string;
  action: EnrollmentPlanAction;
  status: "CHOSEN" | "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
  reason?: string;
  delayDays?: number;
  proposedFirstSessionAt?: string;
  proposedEnrollmentEnd?: string;
  confirmedCount: number;
  minimumEnrollment: number;
  firstSessionAt?: string;
  requestedAt?: string;
  reviewNote?: string;
}

export interface ClassEnrollmentPolicy {
  minimumEnrollment: number;
  enrollmentPolicyVersion?: EnrollmentPolicyVersion;
  isV4Policy?: boolean;
  fixedMinimumPolicy?: boolean;
  autoCancelEnabled?: boolean;
  confirmedCount: number;
  reservedCount?: number;
  occupiedCount?: number;
  availableCount?: number;
  isReadyToStart?: boolean;
  underfilledAtCutoff?: boolean;
  cutoff?: string | null;
  firstSessionAt?: string | null;
  lastSessionAt?: string | null;
  canChoosePlan: boolean;
  canReschedule?: boolean;
  canReviewPlan?: boolean;
  canContinue?: boolean;
  canCancelUnderfilled?: boolean;
  missingCount?: number;
  pendingConfirmations?: number;
  enrollmentCancellation?: {
    reason?: string | null;
    cancelledAt?: string | null;
    confirmedCount?: number | null;
    choiceWindowHours?: number | null;
    choiceDeadlineAt?: string | null;
    mode?: string | null;
  } | null;
  choiceSummary?: {
    pendingChoiceCount: number;
    transferredCount: number;
    refundSelectedCount: number;
    expiredAutoRefundCount: number;
  } | null;
  policy?: { cutoffHours: number; responseHours: number; maxReschedules: number };
}

export interface PolicyTypeLimits {
  minimumEnrollment: number;
  minimumFixed: boolean;
  minCapacity: number;
  maxCapacity: number | null;
}

export interface TeacherEnrollmentPolicyConfig {
  policyVersion: EnrollmentPolicyVersion;
  v4PolicyEnabled: boolean;
  v4AutoCancelEnabled: boolean;
  cutoffHours: number;
  holdMinutes: number;
  limits: {
    PAID: PolicyTypeLimits;
    FREE: PolicyTypeLimits;
  };
}

export interface TeacherSummary {
  id: string;
  fullName: string;
  avatarUrl?: string | null;
  biography?: string | null;
  qualificationSummary?: string | null;
  ratingAverage?: number;
  ratingCount?: number;
  email?: string;
  status?: string;
  verificationStatus?: string;
}

export interface ApiClass {
  _id: string;
  courseId: string;
  courseTitle: string;
  teacherId: string;
  teacherName: string;
  categoryId: string;
  subjectId: string;
  gradeLevel?: string | null;
  className: string;
  description?: string;
  coverImage?: string;
  classType: ClassType;
  price: number | string;
  capacity: number;
  minimumEnrollment?: number | null;
  enrollmentPolicyVersion?: EnrollmentPolicyVersion;
  enrollmentPolicy?: ClassEnrollmentPolicy | null;
  enrollmentPlan?: ClassEnrollmentPlan | null;
  enrollmentCancellation?: { reason: string; confirmedCount: number; cancelledAt: string } | null;
  enrolledCount: number;
  confirmedCount?: number;
  reservedCount?: number;
  occupiedCount?: number;
  availableCount?: number;
  missingToMinimum?: number;
  isReadyToStart?: boolean;
  isFull?: boolean;
  enrollmentOpen?: boolean;
  v4EnrollmentBlocked?: boolean;
  enrollmentState?: EnrollmentState;
  isClosingSoon?: boolean;
  isAtRisk?: boolean;
  cutoffPassed?: boolean;
  underfilledAtCutoff?: boolean;
  scheduleVersion?: number;
  enrollmentStart?: string | null;
  enrollmentEnd?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  status: ClassStatus;
  syllabusVersionNumber?: number | null;
  pricingPolicySnapshot?: PricingPolicySnapshot | null;
  updatedBy?: string | null;
  schedule?: ScheduleEntry[];
  ratingAverage?: number;
  ratingCount?: number;
  /** Only on Home ranking responses (sort=recommended, /classes/recommended): the teacher's valid-review stats */
  teacherRatingAverage?: number | null;
  teacherRatingCount?: number | null;
  teacherRatingAvailable?: boolean;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
  createdAt?: string;
  updatedAt?: string;
  teacher?: TeacherSummary | null;
  course?: {
    id?: string;
    _id?: string;
    title: string;
    slug?: string;
    description?: string;
    level?: string;
    gradeLevel?: string;
    subjectName?: string;
    categoryName?: string;
    status?: string;
  } | null;
  sessions?: any[];
  standardSessionCount?: number | null;
  sessionCount?: number;
}

export interface ClassModel {
  id: string;
  courseId: string;
  courseTitle: string;
  teacherId: string;
  teacherName: string;
  categoryId: string;
  subjectId: string;
  gradeLevel?: string | null;
  className: string;
  description?: string;
  coverImage?: string;
  classType: ClassType;
  price: number;
  formattedPrice: string;
  capacity: number;
  minimumEnrollment?: number | null;
  enrollmentPolicyVersion?: EnrollmentPolicyVersion;
  enrollmentPolicy?: ClassEnrollmentPolicy | null;
  enrollmentPlan?: ClassEnrollmentPlan | null;
  enrollmentCancellation?: ApiClass["enrollmentCancellation"];
  enrolledCount: number;
  confirmedCount?: number;
  reservedCount?: number;
  occupiedCount?: number;
  availableCount?: number;
  missingToMinimum?: number;
  isReadyToStart?: boolean;
  enrollmentOpen?: boolean;
  v4EnrollmentBlocked?: boolean;
  enrollmentState?: EnrollmentState;
  isClosingSoon?: boolean;
  isAtRisk?: boolean;
  cutoffPassed?: boolean;
  underfilledAtCutoff?: boolean;
  scheduleVersion?: number;
  seatsLeft: number;
  isFull: boolean;
  enrollmentStart?: string | null;
  enrollmentEnd?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  status: ClassStatus;
  syllabusVersionNumber?: number | null;
  pricingPolicySnapshot?: PricingPolicySnapshot | null;
  statusLabel: string;
  schedule: ScheduleEntry[];
  ratingAverage: number;
  ratingCount: number;
  teacherRatingAverage?: number | null;
  teacherRatingCount?: number | null;
  teacherRatingAvailable?: boolean;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
  createdAt?: string;
  updatedAt?: string;
  teacher?: TeacherSummary | null;
  course?: ApiClass["course"];
  sessions?: any[];
  standardSessionCount?: number | null;
  sessionCount?: number;
}

export interface ClassAvailability {
  capacity: number;
  enrolledCount: number;
  confirmedCount?: number;
  reservedCount?: number;
  occupiedCount?: number;
  availableCount?: number;
  remaining: number;
  minimumEnrollment?: number | null;
  missingToMinimum?: number;
  isReadyToStart?: boolean;
  isFull?: boolean;
  enrollmentOpen: boolean;
  v4EnrollmentBlocked?: boolean;
  enrollmentState?: EnrollmentState;
  enrollmentPolicyVersion?: EnrollmentPolicyVersion;
  enrollmentStart?: string | null;
  enrollmentEnd?: string | null;
  classType: ClassType;
  price: number;
}

export interface CreateClassPayload {
  courseId: string;
  className: string;
  description?: string;
  coverImage?: string;
  classType: ClassType;
  price?: number;
  capacity: number;
  minimumEnrollment?: number;
  enrollmentStart?: string | null;
  enrollmentEnd?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  schedule?: ScheduleEntry[];
}

export interface UpdateClassPayload {
  courseId?: string;
  className?: string;
  description?: string;
  coverImage?: string;
  classType?: ClassType;
  price?: number;
  capacity?: number;
  minimumEnrollment?: number;
  enrollmentStart?: string | null;
  enrollmentEnd?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  schedule?: ScheduleEntry[];
}

export type ReadinessCheckKey =
  | "TEACHER_VERIFICATION"
  | "COURSE"
  | "CLASS_INFORMATION"
  | "SCHEDULE_SESSIONS"
  | "TEACHING_AUTHORIZATION"
  | "CLASS_PRICE_RANGE"
  | "TEACHER_CONTRACT";

export interface ReadinessCheck {
  key: ReadinessCheckKey;
  label: string;
  code: string | null;
  status: "PASSED" | "PENDING";
  blocksSubmit: boolean;
  message: string;
}

export interface ClassReadiness {
  classId: string;
  status: ClassStatus;
  canSaveDraft: boolean;
  canSubmit: boolean;
  canApprove: boolean;
  /** current is null when the stored price is not a number */
  tuition: { current: number | null; minPrice: number; maxPrice: number };
  checks: ReadinessCheck[];
}

/** GET /teacher/classes/:id/recommendation-status (EDU-CORE-P2-01F) */
export interface RecommendationScorePart {
  score: number;
  points: number;
  maxPoints: number;
}

export interface ClassRecommendationStatus {
  classId: string;
  state: "RECOMMENDED" | "ELIGIBLE_NOT_SELECTED" | "INELIGIBLE";
  eligible: boolean;
  reasons: Array<{ code: string; message: string }>;
  notSelectedReason: "TEACHER_LIMIT" | "LOW_SCORE" | null;
  teacherRating: { ratingAverage: number; ratingCount: number; hasRatings: boolean };
  reputationScore: number;
  breakdown: Record<"reputation" | "urgency" | "need" | "freshness", RecommendationScorePart>;
  recommendationScore: number;
  minimumEnrollment: number | null;
  confirmedCount: number | null;
  limits: { homeLimit: number; perTeacherLimit: number };
  evaluatedAt: string;
}

export interface ReviewClassPayload {
  reviewNote?: string;
}

export interface ClassListFilters {
  search?: string;
  subjectId?: string;
  courseId?: string;
  teacherId?: string;
  statuses?: string;
  classTypes?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: "price_asc" | "price_desc" | "upcoming" | "createdAt" | "recommended";
  page?: number;
  pageSize?: number;
}

export interface PaginatedClasses<T = ClassModel> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface EnrollmentMonitoringSummary {
  totalOpen: number;
  readyToStartCount: number;
  underfilledCount: number;
  closingSoonCount: number;
  fullCount: number;
  atRiskCount: number;
  cancelledLowEnrollmentCount: number;
  v4OpenCount: number;
  v4UnderfilledPastCutoffCount: number;
}

export interface AdminEnrollmentMonitoringParams {
  page?: number;
  pageSize?: number;
  search?: string;
  classType?: ClassType;
  status?: ClassStatus | "ALL";
  seatStatus?: "READY" | "UNDERFILLED" | "FULL" | "CLOSING_SOON" | "AT_RISK" | "PAST_CUTOFF";
  teacherId?: string;
  deadlineWindow?: "NEXT_24H" | "NEXT_48H" | "NEXT_7D" | "PAST";
  enrollmentEndFrom?: string;
  enrollmentEndTo?: string;
}

export interface AdminEnrollmentMonitoringResponse extends PaginatedClasses<ClassModel> {
  summary: EnrollmentMonitoringSummary;
  teachers: Array<{ id: string; fullName: string }>;
}

export const CLASS_STATUS_LABELS: Record<ClassStatus, string> = {
  DRAFT: "Bản nháp",
  PENDING_APPROVAL: "Chờ duyệt",
  OPEN: "Đang mở đăng ký",
  NEED_CHANGES: "Cần chỉnh sửa",
  REJECTED: "Bị từ chối",
  IN_PROGRESS: "Đang diễn ra",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
};

export const CLASS_STATUS_COLORS: Record<ClassStatus, string> = {
  DRAFT: "default",
  PENDING_APPROVAL: "warning",
  OPEN: "processing",
  NEED_CHANGES: "gold",
  REJECTED: "error",
  IN_PROGRESS: "success",
  COMPLETED: "purple",
  CANCELLED: "default",
};

export function formatClassPrice(price: number, classType: ClassType): string {
  if (classType === "FREE" || price === 0) {
    return "Miễn phí";
  }
  return `${price.toLocaleString("vi-VN")}đ`;
}

export function formatDayOfWeek(dayOfWeek: number): string {
  switch (dayOfWeek) {
    case 0: return "Chủ nhật";
    case 1: return "Thứ 2";
    case 2: return "Thứ 3";
    case 3: return "Thứ 4";
    case 4: return "Thứ 5";
    case 5: return "Thứ 6";
    case 6: return "Thứ 7";
    default: return `Thứ ${dayOfWeek + 1}`;
  }
}

export type PaymentSourceType = "FREE" | "DIRECT_PAYMENT" | "SCHOLARSHIP" | "MIXED";

export interface ClassStudentRosterItem {
  enrollmentId: string;
  studentId: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  email: string | null;
  enrollmentStatus: string;
  paymentSource: PaymentSourceType;
  enrolledAt: string;
}
