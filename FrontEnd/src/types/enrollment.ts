/**
 * Backend-aligned Enrollment Types matching BackEnd/src/models/Enrollment.js
 * and BackEnd/src/controllers/enrollmentController.js
 */

import type { ScheduleEntry } from "./classDiscovery";
export type { ClassAvailability } from "./class";

export type EnrollmentStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED";

export type PaymentSource = "FREE" | "DIRECT_PAYMENT" | "SCHOLARSHIP" | "MIXED";

export type CancellationChoiceStatus =
  | "NONE"
  | "PENDING_CHOICE"
  | "TRANSFERRED"
  | "REFUND_SELECTED"
  | "EXPIRED_AUTO_REFUND";

export interface PopulatedClassSummary {
  id: string;
  className: string;
  courseId?: string;
  courseTitle: string;
  teacherName: string;
  subjectName?: string;
  coverImage?: string;
  startDate?: string;
  endDate?: string;
  schedule?: ScheduleEntry[];
  status?: string;
  classType?: "FREE" | "PAID";
  price?: number;
  capacity?: number;
  enrolledCount?: number;
  enrollmentPolicyVersion?: "V3" | "V4";
  enrollmentCancellation?: {
    reason?: string;
    cancelledAt?: string;
    choiceDeadlineAt?: string;
    mode?: string;
  } | null;
}

export type TuitionEnrollmentAccess = "SELF" | "PARENT" | "DOB_REQUIRED" | "LINK_REQUIRED";

export interface ApiEnrollment {
  _id: string;
  classId: string | any;
  courseId: string | any;
  teacherId: string | any;
  studentId: string | any;
  enrollmentStatus: EnrollmentStatus;
  cancellationReason?: string | null;
  cancellationChoiceStatus?: CancellationChoiceStatus;
  cancellationChoiceOpenedAt?: string | null;
  cancellationChoiceDeadlineAt?: string | null;
  cancellationChosenAt?: string | null;
  transferRootEnrollmentId?: string | null;
  transferInFromEnrollmentId?: string | null;
  transferOutToEnrollmentId?: string | any;
  sourcePaymentId?: string | null;
  cancellationRefundCaseId?: string | null;
  cancellationRefundSummary?: {
    id: string | null;
    caseNumber: string | null;
    status: string | null;
    eligibleAmount: number | { $numberDecimal?: string } | string | null;
    recipientIsParent?: boolean;
  } | null;
  transferredToClass?: {
    enrollmentId: string;
    classId: string;
    className: string;
    teacherName: string;
    startDate?: string;
  } | null;
  serverNow?: string | null;
  scheduleVersion?: number;
  tuitionPayerParentId?: string;
  tuitionCheckoutMode?: TuitionEnrollmentAccess;
  pendingScholarshipAmount?: number;
  paymentSource: PaymentSource;
  tuitionAmount: number | { $numberDecimal?: string } | string;
  amountPaidViaPayment: number | { $numberDecimal?: string } | string;
  amountPaidViaScholarship: number | { $numberDecimal?: string } | string;
  enrolledAt: string;
  holdExpiresAt: string | null;
  createdAt: string;
  updatedAt?: string;
  class?: PopulatedClassSummary;
  nextSession?: any;
}

export interface Enrollment {
  id: string;
  classId: string;
  courseId: string;
  teacherId: string;
  studentId: string;
  enrollmentStatus: EnrollmentStatus;
  tuitionCheckoutMode?: TuitionEnrollmentAccess;
  cancellationReason?: string | null;
  cancellationChoiceStatus?: CancellationChoiceStatus;
  cancellationChoiceOpenedAt?: string | null;
  cancellationChoiceDeadlineAt?: string | null;
  cancellationChosenAt?: string | null;
  transferRootEnrollmentId?: string | null;
  transferInFromEnrollmentId?: string | null;
  transferOutToEnrollmentId?: string | null;
  sourcePaymentId?: string | null;
  cancellationRefundCaseId?: string | null;
  cancellationRefundSummary?: {
    id: string | null;
    caseNumber: string | null;
    status: string | null;
    eligibleAmount: number;
    recipientIsParent?: boolean;
  } | null;
  transferredToClass?: {
    enrollmentId: string;
    classId: string;
    className: string;
    teacherName: string;
    startDate?: string;
  } | null;
  serverNow?: string | null;
  scheduleVersion?: number;
  tuitionPayerParentId?: string;
  pendingScholarshipAmount?: number;
  paymentSource: PaymentSource;
  tuitionAmount: number;
  amountPaidViaPayment: number;
  amountPaidViaScholarship: number;
  enrolledAt: string;
  holdExpiresAt: string | null;
  createdAt: string;
  updatedAt?: string;
  class?: PopulatedClassSummary;
  nextSession?: any;
}

export interface TransferOptionClassItem {
  classId: string;
  className: string;
  courseTitle: string;
  teacherId: string;
  teacherName: string;
  isSameTeacher: boolean;
  classType: "FREE" | "PAID";
  price: number;
  schedule: ScheduleEntry[];
  startDate?: string;
  endDate?: string;
  enrollmentEnd?: string;
  capacity: number;
  confirmedCount: number;
  reservedCount: number;
  availableCount: number;
  minimumEnrollment?: number | null;
  isReadyToStart: boolean;
  enrollmentState: string;
  scheduleVersion: number;
}

export interface TransferOptionsResponse {
  sourceEnrollmentId: string;
  transferRootEnrollmentId: string;
  sourceClass: {
    id: string;
    className: string;
    courseId: string;
    courseTitle: string;
    teacherName: string;
    price: number;
    classType: "FREE" | "PAID";
    cancelledAt?: string | null;
    cancellationReason: string;
  };
  choiceStatus: CancellationChoiceStatus;
  choiceStatusLabel: string;
  refundStatusLabel?: string | null;
  deadlineAt: string | null;
  chosenAt?: string | null;
  serverNow: string;
  remainingSeconds: number;
  expired: boolean;
  canChoose: boolean;
  canTransfer: boolean;
  canRequestRefund: boolean;
  scholarshipRevoked?: boolean;
  financialSummary: {
    paymentSource: PaymentSource;
    tuitionAmount: number;
    paidViaPayment: number;
    paidViaScholarship: number;
    isFree: boolean;
    refundRecipientRole: "PARENT" | "STUDENT";
  };
  refundCase?: {
    id: string;
    caseNumber: string;
    status: string;
    eligibleAmount: number;
  } | null;
  transferredToClass?: {
    enrollmentId: string;
    classId: string;
    className: string;
    teacherName: string;
    startDate?: string;
  } | null;
  items: TransferOptionClassItem[];
}

export interface CancellationResolutionResult {
  requestId: string;
  transferCode: string;
  choiceMode: "TRANSFER" | "REFUND" | "EXPIRED_AUTO_REFUND";
  status: string;
  sourceEnrollmentId: string;
  targetEnrollmentId?: string | null;
  transferRootEnrollmentId: string;
  sourceClassId: string;
  targetClassId?: string | null;
  cancellationChoiceStatus?: CancellationChoiceStatus | null;
  cancellationChosenAt?: string | null;
  resolvedAt?: string | null;
  targetClass?: {
    id: string;
    className: string;
    courseTitle: string;
    teacherName: string;
    startDate?: string;
    endDate?: string;
    price: number;
    classType: "FREE" | "PAID";
  } | null;
  refundCase?: {
    id: string;
    caseNumber: string;
    status: string;
    eligibleAmount: number;
    recipientUserId: string;
  } | null;
  idempotent?: boolean;
}

// ClassAvailability re-exported from ./class above to stay single-sourced.

export interface PagedEnrollmentsResponse {
  items: Enrollment[];
  page: number;
  limit: number;
  total: number;
}

export const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatus, string> = {
  PENDING_PAYMENT: "Chờ thanh toán",
  CONFIRMED: "Đã xác nhận",
  COMPLETED: "Hoàn thành",
  FAILED: "Thất bại",
  CANCELLED: "Đã hủy",
  EXPIRED: "Hết hạn",
};

export const ENROLLMENT_STATUS_COLORS: Record<EnrollmentStatus, string> = {
  PENDING_PAYMENT: "gold",
  CONFIRMED: "green",
  COMPLETED: "blue",
  FAILED: "red",
  CANCELLED: "default",
  EXPIRED: "volcano",
};

export type EnrollmentEntity = Enrollment;

export interface CreateEnrollmentPayload {
  classId: string;
  studentId?: string;
}

