interface RegistrationWindow {
  status: string;
  isFull: boolean;
  enrollmentStart?: string | null;
  enrollmentEnd?: string | null;
  enrollmentPolicyVersion?: "V3" | "V4" | null;
  confirmedCount?: number | null;
  minimumEnrollment?: number | null;
  availableCount?: number;
  seatsLeft?: number;
  capacity?: number;
  v4EnrollmentBlocked?: boolean;
}

export interface StudentEnrollmentStatusDisplay {
  code:
    | "ENROLLING"
    | "UNDERFILLED"
    | "READY_TO_START"
    | "FULL"
    | "CLOSED"
    | "CANCELLED"
    | "NOT_OPEN_YET"
    | "IN_PROGRESS"
    | "COMPLETED";
  label: string;
  color: string;
  canEnroll: boolean;
}

function enrollmentEnded(item: RegistrationWindow, now: number) {
  if (!item.enrollmentEnd) return false;
  const deadline = Date.parse(item.enrollmentEnd);
  return item.enrollmentPolicyVersion === "V4" ? now >= deadline : now > deadline;
}

export function getEnrollmentBlock(item: RegistrationWindow, now: number): string | null {
  if (item.status === "CANCELLED") return "Đã hủy";
  if (item.status === "COMPLETED") return "Đã kết thúc";
  if (item.status === "IN_PROGRESS") return "Đã khai giảng";
  if (item.status !== "OPEN") return "Đã đóng tuyển sinh";
  if (item.v4EnrollmentBlocked) return "Chưa mở nhận đăng ký";
  if (item.enrollmentStart && now < Date.parse(item.enrollmentStart)) return "Chưa mở đăng ký";
  if (enrollmentEnded(item, now)) return item.enrollmentPolicyVersion === "V4" ? "Đã đóng tuyển sinh" : "Đã hết hạn đăng ký";
  if (item.isFull) return item.enrollmentPolicyVersion === "V4" ? "Đã hết chỗ" : "Đã đủ chỗ";
  return null;
}

/**
 * Distinct 6-state enrollment presentation for Student & Parent cards/detail.
 * Never treats reserved PENDING_PAYMENT holds as confirmedCount for opening readiness.
 */
export function describeStudentEnrollmentStatus(
  item: RegistrationWindow,
  now: number
): StudentEnrollmentStatusDisplay {
  if (item.status === "CANCELLED") {
    return { code: "CANCELLED", label: "Đã hủy", color: "default", canEnroll: false };
  }
  if (item.status === "COMPLETED") {
    return { code: "COMPLETED", label: "Đã kết thúc", color: "default", canEnroll: false };
  }
  if (item.status === "IN_PROGRESS") {
    return { code: "IN_PROGRESS", label: "Đang diễn ra", color: "blue", canEnroll: false };
  }
  if (item.status !== "OPEN") {
    return { code: "CLOSED", label: "Đã đóng tuyển sinh", color: "default", canEnroll: false };
  }
  if (item.enrollmentStart && now < Date.parse(item.enrollmentStart)) {
    return { code: "NOT_OPEN_YET", label: "Chưa mở đăng ký", color: "gold", canEnroll: false };
  }
  if (enrollmentEnded(item, now)) {
    return { code: "CLOSED", label: item.enrollmentPolicyVersion === "V4" ? "Đã đóng tuyển sinh" : "Đã hết hạn đăng ký", color: "default", canEnroll: false };
  }
  if (item.isFull || (item.availableCount ?? item.seatsLeft ?? 1) <= 0) {
    return { code: "FULL", label: "Đã hết chỗ", color: "error", canEnroll: false };
  }
  if (item.v4EnrollmentBlocked) {
    return { code: "CLOSED", label: "Chưa mở nhận đăng ký", color: "default", canEnroll: false };
  }
  const minRequired = item.minimumEnrollment;
  const confirmed = Number(item.confirmedCount ?? 0);
  if (minRequired != null && confirmed >= minRequired) {
    return { code: "READY_TO_START", label: "Đã đủ sĩ số khai giảng", color: "success", canEnroll: true };
  }
  if (minRequired != null && confirmed < minRequired) {
    return { code: "UNDERFILLED", label: "Chưa đủ sĩ số khai giảng", color: "warning", canEnroll: true };
  }
  return { code: "ENROLLING", label: "Đang tuyển sinh", color: "processing", canEnroll: true };
}
