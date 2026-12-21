import { FetchError } from "../api/apiClient";
import { CLASS_PRICE_HINT } from "./classForm";

const INACTIVE_INSTEAD = (what: string) => `Hãy chuyển ${what} sang Tạm ngưng thay vì xóa.`;
// Catalog soft-delete refusals: [count field in details, message with {n} for the count]
const DELETE_BLOCKS: Record<string, [string, string]> = {
  COURSE_HAS_CLASSES: ["classCount", `Không thể xóa: khóa học còn {n}lớp học. ${INACTIVE_INSTEAD("khóa học")}`],
  COURSE_HAS_ENROLLMENTS: ["enrollmentCount", `Không thể xóa: khóa học đã có {n}lượt ghi danh. ${INACTIVE_INSTEAD("khóa học")}`],
  COURSE_HAS_REFUND_REVIEWS: ["refundReviewCount", `Không thể xóa: khóa học có {n}hồ sơ rà soát hoàn tiền. ${INACTIVE_INSTEAD("khóa học")}`],
  COURSE_IN_SCHOLARSHIP_CAMPAIGN: ["scholarshipCount", `Không thể xóa: khóa học thuộc {n}chiến dịch học bổng đang nháp hoặc đang mở. ${INACTIVE_INSTEAD("khóa học")}`],
  COURSE_IN_LEARNING_PATH: ["learningPathCount", `Không thể xóa: khóa học nằm trong {n}lộ trình học tập. ${INACTIVE_INSTEAD("khóa học")}`],
  COURSE_HAS_ACTIVE_PRICING_POLICY: ["activePolicyCount", `Không thể xóa: khóa học còn {n}chính sách giá đang áp dụng. ${INACTIVE_INSTEAD("khóa học")}`],
  CATEGORY_HAS_SUBJECTS: ["subjectCount", `Không thể xóa: danh mục còn {n}môn học. ${INACTIVE_INSTEAD("danh mục")}`],
  CATEGORY_HAS_COURSES: ["courseCount", `Không thể xóa: danh mục còn {n}khóa học. ${INACTIVE_INSTEAD("danh mục")}`],
  CATEGORY_HAS_CLASSES: ["classCount", `Không thể xóa: danh mục còn {n}lớp học. ${INACTIVE_INSTEAD("danh mục")}`],
  CATEGORY_IN_LEARNING_PATH: ["learningPathCount", `Không thể xóa: danh mục nằm trong {n}lộ trình học tập. ${INACTIVE_INSTEAD("danh mục")}`],
  SUBJECT_HAS_COURSES: ["activeCourseCount", "Không thể xóa: môn học còn {n}khóa học. Hãy xóa hoặc chuyển các khóa học này sang môn khác trước."],
  SUBJECT_HAS_CLASSES: ["activeClassCount", "Không thể xóa: môn học còn {n}lớp học. Hãy hủy hoặc xóa các lớp học này trước."],
  SUBJECT_HAS_TEACHER_AUTHORIZATIONS: ["authCount", `Không thể xóa: môn học có {n}quyền giảng dạy của giáo viên (kể cả quyền đã đình chỉ). ${INACTIVE_INSTEAD("môn học")}`],
};

// Restore refusals: the detail field tells which parent or slug is in the way
const restoreConflictMessage = (details: Record<string, unknown> = {}) => {
  if (details.slug) return `Không thể khôi phục: slug '${details.slug}' đang trùng với một bản ghi đang hoạt động. Hãy đổi slug của bản ghi đó trước.`;
  if (details.categoryId) return "Không thể khôi phục: danh mục cha đã bị xóa hoặc tạm ngưng. Hãy khôi phục danh mục trước.";
  if (details.subjectId) return "Không thể khôi phục: môn học cha đã bị xóa hoặc tạm ngưng. Hãy khôi phục môn học trước.";
  if (details.courseId) return "Không thể khôi phục: khóa học của lớp này đã bị xóa. Hãy khôi phục khóa học trước.";
  if (details.teacherId) return "Không thể khôi phục: tài khoản giáo viên phụ trách lớp đã bị khóa hoặc xóa.";
  return "Không thể khôi phục do dữ liệu liên quan đã thay đổi. Bấm Làm mới để xem lý do.";
};

export function getFriendlyErrorMessage(error: unknown, fallbackMessage = "Có lỗi xảy ra. Vui lòng thử lại."): string {
  if (error instanceof FetchError || (typeof error === "object" && error !== null && ("code" in error || "status" in error))) {
    const err = error as {
      code?: string;
      status?: number;
      message?: string;
      details?: { pendingChecks?: { message: string }[] } & Record<string, unknown>;
    };

    const deleteBlock = err.code ? DELETE_BLOCKS[err.code] : undefined;
    if (deleteBlock) {
      const [key, text] = deleteBlock;
      return text.replace("{n}", typeof err.details?.[key] === "number" ? `${err.details[key]} ` : "");
    }
    if (err.code === "RESTORE_CONFLICT") return restoreConflictMessage(err.details);

    // Submit/approve list every unmet condition, already worded for the user
    const pendingChecks = err.details?.pendingChecks;
    if (pendingChecks?.length) return `${[...new Set(pendingChecks.map((check) => check.message))].join(". ")}.`;

    // Auth errors
    if (err.code === "RATE_LIMITED" || err.status === 429) {
      return "Bạn đã thử quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.";
    }
    if (err.code === "DUPLICATE_EMAIL") {
      return "Email này đã được sử dụng. Vui lòng dùng email khác hoặc đăng nhập.";
    }
    if (err.code === "ACCOUNT_BLOCKED") {
      return "Tài khoản của bạn đang bị tạm khóa. Vui lòng liên hệ Edunity để được hỗ trợ.";
    }
    if (err.code === "ACCOUNT_NOT_ACTIVE") {
      return "Tài khoản của bạn hiện chưa ở trạng thái hoạt động.";
    }
    if (err.code === "SPONSOR_PORTAL_RETIRED") {
      return err.message || "Phân hệ Nhà tài trợ đã chuyển đổi sang quyên góp mở trực tiếp tại trang Chiến dịch. Mọi người đều có thể ủng hộ mà không cần đăng nhập.";
    }

    const familyVerificationErrors = new Set([
      "SMS_CONFIGURATION_MISSING", "SMS_DELIVERY_FAILED", "FAMILY_VERIFIED_CONTACT_REQUIRED", "FAMILY_GUARDIAN_NAME_MISMATCH",
      "FAMILY_IDENTITY_NOT_MATCHED", "FAMILY_IDENTITY_EVIDENCE_MISSING", "FAMILY_OTP_REQUIRED", "OTP_RESEND_TOO_SOON",
      "OTP_SEND_LIMIT", "OTP_EXPIRED", "OTP_ATTEMPTS_EXCEEDED", "OTP_INVALID", "FAMILY_REFUND_VERIFICATION_CONFLICT",
      "FAMILY_PHONE_MISMATCH", "FAMILY_AUTHORITY_EXISTS",
      "FAMILY_INVITE_UNAVAILABLE", "FAMILY_LINK_CONFLICT", "FAMILY_PARENT_LIMIT_REACHED", "FAMILY_FLOW_MIGRATED", "FAMILY_INVITE_CREATE_CONFLICT", "FAMILY_FLOW_PAUSED",
      "TUITION_REFUND_PARENT_REQUIRED", "TUITION_REFUND_PARENT_VERIFICATION_REQUIRED", "TUITION_REFUND_IN_PROGRESS",
      "TUITION_REFUND_SOURCE_REQUIRED", "TUITION_REFUND_DECIDED", "REFUND_TRANSFER_CHECK_REQUIRED", "NO_ELIGIBLE_REFUND_AMOUNT",
      "TARGET_CLASS_FULL", "CHOICE_DEADLINE_EXPIRED", "CHOICE_ALREADY_RESOLVED", "CHOICE_CONCURRENT_CONFLICT",
      "CLASS_OUT_OF_SCHOLARSHIP_SCOPE", "SCHOLARSHIP_REVOKED", "REFUND_ALREADY_EXISTS",
      "TARGET_CLASS_COURSE_MISMATCH", "TARGET_CLASS_FEE_MISMATCH", "TARGET_CLASS_CLOSED",
      "TARGET_CLASS_POLICY_INCOMPATIBLE", "TARGET_CLASS_DEMO_FORBIDDEN", "INVALID_TRANSFER_STATE",
      "ASSIGNMENT_SCORE_LOCKED", "ASSIGNMENT_CONTENT_LOCKED", "ASSIGNMENT_HAS_SUBMISSIONS",
      "INVALID_ASSIGNMENT_STATUS", "ASSIGNMENT_DEADLINE_PASSED", "ASSIGNMENT_NOT_OPEN",
      "MAX_ATTEMPTS_REACHED", "RESUBMISSION_NOT_ALLOWED", "SUBMISSION_LOCKED_FOR_GRADING",
      "SUBMISSION_NOT_SUBMITTED", "GRADE_VERSION_CONFLICT", "SCORE_OUT_OF_RANGE",
      "INVALID_GRADE_TRANSITION", "FILE_OWNERSHIP_INVALID", "CLASS_NOT_ACCEPTING_SUBMISSIONS",
      "ENROLLMENT_NOT_ACTIVE",
      "ASSESSMENT_HAS_UNGRADED_ESSAYS", "ATTEMPT_NOT_SUBMITTED", "GRADEBOOK_EDIT_LOCKED",
    ]);
    if (err.code && familyVerificationErrors.has(err.code) && err.message) return err.message;

    if (err.code === "MESSAGING_NOT_ALLOWED") {
      return "Bạn chỉ có thể nhắn tin cho học viên thuộc lớp của mình.";
    }

    // Teacher contract errors (TEA-12)
    const contractMessages: Record<string, string> = {
      TEACHER_CONTRACT_NOT_FOUND: "Bạn cần ký hợp đồng giảng dạy trước khi mở lớp. Xem mục Hợp đồng trong Hồ sơ giáo viên.",
      TEACHER_CONTRACT_NOT_ACTIVE: "Hợp đồng giảng dạy chưa có hiệu lực, nên chưa thể mở lớp.",
      TEACHER_CONTRACT_EXPIRED: "Hợp đồng giảng dạy đã hết hạn. Vui lòng liên hệ Edunity để gia hạn.",
      CONTRACT_ALREADY_PENDING: "Giáo viên này đang có một hợp đồng chờ ký.",
      TEACHER_NOT_VERIFIED: "Chỉ gửi được hợp đồng cho giáo viên đã xác minh.",
      CONTRACT_NOT_PENDING: "Hợp đồng này không còn ở trạng thái chờ ký.",
      ECONTRACT_PROVIDER_UNAVAILABLE: "Dịch vụ hợp đồng điện tử chưa sẵn sàng. Vui lòng thử lại sau.",
      IDENTITY_NUMBER_IN_USE: "Số CCCD này đã được dùng cho một tài khoản khác. Liên hệ Edunity nếu bạn cho rằng có nhầm lẫn.",
      IDENTITY_DOCUMENT_EXPIRED: "CCCD đã hết hạn. Vui lòng dùng CCCD còn hiệu lực.",
      OCR_MISMATCH_NOTE_REQUIRED: "OCR không khớp với thông tin khai báo: hãy ghi rõ lý do vẫn phê duyệt.",
      TEACHER_REVERIFICATION_REQUIRED: "Xác minh giáo viên đã hết hạn. Hãy tái xác minh trong Hồ sơ giáo viên để mở lớp mới.",
      IDENTITY_REQUIRED: "Bạn cần khai báo thông tin CCCD (tái xác minh) trước khi đăng ký tài khoản nhận tiền.",
      BANK_HOLDER_NAME_MISMATCH: "Chủ tài khoản phải trùng họ tên trên CCCD của bạn.",
      BANK_ACCOUNT_NOT_VERIFIED: "Bạn cần đăng ký tài khoản nhận tiền và chờ Edunity duyệt trước khi rút tiền.",
      BANK_ACCOUNT_RECENTLY_CHANGED: "Tài khoản nhận tiền vừa thay đổi nên rút tiền đang tạm khoá 72 giờ.",
      BANK_ACCOUNT_NOT_PENDING: "Tài khoản này không còn chờ duyệt.",
      GUARDIAN_CONSENT_REQUIRED: "Học sinh dưới 18 tuổi cần giấy đồng thuận của phụ huynh đã được Edunity xác nhận.",
      GUARDIAN_CONSENT_EXISTS: "Bạn đã có giấy đồng thuận đang chờ duyệt hoặc đã xác nhận cho chiến dịch này.",
      CONSENT_NOT_PENDING: "Giấy đồng thuận này không còn chờ duyệt.",
    };
    if (err.code && contractMessages[err.code]) return contractMessages[err.code];

    // Scholarship errors
    if (err.code === "CAMPAIGN_NOT_ACCEPTING_APPLICATIONS") {
      return "Chiến dịch này hiện không trong thời gian nhận hồ sơ.";
    }
    if (err.code === "DUPLICATE_APPLICATION") {
      return "Bạn đã có hồ sơ cho chiến dịch này (mỗi học sinh chỉ được nộp một hồ sơ trên mỗi chiến dịch, kể cả hồ sơ đã rút hoặc bị từ chối).";
    }
    if (err.code === "APPLICATION_NOT_RESUBMITTABLE") {
      return "Hồ sơ này hiện không ở trạng thái cần bổ sung thông tin.";
    }
    if (err.code === "APPLICATION_NOT_FOUND") {
      return "Không tìm thấy hồ sơ học bổng.";
    }
    if (err.code === "CAMPAIGN_NOT_FOUND") {
      return "Không tìm thấy chiến dịch học bổng.";
    }
    if (err.code === "INVALID_LOCATION" && err.message) {
      return err.message;
    }

    // Avatar errors
    if (err.code === "UNSUPPORTED_FILE_TYPE") {
      return "Định dạng tệp không được hỗ trợ. Chỉ chấp nhận tệp JPG, PNG hoặc WebP (tối đa 5MB).";
    }
    if (err.code === "FILE_TOO_LARGE" || err.status === 413) {
      return "Kích thước tệp vượt quá giới hạn cho phép.";
    }
    if (err.code === "PROFILE_NOT_EDITABLE") {
      return "Hồ sơ giáo viên chưa được khởi tạo đầy đủ. Không thể cập nhật ảnh đại diện.";
    }

    // Verification & teaching authorization errors
    if (err.code === "TEACHER_NOT_VERIFIED") {
      return "Bạn cần được xác minh hồ sơ giảng viên trước khi sử dụng chức năng này.";
    }
    if (err.code === "CONTRACT_DEPENDENCY_BLOCKED") {
      return "Chưa thể xác minh điều kiện hợp đồng vì Backend chưa kết nối bộ kiểm tra hợp đồng. Lớp chưa được tạo hoặc gửi duyệt; vui lòng liên hệ quản trị viên.";
    }
    if (err.code === "TEACHER_CONTRACT_NOT_FOUND") {
      return "Bạn chưa có hợp đồng giảng dạy được ghi nhận. Vui lòng liên hệ quản trị viên để được hướng dẫn.";
    }
    if (err.code === "TEACHER_CONTRACT_NOT_ACTIVE") {
      return "Hợp đồng giảng dạy của bạn chưa ở trạng thái có hiệu lực. Vui lòng liên hệ quản trị viên.";
    }
    if (err.code === "TEACHER_CONTRACT_EXPIRED") {
      return "Hợp đồng giảng dạy của bạn đã hết hạn. Vui lòng liên hệ quản trị viên.";
    }
    if (err.code === "CLASS_NOT_ACTIVE") {
      return "Lớp học chưa được phê duyệt hoặc hiện không trong trạng thái hoạt động để mở phòng học.";
    }
    if (err.code === "CLASS_NOT_PENDING_APPROVAL" || err.code === "CLASS_NOT_SUBMITTABLE") {
      return "Lớp vừa được thay đổi hoặc không còn ở trạng thái phù hợp. Vui lòng tải lại trang và kiểm tra lại.";
    }
    if (err.code === "COURSE_LEVEL_REQUIRED") {
      return "Khóa học chuẩn chưa có cấp độ nên chưa thể dùng để tạo lớp. Vui lòng liên hệ quản trị viên.";
    }
    if (err.code === "COURSE_CATALOG_INACTIVE") {
      return "Môn học hoặc danh mục của khóa học này đã tạm ngưng. Vui lòng chọn khóa học khác.";
    }
    if (err.code === "CLASS_PRICE_OUT_OF_RANGE") {
      return `${CLASS_PRICE_HINT}; lớp miễn phí là 0đ.`;
    }
    if (err.code === "CLASS_NOT_EDITABLE") {
      return "Lớp học hiện không thể chỉnh sửa ở trạng thái này.";
    }
    if (err.code === "ALREADY_VERIFIED") {
      return "Hồ sơ của bạn đã được xác minh thành công trước đó.";
    }
    if (err.code === "VERIFICATION_PENDING") {
      return "Hồ sơ xác minh của bạn đang trong quá trình xét duyệt.";
    }
    if (err.code === "VERIFICATION_NOT_PENDING") {
      return "Hồ sơ này hiện không ở trạng thái chờ duyệt.";
    }
    if (err.code === "VERIFICATION_SUBMISSION_CONFLICT") {
      return "Hồ sơ vừa thay đổi. Vui lòng mở lại hồ sơ để xem bản mới nhất.";
    }
    if (err.code === "TEACHER_NOT_FOUND") {
      return "Không tìm thấy hồ sơ giáo viên.";
    }
    if (err.code === "INVALID_FILE_URL") {
      return "Liên kết tài liệu đã hết hạn hoặc không hợp lệ. Vui lòng làm mới trang.";
    }
    if (err.code === "FILE_NOT_FOUND") {
      return "Không tìm thấy tệp tài liệu trên hệ thống.";
    }

    // Catalog, Course & CourseProposal errors
    if (err.code === "DUPLICATE_CATEGORY") {
      return "Danh mục với tên này đã tồn tại. Vui lòng chọn tên danh mục khác.";
    }
    if (err.code === "DUPLICATE_SUBJECT") {
      return "Môn học với tên này đã tồn tại trong danh mục đã chọn. Vui lòng chọn tên môn học khác.";
    }
    if (err.code === "DUPLICATE_COURSE") {
      return "Khóa học với tên này đã tồn tại trong môn học đã chọn. Vui lòng đặt tên khóa học khác.";
    }
    if (err.code === "DUPLICATE_SLUG") {
      return "Đường dẫn tĩnh (slug) đã tồn tại. Vui lòng đổi tên hoặc nhập slug khác.";
    }
    if (err.code === "GRADE_LEVEL_CATEGORY_MISMATCH") {
      return "Khối lớp đã chọn không thuộc phạm vi khối lớp của danh mục này. Vui lòng chọn lại khối lớp phù hợp.";
    }
    if (err.code === "INVALID_GRADE_LEVEL") {
      return "Khối lớp không hợp lệ. Vui lòng chọn khối lớp theo danh sách chuẩn.";
    }
    if (err.code === "SUBJECT_CATEGORY_MISMATCH") {
      return "Môn học đã chọn không thuộc danh mục tương ứng. Vui lòng chọn lại môn học.";
    }
    if (
      err.code === "SUBJECT_AUTHORIZATION_CONFLICT" ||
      err.code === "SUBJECT_AUTHORIZATION_ALREADY_APPROVED" ||
      err.code === "SUBJECT_AUTHORIZATION_ALREADY_SUSPENDED"
    ) {
      return "Quyền giảng dạy này vừa được cập nhật ở nơi khác. Vui lòng xem lại trạng thái mới rồi thao tác.";
    }
    if (err.code === "SUBJECT_AUTHORIZATION_NOT_FOUND") {
      return "Không tìm thấy yêu cầu quyền giảng dạy.";
    }
    if (err.code === "SUBJECT_AUTHORIZATION_SUSPENDED") {
      return "Quyền giảng dạy cho môn, khối và cấp độ này đang bị đình chỉ. Chỉ Admin mở lại được.";
    }
    if (err.code === "COURSE_PROPOSAL_NOT_PENDING") {
      return "Đề xuất khóa học này không còn ở trạng thái chờ duyệt. Vui lòng làm mới danh sách.";
    }
    if (err.code === "COURSE_PROPOSAL_CHANGED") {
      return "Giáo viên vừa cập nhật đề xuất này. Vui lòng xem lại nội dung mới rồi duyệt.";
    }
    if (err.code === "PROPOSAL_CATALOG_INACTIVE") {
      return "Danh mục hoặc môn học của đề xuất đã tạm ngưng hoạt động.";
    }
    if (err.code === "GRADE_LEVEL_REQUIRED") {
      return "Các môn theo chương trình phổ thông cần chọn khối lớp.";
    }
    if (err.code === "GRADE_LEVEL_NOT_SUPPORTED") {
      return "Chọn khối được hỗ trợ hoặc chọn khóa ngoại ngữ không theo khối.";
    }
    if (err.code === "ATTENDANCE_CORRECTION_CONFLICT") {
      return "Yêu cầu đã thay đổi. Vui lòng làm mới danh sách rồi thử lại.";
    }
    if (err.code === "ATTENDANCE_NOT_FINALIZED") {
      return "Chỉ có thể điều chỉnh sau khi buổi học kết thúc và điểm danh được chốt.";
    }
    if (err.code === "ATTENDANCE_EARLY_END_MANUAL_REVIEW") {
      return "Buổi kết thúc sớm. Vui lòng xem bằng chứng và chọn kết quả thủ công.";
    }
    if (err.code === "PRESENCE_CHECK_CLOSED") {
      return "Lượt kiểm tra hiện diện đã đóng hoặc buổi học chưa bắt đầu.";
    }
    if (err.code === "PRESENCE_CHECK_NO_STUDENTS") {
      return "Chưa ghi nhận học sinh nào đang kết nối trong phòng.";
    }
    if (err.code === "PRESENCE_CHECK_NOT_CONNECTED") {
      return "Hãy kết nối lại phòng học để xác nhận hiện diện.";
    }
    if (err.code === "COURSE_SCOPE_CHANGED") {
      return "Phạm vi khóa học vừa được cập nhật. Vui lòng chọn lại khóa.";
    }
    if (err.code === "PASSWORD_CHANGE_CONFLICT") {
      return "Thông tin đăng nhập vừa thay đổi. Vui lòng đăng nhập lại và thử lại.";
    }
    if (err.code === "COURSE_PROPOSAL_NOT_EDITABLE") {
      return "Đề xuất khóa học này hiện không thể chỉnh sửa.";
    }
    if (err.code === "COURSE_PROPOSAL_NOT_FOUND") {
      return "Không tìm thấy đề xuất khóa học yêu cầu.";
    }
    if (err.code === "COURSE_NOT_FOUND") {
      return "Không tìm thấy khóa học hoặc khóa học đã tạm ngưng hoạt động.";
    }
    if (err.code === "COURSE_HAS_DEPENDENCIES") {
      return "Khóa học đã có lớp học hoặc dữ liệu nghiệp vụ liên quan nên không thể xóa. Vui lòng chuyển khóa học sang trạng thái Tạm ngưng (INACTIVE).";
    }
    if (err.code === "COURSE_NOT_ACTIVE") {
      return "Khóa học này hiện không ở trạng thái Hoạt động (ACTIVE) nên không thể sử dụng để tạo hoặc duyệt lớp học mới.";
    }
    if (err.code === "CATEGORY_NOT_FOUND") {
      return "Không tìm thấy danh mục yêu cầu.";
    }
    if (err.code === "SUBJECT_NOT_FOUND") {
      return "Không tìm thấy môn học yêu cầu.";
    }
    if (err.code === "V4_MINIMUM_LOCKED") {
      return err.message || "Sĩ số tối thiểu của lớp học là cố định 5 học sinh.";
    }
    if (err.code === "V4_CAPACITY_OUT_OF_RANGE") {
      return err.message || "Sĩ số tối đa không nằm trong giới hạn cho phép của loại lớp.";
    }
    if (err.code === "V4_FORCE_CONTINUE_DISABLED") {
      return "Chính sách mới yêu cầu tối thiểu 5 học sinh đã xác nhận, không thể tiếp tục khai giảng khi thiếu sĩ số.";
    }
    if (err.code === "V4_AUTO_CANCEL_DISABLED" || err.code === "V4_TRANSFER_WORKFLOW_REQUIRED") {
      return err.message || "Cơ chế tự động hủy lớp thiếu sĩ số và lựa chọn chuyển lớp/hoàn tiền 48 giờ chưa được kích hoạt.";
    }
    if (err.code === "V4_ENROLLMENT_NOT_READY") {
      return "Lớp học chưa mở nhận đăng ký do quy trình xử lý hoàn/chuyển học phí khi hủy lớp chưa được kích hoạt.";
    }
    if (err.code === "V4_UNDERFILLED_CANNOT_START") {
      return "Lớp học chưa đủ tối thiểu 5 học sinh đã xác nhận hoặc chưa qua hạn chốt tuyển sinh để khai giảng.";
    }
    if (err.code === "FORBIDDEN_CLASS_FIELD") {
      return err.message || "Không được phép tự thay đổi thuộc tính hệ thống của lớp học.";
    }
    if (err.code === "ASSESSMENT_LOCKED_AFTER_ATTEMPT") {
      return "Đề kiểm tra đã có học viên làm bài nên không thể chỉnh sửa nội dung hoặc đáp án.";
    }
    if (err.code === "ASSESSMENT_NO_QUESTIONS") {
      return "Đề kiểm tra cần có ít nhất 1 câu hỏi và tổng điểm lớn hơn 0 trước khi công bố.";
    }
    if (err.code === "ASSESSMENT_NOT_OPEN") {
      return "Bài kiểm tra hiện chưa mở hoặc đã đóng.";
    }
    if (err.code === "ASSESSMENT_HAS_ATTEMPTS") {
      return "Không thể xóa đề kiểm tra đã có học viên làm bài.";
    }
    if (err.code === "ASSESSMENT_HAS_UNGRADED_ESSAYS") {
      return "Còn câu hỏi tự luận chưa chấm điểm nên chưa thể công bố kết quả.";
    }
    if (err.code === "ATTEMPT_ALREADY_SUBMITTED") {
      return "Lượt làm bài này đã được nộp trước đó.";
    }
    if (err.code === "ATTEMPT_TIME_EXPIRED_AUTO_SUBMITTED") {
      return "Đã hết thời gian làm bài. Hệ thống đã tự động nộp bài của bạn.";
    }
    if (err.code === "ATTEMPT_NOT_SUBMITTED") {
      return "Học viên chưa nộp bài, chưa thể chấm điểm.";
    }
    if (err.code === "ATTEMPT_CONFLICT") {
      return "Bạn đang có một lượt làm bài khác hoặc thao tác trùng lặp. Vui lòng tải lại.";
    }
    if (err.code === "CLASS_NOT_ACCEPTING_ATTEMPTS") {
      return "Lớp học đã kết thúc hoặc đã hủy, không thể làm bài kiểm tra.";
    }
    if (err.code === "INVALID_ASSESSMENT_STATUS") {
      return err.message || "Trạng thái đề kiểm tra hiện tại không cho phép thao tác này.";
    }
    if (err.code === "SESSION_NOT_COMPLETED") {
      return "Chỉ có thể đánh giá học sinh sau khi buổi học đã kết thúc hợp lệ.";
    }
    if (err.code === "ABSENT_STUDENT_CANNOT_BE_GRADED") {
      return "Học sinh vắng mặt không thể gán mức đánh giá tiếp thu. Hệ thống ghi nhận Vắng – chưa đánh giá.";
    }
    if (err.code === "EDIT_REASON_REQUIRED") {
      return "Vui lòng nhập lý do khi chỉnh sửa nhận xét đã công bố.";
    }
    if (err.code === "STUDENT_NOT_IN_SESSION") {
      return "Học sinh không thuộc danh sách của buổi học này.";
    }
    if (err.code === "EVALUATION_VERSION_CONFLICT") {
      return "Đánh giá vừa được thay đổi ở nơi khác. Vui lòng tải lại trước khi lưu.";
    }
    if (err.code === "INVALID_WEIGHT_SUM") {
      return "Tổng trọng số bài tập và kiểm tra phải bằng 100%.";
    }
    if (err.code === "RETROACTIVE_POLICY_FORBIDDEN") {
      return "Không được áp dụng hồi tố chính sách 0 điểm quá hạn cho các bài đã công bố trước đó.";
    }
    if (err.code === "SCORE_NOT_READY_TO_FINALIZE") {
      return err.message || "Chưa đủ điều kiện công bố tổng kết chính thức do còn bài chờ chấm hoặc chưa công bố điểm.";
    }
    if (err.code === "GRADE_EDIT_WINDOW_EXPIRED") {
      return "Đã quá thời hạn 7 ngày chỉnh sửa điểm kể từ lần công bố tổng kết đầu tiên. Vui lòng liên hệ Quản trị viên để được mở quyền chỉnh sửa tạm thời.";
    }
    if (err.code === "CONFIG_VERSION_CONFLICT") {
      return "Cấu hình bảng điểm vừa được cập nhật. Vui lòng tải lại.";
    }

    // Status codes
    if (err.status === 401) {
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    }
    if (err.status === 403) {
      return "Bạn không có quyền thực hiện hành động này.";
    }
    if (err.status === 404) {
      return "Không tìm thấy dữ liệu yêu cầu.";
    }

    // Validation error details or safe message
    if (err.code === "VALIDATION_ERROR" && err.message) {
      return err.message;
    }

    if (err.code === "NETWORK_ERROR") {
      return "Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại kết nối mạng.";
    }

    const isGenericMessage =
      !err.message ||
      err.message === "An unexpected error occurred" ||
      err.message === "Internal server error";

    if (err.status && err.status >= 500 && isGenericMessage) {
      return fallbackMessage || "Hệ thống đang gặp sự cố khi xử lý yêu cầu. Vui lòng thử lại sau.";
    }

    if (!isGenericMessage && err.message) {
      return err.message;
    }

    return fallbackMessage;
  }

  if (
    error instanceof Error &&
    error.message &&
    error.message !== "An unexpected error occurred" &&
    error.message !== "Internal server error"
  ) {
    return error.message;
  }

  return fallbackMessage;
}

/** Login/register: a 401 there means wrong credentials, not an expired session. */
export function getAuthErrorMessage(error: unknown, fallbackMessage = "Đã xảy ra lỗi. Vui lòng thử lại."): string {
  const err = (error ?? {}) as { code?: string; status?: number; message?: string };
  if (err.status === 401 || err.code === "UNAUTHORIZED") {
    return "Email hoặc mật khẩu không chính xác.";
  }
  if (err.code === "VALIDATION_ERROR") {
    return "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại email và mật khẩu (tối thiểu 8 ký tự).";
  }
  return getFriendlyErrorMessage(error, fallbackMessage);
}
