import { ROUTES } from "../../routes/routePaths";

type Role = "STUDENT" | "TEACHER" | "ADMIN" | "SPONSOR" | string | undefined;

/**
 * Where clicking a notification leads. The target depends on the recipient's role as well as the type:
 * the same event family (reports, scholarships, sessions...) is handled on a different page per portal,
 * so matching on a substring of the type alone sent admins and teachers to pages they cannot use.
 */
export function getNotificationRoute(
  type: string | undefined,
  role: Role,
  data?: Record<string, any> | null,
): string {
  const t = type || "";
  const targetId = typeof data?.targetId === "string" ? data.targetId : null;
  const classId = typeof data?.classId === "string" ? data.classId : null;
  const sessionId = typeof data?.sessionId === "string" ? data.sessionId : null;
  const withQuery = (path: string, values: Record<string, string | null>) => {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(values)) if (value) query.set(name, value);
    return query.size ? `${path}?${query}` : path;
  };
  const childProgress = (openSession = false) => targetId ? withQuery(
    ROUTES.PARENT.CHILD_PROGRESS.replace(":studentId", encodeURIComponent(targetId)),
    { classId, sessionId: openSession ? sessionId : null },
  ) : ROUTES.PARENT.HOME;
  const teacherClass = (tab: string, id = classId, assignmentId: string | null = null) => id ? withQuery(
    ROUTES.TEACHER.CLASS_DETAIL.replace(":classId", encodeURIComponent(id)), { tab, assignmentId, sessionId: tab === "evaluations" ? sessionId : null },
  ) : ROUTES.TEACHER.CLASSES;

  // Exact types first
  switch (t) {
    case "FAMILY_LINK_REQUEST":
    case "FAMILY_LINK_RESPONSE":
    case "FAMILY_LINK_REMOVED":
    case "FAMILY_LINK_CANCELLED":
    case "FAMILY_LINK_SUPPORT": {
      const path = role === "PARENT" ? ROUTES.PARENT.HOME : role === "STUDENT" ? ROUTES.STUDENT.FAMILY : null;
      if (path) return data?.targetId ? `${path}?request=${encodeURIComponent(data.targetId)}` : path;
      break;
    }
    case "STUDENT_TUITION_REFUND_DECIDED":
      return ROUTES.STUDENT.ENROLLMENTS;
    case "FAMILY_TUITION_PAYMENT_REQUIRED":
      return data?.targetId ? ROUTES.PARENT.CHECKOUT.replace(":enrollmentId", encodeURIComponent(data.targetId)) : ROUTES.PARENT.PAYMENTS;
    case "FAMILY_TUITION_RESULT":
      return ROUTES.PARENT.PAYMENTS;
    case "FAMILY_TUITION_REFUND_CONFIRM":
    case "FAMILY_REFUND_CASE":
      if (role === "PARENT") return data?.targetId ? ROUTES.PARENT.REFUND_CASE.replace(":refundId", encodeURIComponent(data.targetId)) : ROUTES.PARENT.HOME;
      break;
    case "FAMILY_REFUND_REQUEST":
    case "FAMILY_REFUND_BENEFICIARY":
      if (role === "PARENT") return data?.targetId ? `/parent/refunds/${encodeURIComponent(data.targetId)}` : ROUTES.PARENT.HOME;
      break;
    case "FAMILY_REFUND_VERIFICATION_RESULT":
      if (role === "PARENT") return ROUTES.PARENT.HOME;
      break;
    case "FAMILY_REFUND_DOSSIER_DECISION":
      if (role === "PARENT") return data?.targetId ?
        ROUTES.PARENT.REFUND_VERIFICATION.replace(":studentId", encodeURIComponent(data.targetId)) : ROUTES.PARENT.HOME;
      break;
    case "FAMILY_CLASS_CANCELLED":
      return data?.targetId ? ROUTES.PARENT.REFUND_HISTORY.replace(":studentId", encodeURIComponent(data.targetId)) : ROUTES.PARENT.HOME;
    case "FAMILY_CLASS_CANCELLED_48H":
    case "FAMILY_ENROLLMENT_TRANSFERRED":
    case "FAMILY_CANCELLATION_REFUND_QUEUED":
    case "FAMILY_CHOICE_WINDOW_REMINDER":
      return role === "PARENT" ? targetId ? ROUTES.PARENT.CHILD.replace(":studentId", encodeURIComponent(targetId)) : ROUTES.PARENT.HOME : ROUTES.NOTIFICATIONS;
    case "ENROLLMENT_TRANSFERRED":
    case "CANCELLATION_REFUND_SELECTED":
    case "CANCELLATION_CHOICE_EXPIRED":
    case "CHOICE_WINDOW_REMINDER":
      return role === "STUDENT" ? ROUTES.STUDENT.ENROLLMENTS : ROUTES.NOTIFICATIONS;
    case "ENROLLMENT_TRANSFERRED_IN":
      return role === "TEACHER" ? teacherClass("students", targetId) : ROUTES.NOTIFICATIONS;
    case "FAMILY_CLASS_RESCHEDULED":
      return data?.targetId ? ROUTES.PARENT.CHILD_SCHEDULE.replace(":studentId", encodeURIComponent(data.targetId)) : ROUTES.PARENT.HOME;
    case "FAMILY_REFUND_RESPONSE":
    case "FAMILY_REFUND_WAITING":
      return role === "STUDENT" ? ROUTES.STUDENT.PAYMENTS : ROUTES.NOTIFICATIONS;
    case "SESSION_RESCHEDULED":
      if (role === "STUDENT") return ROUTES.STUDENT.ENROLLMENTS;
      break;
    case "ATTENDANCE_CORRECTION_REQUESTED":
      return role === "ADMIN" ? ROUTES.ADMIN.ATTENDANCE_CORRECTIONS : ROUTES.NOTIFICATIONS;
    case "ADMIN_SESSION_ENDED_EARLY":
      return role === "ADMIN" ? `${ROUTES.ADMIN.REPORTS}?section=early-end` : ROUTES.NOTIFICATIONS;
    case "SESSION_ENDED_EARLY":
      return role === "STUDENT" ? ROUTES.STUDENT.SCHEDULE : ROUTES.NOTIFICATIONS;
    case "ATTENDANCE_CORRECTION_REVIEWED":
      if (role === "STUDENT") return ROUTES.STUDENT.CLASSES;
      return role === "TEACHER" ? ROUTES.TEACHER.CLASSES : ROUTES.NOTIFICATIONS;
    case "NEW_MESSAGE": {
      const messages = role === "PARENT" ? ROUTES.PARENT.MESSAGES : role === "ADMIN" ? ROUTES.ADMIN.MESSAGES
        : role === "STUDENT" ? ROUTES.STUDENT.MESSAGES : role === "TEACHER" ? ROUTES.TEACHER.MESSAGES : ROUTES.MESSAGES;
      return data?.targetId ? `${messages}?id=${encodeURIComponent(data.targetId)}` : messages;
    }
    case "TEACHER_VERIFIED":
    case "TEACHER_VERIFICATION_REJECTED":
      if (role === "TEACHER") return ROUTES.TEACHER.PROFILE;
      if (role === "ADMIN") return ROUTES.ADMIN.TEACHER_VERIFICATIONS;
      return ROUTES.NOTIFICATIONS;
    case "TEACHER_VERIFICATION_SUBMITTED":
      return role === "ADMIN" ? ROUTES.ADMIN.TEACHER_VERIFICATIONS : ROUTES.NOTIFICATIONS;
    case "ENROLLMENT_CONFIRMED":
      return role === "STUDENT" ? ROUTES.STUDENT.ENROLLMENTS : ROUTES.NOTIFICATIONS;
    case "REVIEW_CREATED":
      return role === "TEACHER" ? ROUTES.TEACHER.REVIEWS : ROUTES.NOTIFICATIONS;
    case "CONTRIBUTION_RECEIPT":
      return role === "SPONSOR" ? ROUTES.SPONSOR.CONTRIBUTIONS : ROUTES.NOTIFICATIONS;
    case "CLASS_SUBMITTED":
      return role === "ADMIN" ? ROUTES.ADMIN.CLASSES : ROUTES.NOTIFICATIONS;
    case "CLASS_ENROLLMENT_PLAN_REQUESTED":
      return role === "ADMIN" ? `${ROUTES.ADMIN.CLASSES}?enrollmentPlanStatus=PENDING` : ROUTES.NOTIFICATIONS;
    case "CLASS_ENROLLMENT_PLAN_REVIEWED":
    case "CLASS_CANCELLED_LOW_ENROLLMENT":
    case "CLASS_SCHEDULE_CONFIRMATION":
    case "CLASS_SCHEDULE_RESPONSE":
    case "CLASS_LOW_ENROLLMENT_CONTINUES":
      if (role === "STUDENT") return ROUTES.STUDENT.ENROLLMENTS;
      return role === "TEACHER" ? ROUTES.TEACHER.CLASSES : ROUTES.NOTIFICATIONS;
    case "REPORT_CREATED":
      return role === "ADMIN" ? ROUTES.ADMIN.REPORTS : ROUTES.REPORTS;
    case "NEW_ENROLLMENT":
      return role === "TEACHER" ? ROUTES.TEACHER.CLASSES : ROUTES.NOTIFICATIONS;
    case "ASSIGNMENT_PUBLISHED":
    case "ASSIGNMENT_DUE_SOON":
    case "ASSIGNMENT_RETURNED":
    case "ASSIGNMENT_GRADED":
    case "ASSIGNMENT_GRADE_UPDATED":
      if (role === "STUDENT") return withQuery(ROUTES.STUDENT.ASSIGNMENTS, { assignmentId: targetId });
      if (role === "PARENT") return childProgress();
      return ROUTES.NOTIFICATIONS;
    case "ASSIGNMENT_SUBMITTED":
      return role === "TEACHER" ? teacherClass("assignments", classId, targetId) : ROUTES.NOTIFICATIONS;
    case "ASSESSMENT_PUBLISHED":
    case "ASSESSMENT_OPENED":
    case "ASSESSMENT_GRADED":
    case "ASSESSMENT_GRADE_UPDATED":
      if (role === "STUDENT") return withQuery(ROUTES.STUDENT.ASSESSMENTS, { assessmentId: targetId });
      if (role === "PARENT") return childProgress();
      return role === "TEACHER" ? ROUTES.TEACHER.CLASSES : ROUTES.NOTIFICATIONS;
    case "SESSION_EVALUATION_PUBLISHED":
    case "SESSION_EVALUATION_UPDATED":
      if (role === "STUDENT") {
        const id = classId || targetId;
        return id
          ? withQuery(ROUTES.STUDENT.CLASS_SESSIONS.replace(":classId", encodeURIComponent(id)), { sessionId })
          : ROUTES.STUDENT.CLASSES;
      }
      if (role === "PARENT") return childProgress(true);
      return role === "TEACHER" ? ROUTES.TEACHER.CLASSES : ROUTES.NOTIFICATIONS;
    case "SESSION_EVALUATION_REMINDER":
    case "SESSION_EVALUATION_REVIEW_REQUIRED":
      return role === "TEACHER" ? teacherClass("evaluations", classId || targetId) : ROUTES.NOTIFICATIONS;
    case "GRADEBOOK_EDIT_UNLOCKED":
      return role === "TEACHER" ? teacherClass("gradebook", classId || targetId) : ROUTES.NOTIFICATIONS;
    case "GRADEBOOK_CONFIG_UPDATED":
    case "FINAL_SUMMARY_PUBLISHED":
    case "PERIODIC_REVIEW_PUBLISHED":
      if (role === "STUDENT") {
        const id = classId || targetId;
        return id
          ? `${ROUTES.STUDENT.CLASS_SESSIONS.replace(":classId", encodeURIComponent(id))}#ket-qua`
          : ROUTES.STUDENT.CLASSES;
      }
      if (role === "PARENT") return childProgress();
      return role === "TEACHER" ? ROUTES.TEACHER.CLASSES : ROUTES.NOTIFICATIONS;
    case "PAYMENT_FAILED":
      if (role === "PARENT") return ROUTES.PARENT.HOME;
      return role === "STUDENT" ? ROUTES.STUDENT.PAYMENTS : ROUTES.NOTIFICATIONS;
    case "SESSION_REFUND_APPROVED":
      return role === "STUDENT" ? ROUTES.STUDENT.PAYMENTS : ROUTES.NOTIFICATIONS;
    case "REFUND_REQUIRED":
    case "REFUND_REQUESTED":
    case "REFUND_APPROVED":
    case "REFUND_REJECTED":
    case "REFUND_COMPLETED":
      if (role === "PARENT") return data?.targetId ? ROUTES.PARENT.REFUND_CASE.replace(":refundId", encodeURIComponent(data.targetId)) : ROUTES.PARENT.HOME;
      return role === "ADMIN" ? ROUTES.ADMIN.REFUNDS : ROUTES.STUDENT.PAYMENTS;
  }
  if (t.startsWith("PAYOUT_")) {
    if (role === "TEACHER") return ROUTES.TEACHER.REVENUE;
    if (role === "ADMIN") return ROUTES.ADMIN.PAYOUTS;
  }
  if (t.startsWith("REFUND_")) {
    if (role === "ADMIN") return ROUTES.ADMIN.REFUNDS;
    if (role === "STUDENT") return ROUTES.STUDENT.PAYMENTS;
  }

  if (role === "ADMIN") {
    if (t.includes("RECONCIL")) return ROUTES.ADMIN.RECONCILIATIONS;
    if (t.startsWith("PAYMENT_")) return ROUTES.ADMIN.PAYMENTS;
    if (t.startsWith("PAYOUT_")) return ROUTES.ADMIN.PAYOUTS;
    if (t.startsWith("REFUND_")) return ROUTES.ADMIN.REFUNDS;
    if (t.startsWith("SCHOLARSHIP_")) return ROUTES.ADMIN.SCHOLARSHIP_APPLICATIONS;
    if (t.startsWith("VERIFICATION_")) {
      if (data?.applicationId) {
        return ROUTES.ADMIN.SCHOLARSHIP_APPLICATION_REVIEW.replace(":applicationId", String(data.applicationId));
      }
      if (data?.campaignId) {
        return ROUTES.ADMIN.CAMPAIGN_VERIFICATION_RESULTS.replace(":campaignId", String(data.campaignId));
      }
      return ROUTES.ADMIN.SCHOLARSHIP_APPLICATIONS;
    }
    if (t.startsWith("COURSE_PROPOSAL_")) return ROUTES.ADMIN.COURSE_PROPOSALS;
    if (t.startsWith("CLASS_")) return ROUTES.ADMIN.CLASSES;
    if (t.startsWith("TEACHER_VERIF")) return ROUTES.ADMIN.TEACHER_VERIFICATIONS;
    if (t.startsWith("TEACHER_SUBJECT_AUTH_")) return ROUTES.ADMIN.SUBJECT_AUTHORIZATIONS;
    // Only a verified teacher is sent a contract, and that list opens on the pending ones
    if (t.startsWith("TEACHER_CONTRACT_")) return `${ROUTES.ADMIN.TEACHER_VERIFICATIONS}?status=VERIFIED`;
    if (t.startsWith("TEACHER_BANK_ACCOUNT_")) return `${ROUTES.ADMIN.PAYOUTS}?tab=bank-accounts`;
    if (t.startsWith("GUARDIAN_CONSENT_")) return ROUTES.ADMIN.SCHOLARSHIP_APPLICATIONS;
    // Incidents, violations, discipline cases, refund reviews and reschedule requests are reviewed there.
    // Not every TEACHER_ event: an unknown type must fall back to the notifications page.
    if (
      t.startsWith("ADMIN_") ||
      t.startsWith("TEACHER_INCIDENT_") ||
      t.startsWith("SESSION_") ||
      t.startsWith("INCIDENT_") ||
      t.startsWith("RESCHEDULE_")
    ) {
      return ROUTES.ADMIN.REPORTS;
    }
    return ROUTES.ADMIN.NOTIFICATIONS;
  }

  if (role === "TEACHER") {
    if (t.startsWith("CLASS_")) return ROUTES.TEACHER.CLASSES;
    if (t.startsWith("COURSE_PROPOSAL_")) return ROUTES.TEACHER.COURSE_PROPOSALS;
    if (
      t.startsWith("TEACHER_SUBJECT_AUTH_") ||
      t.startsWith("TEACHER_CONTRACT_") ||
      t.startsWith("TEACHER_REVERIFICATION_")
    ) {
      return ROUTES.TEACHER.PROFILE;
    }
    if (t.startsWith("TEACHER_BANK_ACCOUNT_")) return ROUTES.TEACHER.REVENUE;
    // Session lifecycle, lateness/absence warnings, incident reports and reschedules live on the schedule page
    if (
      t.startsWith("SESSION_") ||
      t.startsWith("TEACHER_") ||
      t.startsWith("INCIDENT_") ||
      t.startsWith("RESCHEDULE_")
    ) {
      return ROUTES.TEACHER.SCHEDULE;
    }
    return ROUTES.NOTIFICATIONS;
  }

  if (role === "STUDENT") {
    if (t.startsWith("SCHOLARSHIP_")) return ROUTES.STUDENT.SCHOLARSHIP_APPLICATIONS;
    if (t.startsWith("REPORT_")) return ROUTES.REPORTS;
    if (t.startsWith("SESSION_") || t.startsWith("RESCHEDULE_")) return ROUTES.STUDENT.SCHEDULE;
    return ROUTES.STUDENT.NOTIFICATIONS; // stays inside the My learning layout
  }

  if (role === "PARENT") return ROUTES.PARENT.NOTIFICATIONS;
  if (t.startsWith("REPORT_")) return ROUTES.REPORTS;
  return ROUTES.NOTIFICATIONS;
}

/** Short Vietnamese category shown next to a notification instead of its raw type code */
export function getNotificationLabel(type: string | undefined): string {
  if (type === "FAMILY_CLASS_CANCELLED" || type === "FAMILY_CLASS_RESCHEDULED") return "Lịch học";
  if (type === "FAMILY_TUITION_REFUND_CONFIRM" || type === "FAMILY_REFUND_CASE") return "Hoàn học phí";
  if (type?.startsWith("FAMILY_")) return "Gia đình";
  const t = type || "";
  if (t.startsWith("ASSIGNMENT_")) return "Bài tập";
  if (t.startsWith("ASSESSMENT_")) return "Kiểm tra";
  if (t.startsWith("SESSION_EVALUATION_") || t === "PERIODIC_REVIEW_PUBLISHED") return "Nhận xét học tập";
  if (t.startsWith("GRADEBOOK_") || t === "FINAL_SUMMARY_PUBLISHED") return "Bảng điểm và tổng kết";
  if (t.startsWith("ATTENDANCE_CORRECTION_")) return "Điểm danh";
  if (t === "NEW_MESSAGE") return "Tin nhắn";
  if (t.includes("RECORDING")) return "Bản ghi";
  if (t.includes("ENROLLMENT")) return "Đăng ký học";
  if (t.startsWith("PAYMENT_") || t.startsWith("PAYOUT_") || t.includes("REFUND")) return "Thanh toán";
  if (t.startsWith("SCHOLARSHIP_") || t.startsWith("VERIFICATION_") || t === "CONTRIBUTION_RECEIPT") return "Học bổng";
  if (t.startsWith("REPORT_")) return "Khiếu nại";
  if (t.startsWith("REVIEW_")) return "Đánh giá";
  if (t.startsWith("CLASS_") || t.startsWith("COURSE_PROPOSAL_")) return "Lớp học";
  if (t.startsWith("TEACHER_CONTRACT_") || t.startsWith("CONTRACT_")) return "Hợp đồng điện tử";
  if (t.startsWith("TEACHER_VERIF")) return "Xác minh giáo viên";
  if (t.includes("YELLOW") || t.includes("_RED") || t.includes("NO_SHOW") || t.includes("VIOLATION") || t.includes("DISCIPLINE")) {
    return "Cảnh báo";
  }
  if (t.includes("INCIDENT")) return "Sự cố";
  if (t.includes("RESCHEDULE")) return "Dời lịch";
  if (t.startsWith("SESSION_") || t.startsWith("TEACHER_") || t.startsWith("ADMIN_")) return "Buổi học";
  if (t.startsWith("ACCOUNT_")) return "Tài khoản";
  return "Hệ thống";
}
