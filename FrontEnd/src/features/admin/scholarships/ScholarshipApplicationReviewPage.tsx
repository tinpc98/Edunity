import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App as AntdApp,
  Breadcrumb,
  Button,
  Card,
  Descriptions,
  Empty,
  Form,
  Input,
  Modal,
  Result,
  Select,
  Space,
  Spin,
  Steps,
  Table,
  Tabs,
  Tag,
  Timeline,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowLeftOutlined,
  AuditOutlined,
  BankOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  FileDoneOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  HistoryOutlined,
  HomeOutlined,
  InboxOutlined,
  InfoCircleOutlined,
  RedoOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { ROUTES } from "../../../routes/routePaths";
import { scholarshipApplicationService } from "../../../services/scholarshipApplication.service";
import { verificationReviewService } from "../../../services/verificationReview.service";
import {
  resolveAdminApplicationStatusDisplay,
  invalidateAllScholarshipWorkflowCaches,
} from "./scholarshipStatusDisplay";
import {
  SCHOLARSHIP_STATUS_LABELS,
  type ApplicationAssignmentInfo,
  type ApplicationVerificationReportSummary,
  type PaperDossierReceipt,
  type ScholarshipApplication,
  type VerificationDocumentRecord,
} from "../../../types/scholarship";
import { formatVND } from "../../../types/payment";
import {
  VERIFICATION_ASSIGNMENT_STATUS_COLORS,
  VERIFICATION_ASSIGNMENT_STATUS_LABELS,
  formatGradeLevelVN,
  type VerificationAssignmentStatus,
} from "../../../types/verificationAssignment";
import PrivateDocumentCard from "../../../components/common/PrivateDocumentCard";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import { humanizePriorityText } from "../../../utils/priorityDisplay";
import { BulkAssignmentModal } from "../campaigns/components/BulkAssignmentModal";
import { IntakePaperDossierModal } from "./components/IntakePaperDossierModal";

const { TextArea } = Input;

const WORKFLOW_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Bản nháp",
  SUBMITTED: "Chờ Admin duyệt",
  NEED_MORE_INFORMATION: "Cần bổ sung",
  DOSSIER_VERIFIED: "Đủ điều kiện xét chọn",
  APPROVED: "Đã cấp học bổng",
  REJECTED: "Không được duyệt",
  WITHDRAWN: "Đã rút hồ sơ",
};

const ID_TYPE_LABELS: Record<string, string> = {
  CCCD: "Căn cước công dân",
  PERSONAL_ID: "Định danh cá nhân",
  BIRTH_CERTIFICATE: "Giấy khai sinh",
  PASSPORT: "Hộ chiếu",
  OTHER: "Giấy tờ khác",
};

const VERIFICATION_SESSION_METHOD_LABELS: Record<string, string> = {
  DIRECT_EXAMINATION: "Kiểm tra trực tiếp hoàn cảnh & hồ sơ",
  SCHOOL_VISIT: "Xác minh tại trường học",
  LOCAL_AUTHORITY_VISIT: "Xác minh tại UBND / địa phương",
  HOME_VISIT: "Xác minh tại gia đình",
  PHONE_CALL: "Xác minh qua điện thoại",
  OTHER: "Hình thức khác",
};

const CONCLUSION_LABELS: Record<string, { label: string; color: string }> = {
  ELIGIBLE: { label: "Đủ điều kiện", color: "green" },
  ELIGIBLE_RECOMMENDED: { label: "Đề xuất cấp học bổng", color: "green" },
  INELIGIBLE: { label: "Không đủ điều kiện", color: "red" },
  NEEDS_MORE_INFO: { label: "Cần bổ sung thông tin", color: "orange" },
  NEED_MORE_INFO: { label: "Cần bổ sung thông tin", color: "orange" },
  UNABLE_TO_VERIFY: { label: "Không thể xác minh", color: "default" },
};

const VERIFICATION_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  NOT_STARTED: { label: "Chưa bắt đầu", color: "default" },
  IN_PROGRESS: { label: "Đang xác minh", color: "processing" },
  NEEDS_SUPPLEMENT: { label: "Cần bổ sung hồ sơ", color: "orange" },
  READY_FOR_REVIEW: { label: "Chờ quản lý đơn vị duyệt", color: "gold" },
  MANAGER_REVIEWING: { label: "Quản lý đơn vị đang kiểm tra", color: "blue" },
  REVISION_REQUIRED: { label: "Yêu cầu chỉnh sửa nội bộ", color: "red" },
  MANAGER_APPROVED: { label: "Quản lý đơn vị đã duyệt", color: "cyan" },
  PENDING_INTERNAL_REVIEW: { label: "Chờ quản lý đơn vị duyệt", color: "gold" },
  INTERNAL_APPROVED: { label: "Quản lý đơn vị đã duyệt", color: "cyan" },
  INTERNAL_REJECTED: { label: "Quản lý đơn vị trả lại", color: "red" },
  LOCKED: { label: "Đã khóa biên bản", color: "purple" },
};

  const HANDOVER_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  NOT_SUBMITTED: { label: "Chưa bàn giao", color: "default" },
  LOCKED_IN_BATCH: { label: "Đã chốt bàn giao", color: "purple" },
  DRAFT: { label: "Đang chuẩn bị bàn giao", color: "default" },
  SUBMITTED_TO_ADMIN: { label: "Chờ Admin duyệt", color: "blue" },
  ADMIN_REVIEWING: { label: "Admin đang xem xét", color: "processing" },
  ADMIN_REVISION_REQUESTED: { label: "Yêu cầu đơn vị chỉnh sửa", color: "orange" },
  ADMIN_REVISION_REQUIRED: { label: "Yêu cầu đơn vị chỉnh sửa", color: "orange" },
  ADMIN_ACCEPTED: { label: "Đã chấp nhận kết quả", color: "green" },
};

const SELECTION_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  SELECTED: { label: "Được chọn nhận học bổng", color: "blue" },
  WAITLISTED: { label: "Danh sách dự phòng", color: "gold" },
  ELIGIBLE_NOT_SELECTED: { label: "Đủ điều kiện (Chưa được chọn)", color: "default" },
  INELIGIBLE: { label: "Không đủ điều kiện", color: "red" },
  UNABLE_TO_VERIFY: { label: "Không thể xác minh", color: "default" },
  DISBURSED: { label: "Đã giải ngân", color: "green" },
};

const DISBURSEMENT_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Chờ giải ngân", color: "blue" },
  PROCESSING: { label: "Đang giải ngân", color: "processing" },
  SUCCESS: { label: "Đã giải ngân", color: "green" },
  FAILED: { label: "Giải ngân thất bại", color: "red" },
  SKIPPED: { label: "Tạm hoãn", color: "default" },
};

const GUARDIAN_RELATIONSHIP_LABELS: Record<string, string> = {
  FATHER: "Cha",
  MOTHER: "Mẹ",
  GRANDPARENT: "Ông / Bà",
  SIBLING: "Anh / Chị",
  LEGAL_GUARDIAN: "Người giám hộ hợp pháp",
  OTHER: "Khác",
};

const GENDER_LABELS: Record<string, string> = {
  MALE: "Nam",
  FEMALE: "Nữ",
  OTHER: "Khác",
};

const SUBMISSION_MODE_LABELS: Record<string, string> = {
  ONLINE: "Nộp trực tuyến",
  PAPER: "Nộp hồ sơ giấy",
  HYBRID: "Kết hợp trực tuyến và hồ sơ giấy",
};

const HARDSHIP_LABELS: Record<string, string> = {
  POOR_HOUSEHOLD: "Hộ nghèo",
  NEAR_POOR_HOUSEHOLD: "Hộ cận nghèo",
  REMOTE_AREA: "Vùng sâu / vùng xa / hải đảo",
  ORPHANED: "Trẻ mồ côi",
  ORPHAN_BOTH: "Mồ côi cả cha lẫn mẹ",
  ORPHAN_ONE: "Mồ côi cha hoặc mẹ",
  DISABILITY: "Học sinh khuyết tật",
  SPECIALLY_DIFFICULT: "Hoàn cảnh đặc biệt khó khăn",
  SINGLE_PARENT: "Gia đình đơn thân khó khăn",
  ETHNIC_MINORITY: "Học sinh dân tộc thiểu số",
};

const HARDSHIP_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  NOT_ASSESSED: { label: "Chưa đánh giá", color: "default" },
  PENDING_EVIDENCE: { label: "Chờ bổ sung minh chứng", color: "orange" },
  VERIFIED: { label: "Đã xác minh", color: "green" },
  APPROVED: { label: "Đã xác minh", color: "green" },
  REJECTED: { label: "Không đạt", color: "red" },
  UNVERIFIED: { label: "Chưa xác minh", color: "default" },
  NOT_APPLICABLE: { label: "Không áp dụng", color: "default" },
};

const ACADEMIC_PERFORMANCE_LABELS: Record<string, string> = {
  EXCELLENT: "Xuất sắc",
  GOOD: "Giỏi / Tốt",
  FAIR: "Khá",
  AVERAGE: "Trung bình / Đạt",
};

const CONDUCT_LABELS: Record<string, string> = {
  GOOD: "Tốt",
  FAIR: "Khá",
  AVERAGE: "Đạt",
};

const SCORE_ITEM_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  VERIFIED: { label: "Đạt", color: "green" },
  APPROVED: { label: "Đạt", color: "green" },
  UNVERIFIED: { label: "Không đạt", color: "default" },
  REJECTED: { label: "Không đạt", color: "red" },
  EXCLUSIVE_EXCLUDED: { label: "Không cộng trùng nhóm", color: "orange" },
};

const CRITERION_CODE_LABELS: Record<string, string> = {
  POOR_HOUSEHOLD: "Gia đình thuộc diện hộ nghèo",
  NEAR_POOR_HOUSEHOLD: "Gia đình thuộc diện hộ cận nghèo",
  ORPHAN_BOTH: "Mồ côi cả cha lẫn mẹ",
  ORPHAN_ONE: "Mồ côi cha hoặc mẹ",
  ORPHANED: "Học sinh mồ côi",
  DISABILITY: "Học sinh khuyết tật",
  SPECIALLY_DIFFICULT: "Hoàn cảnh đặc biệt khó khăn",
  REMOTE_AREA: "Cư trú tại vùng khó khăn",
  SINGLE_PARENT: "Gia đình đơn thân khó khăn",
  ACADEMIC_ACHIEVEMENT: "Thành tích học tập vượt khó",
};

const DOCUMENT_LABEL_MAP: Record<string, string> = {
  ID_CARD: "Căn cước công dân",
  CITIZEN_ID: "Căn cước công dân",
  CCCD_STUDENT: "CCCD / Định danh học sinh",
  CCCD_GUARDIAN: "CCCD / Định danh người giám hộ",
  BIRTH_CERTIFICATE: "Giấy khai sinh",
  STUDENT_CARD: "Thẻ học sinh",
  POVERTY_CERTIFICATE: "Giấy chứng nhận hộ nghèo / cận nghèo",
  NEAR_POOR_CERTIFICATE: "Giấy chứng nhận hộ cận nghèo",
  HOUSEHOLD_REGISTRATION: "Sổ hộ khẩu / Xác nhận cư trú",
  RESIDENCE_CONFIRMATION: "Xác nhận cư trú",
  TRANSCRIPT: "Học bạ / Bảng điểm",
  ACADEMIC_TRANSCRIPT: "Học bạ / Bảng điểm",
  GRADE_TRANSCRIPT: "Bảng điểm",
  HARDSHIP_CERTIFICATE: "Giấy xác nhận hoàn cảnh khó khăn",
  ORPHAN_CERTIFICATE: "Giấy xác nhận mồ côi",
  DISABILITY_CERTIFICATE: "Giấy xác nhận khuyết tật",
  ACADEMIC_ACHIEVEMENT: "Giấy khen / Chứng nhận giải thưởng",
  GUARDIAN_CONSENT: "Cam kết phụ huynh / người giám hộ",
  PARENTAL_CONSENT: "Cam kết phụ huynh",
  APPLICATION_FORM: "Đơn xin học bổng",
  INCOME_CERTIFICATE: "Giấy xác nhận thu nhập",
  LOCAL_CONFIRMATION: "Xác nhận địa phương",
  SCHOOL_CONFIRMATION: "Xác nhận của nhà trường",
  SCHOLARSHIP_PROOF: "Tài liệu minh chứng học bổng",
  PAPER_DOSSIER: "Hồ sơ giấy",
  OTHER: "Tài liệu khác",
};

const DOC_REVIEW_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Chờ kiểm tra", color: "gold" },
  VERIFIED: { label: "Đã kiểm tra", color: "green" },
  APPROVED: { label: "Hợp lệ", color: "green" },
  REJECTED: { label: "Không hợp lệ", color: "red" },
};

const PAPER_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  RECEIVED: { label: "Đã tiếp nhận", color: "blue" },
  IN_RECONCILIATION: { label: "Đang đối chiếu", color: "processing" },
  DISCREPANCY: { label: "Có sai lệch", color: "warning" },
  RECONCILED: { label: "Đã đối chiếu khớp", color: "green" },
  REJECTED: { label: "Từ chối", color: "red" },
  CANCELLED: { label: "Đã hủy", color: "default" },
};

const PAPER_ITEM_STATUS_LABELS: Record<string, string> = {
  MATCHED: "Khớp hồ sơ",
  MISSING: "Thiếu bản giấy",
  MISMATCH: "Không khớp thông tin",
  DAMAGED: "Hư hỏng / Rách",
  NOT_APPLICABLE: "Không áp dụng",
};

const DELIVERY_METHOD_LABELS: Record<string, string> = {
  POSTAL_MAIL: "Bưu điện",
  COURIER: "Chuyển phát nhanh",
  IN_PERSON_DROP_OFF: "Nộp trực tiếp",
};

const ORG_TYPE_LABELS: Record<string, string> = {
  LOCAL_AUTHORITY: "Chính quyền / UBND địa phương",
  SCHOOL: "Nhà trường / Cơ sở giáo dục",
  EDUCATION_ASSOCIATION: "Hội Khuyến học",
  STUDENT_AFFAIRS: "Phòng Công tác học sinh - sinh viên",
  CHARITY: "Tổ chức từ thiện / Quỹ xã hội",
  SOCIAL_ORGANIZATION: "Đoàn thể / Tổ chức xã hội",
  OTHER: "Đơn vị khác",
};

const ORG_MEMBER_ROLE_LABELS: Record<string, string> = {
  MANAGER: "Quản lý đơn vị",
  STAFF: "Nhân sự xác minh",
};

const ASSIGNMENT_METHOD_LABELS: Record<string, string> = {
  AUTO_LOCATION: "Phân công theo địa bàn",
  AUTO_SCHOOL: "Phân công theo trường học",
  MANUAL: "Phân công thủ công",
  BULK_SELECTION: "Phân công theo danh sách",
  BULK_BY_LOCATION: "Phân công theo địa bàn",
  BULK_BY_SCOPE: "Phân công theo phạm vi",
  BATCH_ASSIGNMENT: "Phân công theo lô",
  AUTO: "Phân công tự động",
  REASSIGN: "Điều chuyển đơn vị",
};

const DISCREPANCY_FIELD_LABELS: Record<string, string> = {
  fullName: "Họ và tên học sinh",
  dob: "Ngày sinh",
  schoolName: "Trường học",
  gradeLevel: "Khối lớp",
  className: "Lớp",
  residenceProvinceName: "Tỉnh / Thành phố",
  residenceWardName: "Phường / Xã",
  residenceAddressDetail: "Địa chỉ cư trú",
  guardianName: "Người giám hộ",
  phone: "Số điện thoại",
};

function formatDateTime(value?: string | null, format = "DD/MM/YYYY HH:mm"): string | null {
  if (!value) return null;
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.format(format) : null;
}

function maskCccd(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (trimmed.includes("*")) return trimmed;
  if (trimmed.length <= 4) return `****${trimmed}`;
  return `********${trimmed.slice(-4)}`;
}

function resolveDocumentDisplayLabel(
  title?: string | null,
  checklistItemCode?: string | null,
  documentType?: string | null,
): string {
  const candidates = [title, checklistItemCode, documentType];
  for (const item of candidates) {
    if (!item) continue;
    const key = String(item).trim().toUpperCase();
    if (DOCUMENT_LABEL_MAP[key]) return DOCUMENT_LABEL_MAP[key];
    if (!/^[A-Z0-9_]+$/.test(String(item).trim())) return String(item).trim();
  }
  return "Tài liệu minh chứng";
}

function resolveCriterionLabel(code?: string | null, fallback?: string | null): string {
  if (fallback && !/^[A-Z0-9_]+$/.test(fallback.trim())) return humanizePriorityText(fallback.trim());
  const key = String(code || fallback || "").trim().toUpperCase();
  return humanizePriorityText(CRITERION_CODE_LABELS[key] || HARDSHIP_LABELS[key] || fallback || "Tiêu chí ưu tiên");
}

function humanizeReasonText(reason?: string | null): string | null {
  if (!reason) return null;
  const text = humanizePriorityText(reason);
  return text || null;
}

function formatResidenceAddress(app: ScholarshipApplication): string | null {
  const verified = app.verificationReport?.verifiedProfile;
  const info = app.applicantInfo;
  const parts = [
    verified?.residenceAddressDetail || info?.permanentAddress,
    verified?.residenceWardName || info?.residenceWardName || info?.permanentCommune,
    verified?.residenceWardName ? null : info?.permanentDistrict,
    verified?.residenceProvinceName || info?.residenceProvinceName || info?.permanentProvince,
  ].filter((part): part is string => Boolean(part && String(part).trim()));

  return parts.length > 0 ? Array.from(new Set(parts)).join(", ") : null;
}

interface ScoreRow {
  key: string;
  criterionLabel: string;
  configuredPoints: number;
  awardedPoints: number;
  statusKey: string;
  reason?: string | null;
}

function OverviewTab({
  app,
  studentName,
  residenceAddress,
  displaySchoolName,
  displayGradeKey,
  displayClassName,
  priorityScore,
  conclusionMeta,
  orgName,
  realAwardAmount,
  isAcceptedOrVerified,
}: {
  app: ScholarshipApplication;
  studentName: string;
  residenceAddress: string | null;
  displaySchoolName: string | null;
  displayGradeKey: string | null;
  displayClassName: string | null;
  priorityScore: number | null;
  conclusionMeta: { label: string; color: string } | null;
  orgName: string | null;
  realAwardAmount: number;
  isAcceptedOrVerified: boolean;
}) {
  const report = app.verificationReport;
  const verifiedProfile = report?.verifiedProfile;
  const verifiedGuardian = report?.verifiedGuardian;
  const verifiedSchool = report?.verifiedSchoolInfo;
  const info = app.applicantInfo;
  const guardian = app.guardianInfo;
  const school = app.schoolInfo;

  const dobDisplay = formatDateTime(
    verifiedProfile?.dob || info?.dob || app.student?.dateOfBirth,
    "DD/MM/YYYY",
  );
  const phoneDisplay =
    verifiedProfile?.useGuardianPhone
      ? verifiedGuardian?.phone || verifiedProfile?.phone || null
      : verifiedProfile?.phone || info?.phone || app.student?.phoneNumber || null;
  const emailDisplay = info?.email || app.student?.email || null;
  const idTypeLabel = verifiedProfile?.idType
    ? ID_TYPE_LABELS[verifiedProfile.idType.toUpperCase()] || verifiedProfile.idType
    : null;
  const cccdDisplay = verifiedProfile?.idNumberMasked || maskCccd(app.studentCccd);
  const genderDisplay = verifiedProfile?.gender
    ? GENDER_LABELS[verifiedProfile.gender.toUpperCase()] || verifiedProfile.gender
    : null;
  const isOrgBased = app.verificationWorkflow !== "LEGACY_DIRECT";
  const submissionLabel = !isOrgBased && app.submissionMode
    ? SUBMISSION_MODE_LABELS[app.submissionMode] || app.submissionMode
    : null;

  const guardianName = verifiedGuardian?.fullName || guardian?.fullName || null;
  const guardianRelationshipKey = verifiedGuardian?.relationship || guardian?.relationship || null;
  const guardianRelationship = guardianRelationshipKey
    ? GUARDIAN_RELATIONSHIP_LABELS[guardianRelationshipKey.toUpperCase()] || guardianRelationshipKey
    : null;
  const guardianPhone = verifiedGuardian?.phone || guardian?.phone || null;
  const guardianCccd = verifiedGuardian?.idNumberMasked || maskCccd(guardian?.cccd || guardian?.nationalIdLast4);

  const classGradeText = [
    formatGradeLevelVN(displayGradeKey) !== "—" ? formatGradeLevelVN(displayGradeKey) : null,
    displayClassName ? `Lớp ${displayClassName}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const currentAssignment = app.currentAssignment;
  const hasSubmitted = Boolean(app.submittedAt);
  const hasAssignment = Boolean(currentAssignment);
  const hasSubmittedReport = Boolean(
    report?.submittedToAdminAt ||
      report?.approvedAt ||
      isAcceptedOrVerified ||
      report?.verificationStatus === "MANAGER_APPROVED",
  );
  const isFinalApprovedOrDisbursed =
    app.status === "APPROVED" ||
    app.disbursementStatus === "SUCCESS" ||
    Boolean(app.scholarship);

  const stepsItems = [
    {
      title: "Học sinh nộp hồ sơ",
      description: formatDateTime(app.submittedAt) || "Đã ghi nhận hồ sơ",
      status: (hasSubmitted ? "finish" : "process") as "finish" | "process" | "wait" | "error",
    },
    {
      title: "Phân công đơn vị xác minh",
      description: orgName
        ? `${orgName}${currentAssignment?.assignedAt ? ` (${formatDateTime(currentAssignment.assignedAt, "DD/MM/YYYY")})` : ""}`
        : "Chưa phân công",
      status: (hasAssignment ? "finish" : app.status === "REJECTED" ? "error" : "process") as
        | "finish"
        | "process"
        | "wait"
        | "error",
    },
    {
      title: "Xác minh thực tế & lập biên bản",
      description: report?.submittedToAdminAt
        ? `Đã hoàn thành (${formatDateTime(report.submittedToAdminAt, "DD/MM/YYYY")})`
        : isAcceptedOrVerified || report?.approvedAt
          ? "Đã hoàn thành xác minh"
          : hasAssignment
            ? "Đơn vị đang thực hiện"
            : "Chờ tiếp nhận",
      status: (hasSubmittedReport ? "finish" : hasAssignment ? "process" : "wait") as
        | "finish"
        | "process"
        | "wait"
        | "error",
    },
    {
      title: "Admin duyệt kết quả xác minh",
      description: isAcceptedOrVerified
        ? `${conclusionMeta?.label || "Đã chấp nhận"}${priorityScore !== null ? ` · ${priorityScore} điểm` : ""}`
        : report?.handoverStatus === "SUBMITTED_TO_ADMIN" || report?.handoverStatus === "ADMIN_REVIEWING"
          ? "Chờ Admin duyệt"
          : report?.handoverStatus === "ADMIN_REVISION_REQUIRED"
            ? "Đã trả về đơn vị chỉnh sửa"
            : "Chờ bàn giao",
      status: (isAcceptedOrVerified
        ? "finish"
        : report?.handoverStatus === "SUBMITTED_TO_ADMIN" || report?.handoverStatus === "ADMIN_REVIEWING"
          ? "process"
          : report?.handoverStatus === "ADMIN_REVISION_REQUIRED"
            ? "error"
            : "wait") as "finish" | "process" | "wait" | "error",
    },
    {
      title: "Xét chọn & cấp học bổng",
      description: isFinalApprovedOrDisbursed
        ? `${formatVND(realAwardAmount)}${app.scholarship?.code ? ` · Mã ${app.scholarship.code}` : ""}`
        : app.selectionStatus && SELECTION_STATUS_LABELS[app.selectionStatus]
          ? SELECTION_STATUS_LABELS[app.selectionStatus].label
          : "Thực hiện ở màn hình xét chọn chiến dịch",
      status: (isFinalApprovedOrDisbursed
        ? "finish"
        : app.selectionStatus === "SELECTED" || isAcceptedOrVerified
          ? "process"
          : "wait") as "finish" | "process" | "wait" | "error",
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Học sinh */}
        <Card
          size="small"
          className="rounded-xl border-[#D6E5E2]"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-semibold">
              <UserOutlined className="text-[#0F766E]" /> Thông tin học sinh
            </span>
          }
        >
          <Descriptions column={1} size="small" bordered labelStyle={{ width: 150, background: "#F8FAFA" }}>
            <Descriptions.Item label="Họ và tên">
              <span className="font-semibold text-[#163B40]">{studentName}</span>
            </Descriptions.Item>
            {dobDisplay && <Descriptions.Item label="Ngày sinh">{dobDisplay}</Descriptions.Item>}
            {genderDisplay && <Descriptions.Item label="Giới tính">{genderDisplay}</Descriptions.Item>}
            {phoneDisplay && (
              <Descriptions.Item label="Số điện thoại">
                {phoneDisplay}
                {verifiedProfile?.useGuardianPhone ? " (SĐT người giám hộ)" : ""}
              </Descriptions.Item>
            )}
            {emailDisplay && <Descriptions.Item label="Email">{emailDisplay}</Descriptions.Item>}
            {idTypeLabel && <Descriptions.Item label="Loại giấy tờ">{idTypeLabel}</Descriptions.Item>}
            {cccdDisplay && <Descriptions.Item label="Số giấy tờ định danh">{cccdDisplay}</Descriptions.Item>}
            {submissionLabel && <Descriptions.Item label="Hình thức nộp">{submissionLabel}</Descriptions.Item>}
            {app.publicConsent && (
              <Descriptions.Item label="Công khai danh tính">
                <Tag color={app.publicConsent.consented ? "green" : "default"}>
                  {app.publicConsent.consented ? "Đồng ý công khai tên" : "Ẩn danh khi công khai"}
                </Tag>
              </Descriptions.Item>
            )}
          </Descriptions>
          {app.statement && (
            <div className="mt-4 rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3.5">
              <div className="text-xs font-semibold text-[#475569] mb-1">Chia sẻ hoàn cảnh của học sinh</div>
              <p className="text-sm text-[#1E293B] leading-relaxed m-0 whitespace-pre-line">{app.statement}</p>
            </div>
          )}
        </Card>

        {/* Trường học & Địa chỉ */}
        <Card
          size="small"
          className="rounded-xl border-[#D6E5E2]"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-semibold">
              <BankOutlined className="text-[#0F766E]" /> Trường học & Địa chỉ cư trú
            </span>
          }
        >
          <Descriptions column={1} size="small" bordered labelStyle={{ width: 155, background: "#F8FAFA" }}>
            <Descriptions.Item label="Trường học">
              {displaySchoolName ? (
                <span className="font-medium text-[#163B40]">{displaySchoolName}</span>
              ) : (
                <span className="text-slate-400">Chưa cập nhật</span>
              )}
            </Descriptions.Item>
            {classGradeText && <Descriptions.Item label="Khối / Lớp">{classGradeText}</Descriptions.Item>}
            {(verifiedSchool?.academicYear || school?.academicYear) && (
              <Descriptions.Item label="Năm học">
                {verifiedSchool?.academicYear || school?.academicYear}
              </Descriptions.Item>
            )}
            {(verifiedSchool?.studentCode || school?.studentCode) && (
              <Descriptions.Item label="Mã học sinh">
                {verifiedSchool?.studentCode || school?.studentCode}
              </Descriptions.Item>
            )}
            {(verifiedSchool?.homeroomTeacher || school?.homeroomTeacherName) && (
              <Descriptions.Item label="Giáo viên chủ nhiệm">
                {verifiedSchool?.homeroomTeacher || school?.homeroomTeacherName}
              </Descriptions.Item>
            )}
            {verifiedSchool?.academicPerformance && (
              <Descriptions.Item label="Học lực">
                {ACADEMIC_PERFORMANCE_LABELS[String(verifiedSchool.academicPerformance).toUpperCase()] || verifiedSchool.academicPerformance}
              </Descriptions.Item>
            )}
            {verifiedSchool?.conduct && (
              <Descriptions.Item label="Hạnh kiểm">
                {CONDUCT_LABELS[String(verifiedSchool.conduct).toUpperCase()] || verifiedSchool.conduct}
              </Descriptions.Item>
            )}
            {verifiedSchool?.achievements && (
              <Descriptions.Item label="Thành tích nổi bật">{verifiedSchool.achievements}</Descriptions.Item>
            )}
            <Descriptions.Item label="Địa chỉ cư trú">
              {residenceAddress || <span className="text-slate-400">Chưa cập nhật</span>}
            </Descriptions.Item>
          </Descriptions>
        </Card>

        {/* Người giám hộ */}
        <Card
          size="small"
          className="rounded-xl border-[#D6E5E2]"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-semibold">
              <TeamOutlined className="text-[#0F766E]" /> Người giám hộ / Phụ huynh
            </span>
          }
        >
          {guardianName || guardianPhone ? (
            <Descriptions column={1} size="small" bordered labelStyle={{ width: 150, background: "#F8FAFA" }}>
              {guardianName && <Descriptions.Item label="Họ và tên">{guardianName}</Descriptions.Item>}
              {guardianRelationship && <Descriptions.Item label="Quan hệ">{guardianRelationship}</Descriptions.Item>}
              {guardianPhone && <Descriptions.Item label="Số điện thoại">{guardianPhone}</Descriptions.Item>}
              {guardian?.occupation && <Descriptions.Item label="Nghề nghiệp">{guardian.occupation}</Descriptions.Item>}
              {guardianCccd && <Descriptions.Item label="Số CCCD">{guardianCccd}</Descriptions.Item>}
              {guardian?.address && <Descriptions.Item label="Địa chỉ liên hệ">{guardian.address}</Descriptions.Item>}
              {verifiedGuardian?.notes && (
                <Descriptions.Item label="Ghi chú xác minh">{verifiedGuardian.notes}</Descriptions.Item>
              )}
            </Descriptions>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không yêu cầu hoặc chưa có thông tin người giám hộ" />
          )}
        </Card>

        {/* Tiến trình xử lý */}
        <Card
          size="small"
          className="rounded-xl border-[#D6E5E2]"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-semibold">
              <CheckCircleOutlined className="text-[#0F766E]" /> Tiến trình xử lý hồ sơ
            </span>
          }
        >
          <Steps direction="vertical" size="small" items={stepsItems} />
          {app.reviewNote && (
            <Alert
              type="info"
              showIcon
              className="mt-3 rounded-xl"
              title={`Ghi chú duyệt hồ sơ: ${app.reviewNote}`}
            />
          )}
        </Card>
      </div>
    </div>
  );
}

function VerificationResultTab({
  app,
  report,
  priorityScore,
  conclusionMeta,
  orgName,
}: {
  app: ScholarshipApplication;
  report: ApplicationVerificationReportSummary | null | undefined;
  priorityScore: number | null;
  conclusionMeta: { label: string; color: string } | null;
  orgName: string | null;
}) {
  const verifiedHardships = report?.verifiedHardshipCategories || [];
  const declaredHardships = app.hardshipCategories || app.applicantInfo?.hardshipCategories || [];
  const discrepancies = report?.verifiedProfile?.discrepancies || [];

  const scoreRows: ScoreRow[] = useMemo(() => {
    if (report?.priorityAssessment?.scoreBreakdown?.length) {
      return report.priorityAssessment.scoreBreakdown.map((item, idx) => ({
        key: `${item.criterionCode || idx}`,
        criterionLabel: resolveCriterionLabel(item.criterionCode, item.label),
        configuredPoints: Number(item.configuredPoints ?? 0),
        awardedPoints: Number(item.awardedPoints ?? 0),
        statusKey: String(item.verificationStatus || "UNVERIFIED").toUpperCase(),
        reason: item.reason,
      }));
    }
    if (app.screeningResult?.priorityCriteria?.length) {
      return app.screeningResult.priorityCriteria.map((item, idx) => ({
        key: `${item.code || idx}`,
        criterionLabel: resolveCriterionLabel(item.code, item.label),
        configuredPoints: Number(item.points ?? 0),
        awardedPoints: Number(item.points ?? 0),
        statusKey: "VERIFIED",
        reason: null,
      }));
    }
    return [];
  }, [app.screeningResult, report]);

  const scoreColumns: ColumnsType<ScoreRow> = [
    {
      title: "Tiêu chí ưu tiên",
      dataIndex: "criterionLabel",
      key: "criterionLabel",
      render: (value: string) => <span className="font-medium text-[#163B40]">{value}</span>,
    },
    {
      title: "Điểm tối đa",
      dataIndex: "configuredPoints",
      key: "configuredPoints",
      width: 115,
      align: "center",
      render: (val: number) => `${val} điểm`,
    },
    {
      title: "Điểm được cộng",
      dataIndex: "awardedPoints",
      key: "awardedPoints",
      width: 130,
      align: "center",
      render: (val: number) => (
        <span className={val > 0 ? "font-bold text-[#0F766E]" : "text-slate-400"}>{val} điểm</span>
      ),
    },
    {
      title: "Kết quả xác minh",
      dataIndex: "statusKey",
      key: "statusKey",
      width: 185,
      render: (statusKey: string) => {
        const meta = SCORE_ITEM_STATUS_LABELS[statusKey] || { label: "Đã ghi nhận", color: "default" };
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: "Ghi chú",
      dataIndex: "reason",
      key: "reason",
      render: (reason?: string | null) => {
        const displayReason = humanizeReasonText(reason);
        return displayReason ? (
          <span className="text-xs text-slate-600">{displayReason}</span>
        ) : (
          <span className="text-slate-400">—</span>
        );
      },
    },
  ];

  if (!report && !app.verifierResult && !app.screeningResult) {
    return (
      <div className="space-y-4">
        <Card size="small" className="rounded-xl border-[#D6E5E2]">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Đơn vị xác minh chưa cập nhật biên bản kiểm tra thực tế"
          />
          {declaredHardships.length > 0 && (
            <div className="mt-4 pt-4 border-t border-[#EDF3F2]">
              <div className="text-xs font-semibold text-[#475569] mb-2">Hoàn cảnh học sinh kê khai ban đầu</div>
              <div className="flex flex-wrap gap-2">
                {declaredHardships.map((code) => (
                  <Tag key={code} color="teal">
                    {HARDSHIP_LABELS[code] || code}
                  </Tag>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    );
  }

  const verStatusMeta = report?.verificationStatus
    ? VERIFICATION_STATUS_LABELS[report.verificationStatus]
    : null;
  const handoverMeta = report?.handoverStatus
    ? HANDOVER_STATUS_LABELS[report.handoverStatus]
    : null;

  return (
    <div className="space-y-5">
      {/* Kết luận & Ghi chú xác minh */}
      <Card
        size="small"
        className="rounded-xl border-[#D6E5E2]"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-semibold">
            <SafetyCertificateOutlined className="text-[#0F766E]" /> Kết luận xác minh
          </span>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3">
            <div className="text-xs text-[#64748B]">Kết luận xác minh</div>
            <div className="mt-1">
              {conclusionMeta ? (
                <Tag color={conclusionMeta.color} className="font-semibold m-0">
                  {conclusionMeta.label}
                </Tag>
              ) : (
                <span className="text-sm text-slate-500">Chưa có kết luận</span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3">
            <div className="text-xs text-[#64748B]">Tổng điểm ưu tiên</div>
            <div className="text-lg font-bold text-[#0F766E] mt-0.5">
              {priorityScore !== null ? `${priorityScore} điểm` : "Chưa chấm"}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3">
            <div className="text-xs text-[#64748B]">Trạng thái biên bản</div>
            <div className="mt-1">
              {verStatusMeta ? (
                <Tag color={verStatusMeta.color} className="m-0">
                  {verStatusMeta.label}
                </Tag>
              ) : (
                <span className="text-sm text-slate-500">—</span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3">
            <div className="text-xs text-[#64748B]">Nghiệm thu bàn giao</div>
            <div className="mt-1">
              {handoverMeta ? (
                <Tag color={handoverMeta.color} className="m-0">
                  {handoverMeta.label}
                </Tag>
              ) : (
                <span className="text-sm text-slate-500">—</span>
              )}
            </div>
          </div>
        </div>

        {(report?.conclusionReason ||
          report?.familyCircumstancesDetail ||
          report?.academicEffortDetail ||
          report?.supportNeedDetail ||
          report?.verifierNotes ||
          app.verifierResult?.notes) && (
          <Descriptions column={1} size="small" bordered labelStyle={{ width: 190, background: "#F8FAFA" }}>
            {orgName && (
              <Descriptions.Item label="Đơn vị xác minh">{orgName}</Descriptions.Item>
            )}
            {(report?.approvedBy?.fullName || report?.preparedBy?.fullName) && (
              <Descriptions.Item label="Người thực hiện & duyệt">
                {[
                  report?.preparedBy?.fullName ? `Thực hiện: ${report.preparedBy.fullName}` : null,
                  report?.approvedBy?.fullName ? `Quản lý duyệt: ${report.approvedBy.fullName}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Descriptions.Item>
            )}
            {(report?.batch?.batchCode || report?.submittedToAdminAt) && (
              <Descriptions.Item label="Thông tin bàn giao">
                {[
                  report?.batch?.batchCode ? `Đợt ${report.batch.batchCode}` : null,
                  formatDateTime(report?.submittedToAdminAt) ? `Gửi lúc ${formatDateTime(report?.submittedToAdminAt)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Descriptions.Item>
            )}
            {report?.conclusionReason && (
              <Descriptions.Item label="Cơ sở kết luận">{report.conclusionReason}</Descriptions.Item>
            )}
            {report?.familyCircumstancesDetail && (
              <Descriptions.Item label="Hoàn cảnh gia đình">{report.familyCircumstancesDetail}</Descriptions.Item>
            )}
            {report?.academicEffortDetail && (
              <Descriptions.Item label="Nỗ lực học tập">{report.academicEffortDetail}</Descriptions.Item>
            )}
            {report?.supportNeedDetail && (
              <Descriptions.Item label="Nhu cầu hỗ trợ">{report.supportNeedDetail}</Descriptions.Item>
            )}
            {(() => {
              const rawNote = report?.verifierNotes || app.verifierResult?.notes;
              const cleaned =
                rawNote && String(rawNote).trim() && String(rawNote).trim().toLowerCase() !== "null"
                  ? String(rawNote).trim()
                  : null;
              return cleaned ? (
                <Descriptions.Item label="Ghi chú nhân sự xác minh">{cleaned}</Descriptions.Item>
              ) : null;
            })()}
            {report?.adminRevisionReason && (
              <Descriptions.Item label="Yêu cầu chỉnh sửa trước đây">
                {report.adminRevisionReason}
              </Descriptions.Item>
            )}
          </Descriptions>
        )}

        {discrepancies.length > 0 && (
          <div className="mt-4">
            <Alert
              type="warning"
              showIcon
              className="rounded-xl"
              title={`Ghi nhận ${discrepancies.length} điểm điều chỉnh thông tin khi xác minh thực tế`}
              description={
                <ul className="m-0 pl-4 text-xs space-y-1">
                  {discrepancies.map((item, idx) => (
                    <li key={`${item.field}-${idx}`}>
                      <strong>{DISCREPANCY_FIELD_LABELS[item.field] || item.field}</strong>: Kê khai{" "}
                      <span className="line-through text-slate-500">{String(item.originalValue || "—")}</span> → Xác minh{" "}
                      <span className="font-semibold text-[#163B40]">{String(item.verifiedValue || "—")}</span>
                      {item.reason ? ` (${item.reason})` : ""}
                    </li>
                  ))}
                </ul>
              }
            />
          </div>
        )}
      </Card>

      {/* Hoàn cảnh đã xác minh */}
      <Card
        size="small"
        className="rounded-xl border-[#D6E5E2]"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-semibold">
            <FileDoneOutlined className="text-[#0F766E]" /> Hoàn cảnh đã xác minh
          </span>
        }
      >
        {verifiedHardships.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {verifiedHardships.map((item, idx) => {
              const key = String(item.categoryKey || "").toUpperCase();
              const label = HARDSHIP_LABELS[key] || item.categoryKey;
              const statusMeta = HARDSHIP_STATUS_LABELS[String(item.status || "").toUpperCase()] || {
                label: "Đã ghi nhận",
                color: "default",
              };
              return (
                <div
                  key={`${key}-${idx}`}
                  className="rounded-xl border border-[#E6EFEA] bg-[#F8FAFA] p-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#163B40]">{label}</div>
                    {item.notes && <div className="text-xs text-[#64748B] mt-1">{item.notes}</div>}
                    {formatDateTime(item.verifiedAt, "DD/MM/YYYY") && (
                      <div className="text-[11px] text-[#64748B] mt-1">
                        Xác minh ngày {formatDateTime(item.verifiedAt, "DD/MM/YYYY")}
                      </div>
                    )}
                  </div>
                  <Tag color={statusMeta.color} className="shrink-0 m-0">
                    {statusMeta.label}
                  </Tag>
                </div>
              );
            })}
          </div>
        ) : declaredHardships.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {declaredHardships.map((code) => (
              <Tag key={code} color="cyan">
                {HARDSHIP_LABELS[String(code).toUpperCase()] || code}
              </Tag>
            ))}
          </div>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không ghi nhận nhóm hoàn cảnh đặc biệt" />
        )}
      </Card>

      {/* Bảng chấm điểm ưu tiên */}
      <Card
        size="small"
        className="rounded-xl border-[#D6E5E2]"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-semibold">
            <AuditOutlined className="text-[#0F766E]" /> Bảng chấm điểm ưu tiên
          </span>
        }
        extra={
          priorityScore !== null && (
            <span className="text-sm font-bold text-[#0F766E]">Tổng cộng: {priorityScore} điểm</span>
          )
        }
      >
        {scoreRows.length > 0 ? (
          <Table
            rowKey="key"
            size="small"
            pagination={false}
            columns={scoreColumns}
            dataSource={scoreRows}
            scroll={{ x: 680 }}
          />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có dữ liệu bảng điểm ưu tiên" />
        )}
      </Card>

      {(report?.verificationSessions?.length ?? 0) > 0 && (
        <Card
          size="small"
          className="rounded-xl border-[#D6E5E2]"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-semibold">
              <FileDoneOutlined className="text-[#0F766E]" /> Biên bản xác minh thực tế ({report?.verificationSessions?.length})
            </span>
          }
        >
          <div className="space-y-2.5">
            {(report?.verificationSessions || []).map((ses, idx) => (
              <div
                key={`ses-${idx}`}
                className="rounded-xl border border-[#E6EFEA] bg-[#F8FAFA] p-3 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#163B40]">
                    {VERIFICATION_SESSION_METHOD_LABELS[String(ses.method || "").toUpperCase()] ||
                      ses.method ||
                      "Xác minh thực tế"}
                  </span>
                  {formatDateTime(ses.performedAt) && (
                    <span className="text-[#64748B]">{formatDateTime(ses.performedAt)}</span>
                  )}
                </div>
                {ses.locationOrChannel && (
                  <div className="text-[#475569]">Địa điểm / Kênh: {ses.locationOrChannel}</div>
                )}
                {ses.summary && <div className="text-[#1E293B]">{ses.summary}</div>}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function EvidenceTab({
  app,
  isAcceptedOrVerified,
  onReviewDoc,
  onOpenReconcile,
  onOpenLinkReceipt,
  onOpenIntakePaper,
}: {
  app: ScholarshipApplication;
  isAcceptedOrVerified: boolean;
  onReviewDoc: (documentId: string, status: "APPROVED" | "REJECTED") => void;
  onOpenReconcile: (receipt: PaperDossierReceipt) => void;
  onOpenLinkReceipt: (receiptId: string) => void;
  onOpenIntakePaper: () => void;
}) {
  const documents = app.documents || [];
  const paperReceipts = app.paperReceipts || [];
  const isOrgBased = app.verificationWorkflow !== "LEGACY_DIRECT";
  const showPaperSection =
    !isOrgBased &&
    (paperReceipts.length > 0 || app.submissionMode === "PAPER" || app.submissionMode === "HYBRID");

  return (
    <div className="space-y-5">
      <Card
        size="small"
        className="rounded-xl border-[#D6E5E2]"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-semibold">
            <FileTextOutlined className="text-[#0F766E]" /> Tài liệu minh chứng ({documents.length})
          </span>
        }
      >
        {documents.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Hồ sơ chưa có tài liệu đính kèm" />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {documents.map((doc: VerificationDocumentRecord, docIdx: number) => {
              const docId = doc.id || doc._id || `${docIdx}`;
              const displayName = resolveDocumentDisplayLabel(
                doc.title,
                doc.checklistItemCode,
                doc.documentType,
              );
              const categoryName =
                DOCUMENT_LABEL_MAP[String(doc.documentType || "").toUpperCase()] ||
                DOCUMENT_LABEL_MAP[String(doc.checklistItemCode || "").toUpperCase()] ||
                "Tài liệu minh chứng";
              const statusKey = String(doc.status || "PENDING").toUpperCase();
              const statusMeta = DOC_REVIEW_STATUS_LABELS[statusKey] || {
                label: "Đã nộp",
                color: "default",
              };
              const canModeratorReviewDoc =
                !isOrgBased &&
                !isAcceptedOrVerified &&
                (app.status === "SUBMITTED" || app.status === "NEED_MORE_INFORMATION") &&
                statusKey === "PENDING";

              return (
                <div
                  key={docId}
                  className="rounded-xl border border-[#D6E5E2] bg-[#FAFDFC] p-4 flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#163B40]">{displayName}</div>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <Tag color="teal" className="m-0">
                          {categoryName}
                        </Tag>
                        <Tag color={statusMeta.color} className="m-0">
                          {statusMeta.label}
                        </Tag>
                        {formatDateTime(doc.uploadedAt, "DD/MM/YYYY") && (
                          <span className="text-xs text-[#64748B]">
                            Tải lên {formatDateTime(doc.uploadedAt, "DD/MM/YYYY")}
                          </span>
                        )}
                      </div>
                    </div>
                    {canModeratorReviewDoc && doc._id && (
                      <Space size="small">
                        <Button
                          size="small"
                          type="primary"
                          onClick={() => onReviewDoc(doc._id!, "APPROVED")}
                        >
                          Hợp lệ
                        </Button>
                        <Button
                          size="small"
                          danger
                          onClick={() => onReviewDoc(doc._id!, "REJECTED")}
                        >
                          Không hợp lệ
                        </Button>
                      </Space>
                    )}
                  </div>

                  {doc.reviewNote && (
                    <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      Ghi chú kiểm tra: {doc.reviewNote}
                    </div>
                  )}

                  <div
                    className={`grid gap-3 ${
                      (doc.files || []).length <= 1 ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
                    }`}
                  >
                    {(doc.files || []).map((file, fileIdx) => (
                      <PrivateDocumentCard
                        key={`${docId}-${file.storageKey || fileIdx}`}
                        file={file}
                        title={displayName}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {showPaperSection && (
        <Card
          size="small"
          className="rounded-xl border-[#D6E5E2]"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-semibold">
              <InboxOutlined className="text-[#0F766E]" /> Biên nhận hồ sơ giấy ({paperReceipts.length})
            </span>
          }
          extra={
            !isAcceptedOrVerified && (
              <Button size="small" icon={<InboxOutlined />} onClick={onOpenIntakePaper}>
                Lập biên nhận giấy
              </Button>
            )
          }
        >
          {paperReceipts.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa ghi nhận biên nhận hồ sơ bản giấy" />
          ) : (
            <div className="space-y-3">
              {paperReceipts.map((receipt) => {
                const receiptId = receipt.id || receipt._id || receipt.receiptCode;
                const statusMeta = PAPER_STATUS_LABELS[receipt.status] || {
                  label: receipt.status,
                  color: "default",
                };
                const deliveryLabel = receipt.postalInfo?.deliveryMethod
                  ? DELIVERY_METHOD_LABELS[receipt.postalInfo.deliveryMethod] || receipt.postalInfo.deliveryMethod
                  : null;

                return (
                  <div key={receiptId} className="rounded-xl border border-[#D6E5E2] p-4 bg-white space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#163B40]">Biên nhận {receipt.receiptCode}</span>
                        <Tag color={statusMeta.color}>{statusMeta.label}</Tag>
                        {deliveryLabel && <Tag>{deliveryLabel}</Tag>}
                      </div>
                      {!isAcceptedOrVerified && (receipt.id || receipt._id) && (
                        <Space size="small">
                          <Button
                            size="small"
                            onClick={() => onOpenReconcile(receipt)}
                          >
                            Đối chiếu hồ sơ giấy
                          </Button>
                          {!receipt.applicationId && (
                            <Button
                              size="small"
                              onClick={() => onOpenLinkReceipt((receipt.id || receipt._id)!)}
                            >
                              Liên kết hồ sơ
                            </Button>
                          )}
                        </Space>
                      )}
                    </div>

                    <div className="text-xs text-[#64748B] flex flex-wrap gap-4">
                      {receipt.postalInfo?.senderName && <span>Người gửi: {receipt.postalInfo.senderName}</span>}
                      {receipt.postalInfo?.carrierName && <span>Đơn vị vận chuyển: {receipt.postalInfo.carrierName}</span>}
                      {receipt.postalInfo?.trackingNumber && <span>Mã vận đơn: {receipt.postalInfo.trackingNumber}</span>}
                      {formatDateTime(receipt.receivedAt) && (
                        <span>Tiếp nhận lúc: {formatDateTime(receipt.receivedAt)}</span>
                      )}
                    </div>

                    {receipt.reconciledItems && receipt.reconciledItems.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                        {receipt.reconciledItems.map((item, idx) => (
                          <div
                            key={`${receiptId}-${item.checklistItemCode}-${idx}`}
                            className="text-xs flex items-center justify-between bg-[#F8FAFA] rounded-lg px-3 py-2"
                          >
                            <span className="font-medium text-[#163B40]">
                              {resolveDocumentDisplayLabel(item.documentTitle, item.checklistItemCode, null)}
                            </span>
                            <span className="text-[#475569]">
                              {PAPER_ITEM_STATUS_LABELS[item.itemStatus] || item.itemStatus}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

interface TimelineEvent {
  key: string;
  timeMs: number;
  timeLabel: string;
  color: "green" | "blue" | "orange" | "red" | "gray";
  title: string;
  details: string[];
}

function HistoryTab({
  app,
  realAwardAmount,
}: {
  app: ScholarshipApplication;
  realAwardAmount: number;
}) {
  const report = app.verificationReport;

  const assignments: ApplicationAssignmentInfo[] = useMemo(() => {
    const map = new Map<string, ApplicationAssignmentInfo>();
    (app.assignmentHistory || []).forEach((item) => map.set(item.id, item));
    if (app.currentAssignment) map.set(app.currentAssignment.id, app.currentAssignment);
    return Array.from(map.values());
  }, [app.assignmentHistory, app.currentAssignment]);

  const timelineItems: TimelineEvent[] = useMemo(() => {
    const events: TimelineEvent[] = [];

    if (app.submittedAt) {
      events.push({
        key: "submitted",
        timeMs: dayjs(app.submittedAt).valueOf(),
        timeLabel: formatDateTime(app.submittedAt) || "",
        color: "blue",
        title: "Học sinh nộp hồ sơ xin học bổng",
        details: [
          app.submissionMode ? `Hình thức: ${SUBMISSION_MODE_LABELS[app.submissionMode] || app.submissionMode}` : "",
        ].filter(Boolean),
      });
    }

    assignments.forEach((a) => {
      const orgLabel = a.organizationName || a.organization?.name || "Đơn vị xác minh";
      const statusLabel =
        VERIFICATION_ASSIGNMENT_STATUS_LABELS[a.status as VerificationAssignmentStatus] || a.status;
      if (a.assignedAt) {
        events.push({
          key: `assign-${a.id}`,
          timeMs: dayjs(a.assignedAt).valueOf(),
          timeLabel: formatDateTime(a.assignedAt) || "",
          color: a.status === "REVOKED" ? "red" : "blue",
          title: `Phân công đơn vị: ${orgLabel}`,
          details: [
            a.assignmentMethod
              ? `Phương thức: ${ASSIGNMENT_METHOD_LABELS[a.assignmentMethod] || a.assignmentMethod}`
              : "",
            a.assignedByEmail ? `Người phân công: ${a.assignedByEmail}` : "",
            `Trạng thái hiện tại: ${statusLabel}`,
          ].filter(Boolean),
        });
      }

      if (a.receivedAt) {
        const receiverName = a.receivedBy?.fullName || a.staffName || a.staff?.fullName;
        const receiverRole = a.receivedBy?.memberRole
          ? ORG_MEMBER_ROLE_LABELS[a.receivedBy.memberRole] || a.receivedBy.memberRole
          : null;
        events.push({
          key: `receive-${a.id}`,
          timeMs: dayjs(a.receivedAt).valueOf(),
          timeLabel: formatDateTime(a.receivedAt) || "",
          color: "green",
          title: `${orgLabel} tiếp nhận hồ sơ`,
          details: [
            receiverName
              ? `Người tiếp nhận: ${receiverName}${receiverRole ? ` (${receiverRole})` : ""}`
              : "",
            a.staff?.fullName ? `Nhân sự phụ trách: ${a.staff.fullName}` : "",
          ].filter(Boolean),
        });
      }

      if (a.revokedAt) {
        events.push({
          key: `revoke-${a.id}`,
          timeMs: dayjs(a.revokedAt).valueOf(),
          timeLabel: formatDateTime(a.revokedAt) || "",
          color: "orange",
          title: `Thu hồi / điều chuyển phân công từ ${orgLabel}`,
          details: [a.transferReason || a.revocationReason || ""].filter(Boolean),
        });
      }
    });

    if (report?.startedAt) {
      events.push({
        key: "report-started",
        timeMs: dayjs(report.startedAt).valueOf(),
        timeLabel: formatDateTime(report.startedAt) || "",
        color: "blue",
        title: "Nhân sự bắt đầu xác minh hồ sơ",
        details: [report.preparedBy?.fullName ? `Người thực hiện: ${report.preparedBy.fullName}` : ""].filter(
          Boolean,
        ),
      });
    }

    if (report?.approvedAt) {
      const approvedConc = report.approvedConclusion
        ? CONCLUSION_LABELS[report.approvedConclusion]?.label || report.approvedConclusion
        : null;
      events.push({
        key: "report-approved",
        timeMs: dayjs(report.approvedAt).valueOf(),
        timeLabel: formatDateTime(report.approvedAt) || "",
        color: "green",
        title: "Quản lý đơn vị phê duyệt kết quả xác minh",
        details: [
          report.approvedBy?.fullName ? `Quản lý duyệt: ${report.approvedBy.fullName}` : "",
          approvedConc ? `Kết luận đề xuất: ${approvedConc}` : "",
          typeof report.approvedPriorityScore === "number"
            ? `Điểm ưu tiên: ${report.approvedPriorityScore} điểm`
            : "",
        ].filter(Boolean),
      });
    }

    if (report?.submittedToAdminAt) {
      events.push({
        key: "report-handover",
        timeMs: dayjs(report.submittedToAdminAt).valueOf(),
        timeLabel: formatDateTime(report.submittedToAdminAt) || "",
        color: "blue",
        title: "Bàn giao kết quả xác minh lên Admin",
        details: [report.batch?.batchCode ? `Đợt bàn giao: ${report.batch.batchCode}` : ""].filter(Boolean),
      });
    }

    if (report?.adminRevisionRequestedAt) {
      events.push({
        key: "report-revision",
        timeMs: dayjs(report.adminRevisionRequestedAt).valueOf(),
        timeLabel: formatDateTime(report.adminRevisionRequestedAt) || "",
        color: "orange",
        title: "Admin yêu cầu đơn vị xác minh chỉnh sửa",
        details: [report.adminRevisionReason || ""].filter(Boolean),
      });
    }

    if (report?.adminAcceptedAt) {
      const acceptedConc = report.adminAcceptedConclusion
        ? CONCLUSION_LABELS[report.adminAcceptedConclusion]?.label || report.adminAcceptedConclusion
        : null;
      events.push({
        key: "report-accepted",
        timeMs: dayjs(report.adminAcceptedAt).valueOf(),
        timeLabel: formatDateTime(report.adminAcceptedAt) || "",
        color: "green",
        title: "Admin nghiệm thu kết quả xác minh",
        details: [
          acceptedConc ? `Kết luận nghiệm thu: ${acceptedConc}` : "",
          typeof report.adminAcceptedPriorityScore === "number"
            ? `Điểm ưu tiên chốt: ${report.adminAcceptedPriorityScore} điểm`
            : "",
        ].filter(Boolean),
      });
    }

    if (app.disbursedAt || app.scholarship) {
      const eventDate = app.disbursedAt || app.scholarship?.validFrom || app.reviewedAt;
      events.push({
        key: "awarded",
        timeMs: dayjs(eventDate || app.updatedAt || app.createdAt || 0).valueOf(),
        timeLabel: formatDateTime(eventDate) || "Đã cấp học bổng",
        color: "green",
        title: "Đã xét chọn & cấp học bổng cho học sinh",
        details: [
          `Giá trị học bổng: ${formatVND(realAwardAmount)}`,
          app.scholarship?.code ? `Mã thẻ học bổng: ${app.scholarship.code}` : "",
          app.scholarship?.status
            ? `Trạng thái thẻ: ${SCHOLARSHIP_STATUS_LABELS[app.scholarship.status] || app.scholarship.status}`
            : "",
        ].filter(Boolean),
      });
    } else if (app.reviewedAt && (app.status === "REJECTED" || app.status === "NEED_MORE_INFORMATION")) {
      events.push({
        key: "admin-review",
        timeMs: dayjs(app.reviewedAt).valueOf(),
        timeLabel: formatDateTime(app.reviewedAt) || "",
        color: app.status === "REJECTED" ? "red" : "orange",
        title: WORKFLOW_STATUS_LABELS[app.status] || app.status,
        details: [app.reviewNote ? `Ghi chú: ${app.reviewNote}` : ""].filter(Boolean),
      });
    }

    return events.sort((a, b) => a.timeMs - b.timeMs);
  }, [app, assignments, realAwardAmount, report]);

  return (
    <div className="space-y-5">
      {/* Lịch sử phân công đơn vị & nhân sự */}
      <Card
        size="small"
        className="rounded-xl border-[#D6E5E2]"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-semibold">
            <TeamOutlined className="text-[#0F766E]" /> Đơn vị xác minh & nhân sự xử lý ({assignments.length})
          </span>
        }
      >
        {assignments.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Hồ sơ chưa được phân công cho đơn vị xác minh" />
        ) : (
          <div className="space-y-3">
            {assignments.map((a) => {
              const statusColor =
                VERIFICATION_ASSIGNMENT_STATUS_COLORS[a.status as VerificationAssignmentStatus] || "default";
              const statusLabel =
                VERIFICATION_ASSIGNMENT_STATUS_LABELS[a.status as VerificationAssignmentStatus] || a.status;
              const orgTypeLabel = a.organizationType
                ? ORG_TYPE_LABELS[a.organizationType] || a.organizationType
                : null;
              const orgLinkId = a.organization?.id || a.organizationId;

              return (
                <div
                  key={a.id}
                  className="rounded-xl border border-[#E6EFEA] bg-[#F8FAFA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {orgLinkId ? (
                        <Link
                          to={ROUTES.ADMIN.VERIFICATION_ORGANIZATION_DETAIL.replace(":organizationId", orgLinkId)}
                          className="font-bold text-[#0F766E] hover:underline"
                        >
                          {a.organizationName || a.organization?.name || "Đơn vị xác minh"}
                        </Link>
                      ) : (
                        <span className="font-bold text-[#163B40]">
                          {a.organizationName || a.organization?.name || "Đơn vị xác minh"}
                        </span>
                      )}
                      <Tag color={statusColor} className="m-0">
                        {statusLabel}
                      </Tag>
                      {a.isCurrent && <Tag color="teal">Đang phụ trách</Tag>}
                    </div>
                    <div className="text-xs text-[#64748B] flex flex-wrap gap-x-4 gap-y-1">
                      {orgTypeLabel && <span>Loại hình: {orgTypeLabel}</span>}
                      {a.receivedBy?.fullName && (
                        <span>
                          Tiếp nhận: {a.receivedBy.fullName}
                          {a.receivedBy.memberRole
                            ? ` (${ORG_MEMBER_ROLE_LABELS[a.receivedBy.memberRole] || a.receivedBy.memberRole})`
                            : ""}
                        </span>
                      )}
                      {(a.staff?.fullName || a.staffName) && (
                        <span>Nhân sự xác minh: {a.staff?.fullName || a.staffName}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-[#64748B] sm:text-right shrink-0 space-y-0.5">
                    {formatDateTime(a.assignedAt) && <div>Giao lúc: {formatDateTime(a.assignedAt)}</div>}
                    {formatDateTime(a.receivedAt) && <div>Nhận lúc: {formatDateTime(a.receivedAt)}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Dòng thời gian chi tiết */}
      <Card
        size="small"
        className="rounded-xl border-[#D6E5E2]"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-semibold">
            <HistoryOutlined className="text-[#0F766E]" /> Nhật ký xử lý hồ sơ
          </span>
        }
      >
        {timelineItems.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có mốc thời gian xử lý" />
        ) : (
          <Timeline
            className="mt-2"
            items={timelineItems.map((evt) => ({
              key: evt.key,
              color: evt.color,
              children: (
                <div className="pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#163B40]">{evt.title}</span>
                    {evt.timeLabel && <span className="text-xs text-[#64748B]">{evt.timeLabel}</span>}
                  </div>
                  {evt.details.length > 0 && (
                    <div className="text-xs text-[#475569] mt-1 space-y-0.5">
                      {evt.details.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </div>
                  )}
                </div>
              ),
            }))}
          />
        )}
      </Card>
    </div>
  );
}

export default function ScholarshipApplicationReviewPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [isIntakePaperModalOpen, setIsIntakePaperModalOpen] = useState(false);
  const [isRequestInfoOpen, setIsRequestInfoOpen] = useState(false);
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [isPartnerRevisionOpen, setIsPartnerRevisionOpen] = useState(false);
  const [isPartnerReopenOpen, setIsPartnerReopenOpen] = useState(false);
  const [reconcileTarget, setReconcileTarget] = useState<PaperDossierReceipt | null>(null);
  const [linkReceiptId, setLinkReceiptId] = useState<string | null>(null);

  const [requestInfoForm] = Form.useForm<{ reviewNote: string }>();
  const [rejectForm] = Form.useForm<{ reviewNote: string }>();
  const [partnerRevisionForm] = Form.useForm<{ reason: string }>();
  const [partnerReopenForm] = Form.useForm<{ reason: string }>();
  const [reconcileForm] = Form.useForm<{
    status: "IN_RECONCILIATION" | "DISCREPANCY" | "RECONCILED";
    reconciliationNote?: string;
    discrepancyReason?: string;
  }>();
  const [linkForm] = Form.useForm<{ note?: string }>();

  const {
    data: app,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["scholarship-applications", "detail", applicationId || ""],
    queryFn: () => scholarshipApplicationService.adminGetApplication(applicationId!),
    enabled: Boolean(applicationId),
  });

  const invalidateAll = () => {
    invalidateAllScholarshipWorkflowCaches(queryClient);
  };

  const acceptPartnerResultMutation = useMutation({
    mutationFn: (batchItemId: string) => verificationReviewService.acceptBatchItem(batchItemId),
    onSuccess: (res) => {
      message.success(
        res?.eligibilityForRanking
          ? "Đã chấp nhận kết quả. Hồ sơ đã tự động chuyển sang danh sách xét chọn."
          : "Đã chấp nhận kết quả xác minh."
      );
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  const requestPartnerRevisionMutation = useMutation({
    mutationFn: ({ batchItemId, reason }: { batchItemId: string; reason: string }) =>
      verificationReviewService.requestRevisionItem(batchItemId, { reason }),
    onSuccess: () => {
      message.success("Đã trả hồ sơ về đơn vị xác minh để chỉnh sửa.");
      setIsPartnerRevisionOpen(false);
      partnerRevisionForm.resetFields();
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  const reopenPartnerResultMutation = useMutation({
    mutationFn: ({ reportId, reason }: { reportId: string; reason: string }) =>
      verificationReviewService.reopenVerificationResult(reportId, { reason }),
    onSuccess: () => {
      message.success("Đã mở lại kết quả và trả hồ sơ về đơn vị xác minh.");
      setIsPartnerReopenOpen(false);
      partnerReopenForm.resetFields();
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  const requestInfoMutation = useMutation({
    mutationFn: (reviewNote: string) =>
      scholarshipApplicationService.adminRequestInformation(applicationId!, reviewNote),
    onSuccess: () => {
      message.success("Đã gửi yêu cầu bổ sung hồ sơ tới học sinh");
      setIsRequestInfoOpen(false);
      requestInfoForm.resetFields();
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: (reviewNote?: string) =>
      scholarshipApplicationService.adminReject(applicationId!, { reviewNote }),
    onSuccess: () => {
      message.success("Đã cập nhật từ chối hồ sơ");
      setIsRejectOpen(false);
      rejectForm.resetFields();
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  const reviewDocumentMutation = useMutation({
    mutationFn: (vars: { documentId: string; status: "APPROVED" | "REJECTED" }) =>
      scholarshipApplicationService.adminReviewDocument(applicationId!, vars.documentId, {
        status: vars.status,
      }),
    onSuccess: () => {
      message.success("Đã cập nhật trạng thái tài liệu");
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  const reconcileMutation = useMutation({
    mutationFn: (payload: {
      receiptId: string;
      status: "IN_RECONCILIATION" | "DISCREPANCY" | "RECONCILED";
      reconciliationNote?: string;
      discrepancyReason?: string;
    }) =>
      scholarshipApplicationService.adminReconcilePaperDossier(payload.receiptId, {
        status: payload.status,
        reconciliationNote: payload.reconciliationNote,
        discrepancyReason: payload.discrepancyReason,
      }),
    onSuccess: () => {
      message.success("Đã cập nhật đối chiếu hồ sơ giấy");
      setReconcileTarget(null);
      reconcileForm.resetFields();
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  const linkReceiptMutation = useMutation({
    mutationFn: (vars: { receiptId: string; note?: string }) =>
      scholarshipApplicationService.adminLinkPaperDossier(vars.receiptId, {
        applicationId: applicationId!,
        note: vars.note,
      }),
    onSuccess: () => {
      message.success("Đã liên kết biên nhận với hồ sơ");
      setLinkReceiptId(null);
      linkForm.resetFields();
      invalidateAll();
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err)),
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Spin size="large" />
        <span className="text-sm text-[#64748B]">Đang tải chi tiết hồ sơ học bổng...</span>
      </div>
    );
  }

  if (isError || !app) {
    return (
      <Result
        status="404"
        title="Không tìm thấy hồ sơ học bổng"
        subTitle={getFriendlyErrorMessage(error, "Hồ sơ không tồn tại hoặc đã bị gỡ bỏ.")}
        extra={
          <Button type="primary" onClick={() => navigate(ROUTES.ADMIN.SCHOLARSHIP_APPLICATIONS)}>
            Quay lại danh sách hồ sơ
          </Button>
        }
      />
    );
  }

  const report = app.verificationReport;
  const isOrgBased = app.verificationWorkflow !== "LEGACY_DIRECT";
  const isFinalStatus = ["APPROVED", "REJECTED", "WITHDRAWN"].includes(app.status);
  const isAcceptedOrVerified =
    report?.handoverStatus === "ADMIN_ACCEPTED" ||
    app.status === "DOSSIER_VERIFIED" ||
    isFinalStatus;

  const currentAssignment = app.currentAssignment || null;
  const isPaperRequired =
    !isOrgBased &&
    (Boolean(app.campaign?.dossierPolicy?.allowPaperDossier) ||
      app.submissionMode === "PAPER" ||
      app.submissionMode === "HYBRID");

  // Action visibility strictly governed by workflow mode & dossier state
  const canAssignOrganization =
    isOrgBased && !isAcceptedOrVerified && !currentAssignment && app.status === "SUBMITTED";
  const canAcceptOrRevisePartner =
    isOrgBased &&
    !isAcceptedOrVerified &&
    Boolean(report?.batchItemId) &&
    (report?.handoverStatus === "SUBMITTED_TO_ADMIN" ||
      report?.handoverStatus === "ADMIN_REVIEWING");
  const canReopenPartner =
    isOrgBased &&
    report?.handoverStatus === "ADMIN_ACCEPTED" &&
    Boolean(report?.id) &&
    !isFinalStatus &&
    app.selectionStatus !== "SELECTED";
  const canIntakePaper =
    !isOrgBased &&
    isPaperRequired &&
    !isAcceptedOrVerified &&
    (app.status === "SUBMITTED" || app.status === "NEED_MORE_INFORMATION");
  const canRequestInfo =
    !isOrgBased && !isAcceptedOrVerified && app.status === "SUBMITTED";
  const canReject =
    !isOrgBased &&
    !isAcceptedOrVerified &&
    (app.status === "SUBMITTED" || app.status === "NEED_MORE_INFORMATION");
  const canGoToCampaignSelection =
    Boolean(app.campaignId) &&
    (report?.handoverStatus === "ADMIN_ACCEPTED" || app.status === "DOSSIER_VERIFIED") &&
    !isFinalStatus;

  const studentName =
    report?.verifiedProfile?.fullName ||
    app.applicantInfo?.fullName ||
    app.student?.fullName ||
    app.studentName ||
    "Học sinh";

  const displaySchoolName =
    report?.verifiedSchoolInfo?.schoolName || app.schoolInfo?.schoolName || app.student?.school || null;
  const displayGradeKey =
    report?.verifiedSchoolInfo?.gradeLevel || app.schoolInfo?.gradeLevel || app.student?.grade || null;
  const displayClassName =
    report?.verifiedSchoolInfo?.className || app.schoolInfo?.className || null;

  const schoolAndClassLabel = [
    displaySchoolName,
    formatGradeLevelVN(displayGradeKey) !== "—" ? formatGradeLevelVN(displayGradeKey) : null,
    displayClassName ? `Lớp ${displayClassName}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const campaignTitle = app.campaign?.title || app.campaignTitle || "Chiến dịch học bổng";

  const priorityScore =
    typeof report?.adminAcceptedPriorityScore === "number"
      ? report.adminAcceptedPriorityScore
      : typeof report?.approvedPriorityScore === "number"
        ? report.approvedPriorityScore
        : typeof report?.priorityAssessment?.proposedTotalScore === "number"
          ? report.priorityAssessment.proposedTotalScore
          : typeof app.screeningResult?.layer2Score === "number"
            ? app.screeningResult.layer2Score
            : null;

  const conclusionCode =
    report?.adminAcceptedConclusion || report?.approvedConclusion || report?.proposedConclusion || null;
  const conclusionMeta = conclusionCode
    ? CONCLUSION_LABELS[conclusionCode] || { label: conclusionCode, color: "default" }
    : null;

  const rawCampaignAward = app.campaign?.awardAmountPerStudent;
  const parsedCampaignAward =
    typeof rawCampaignAward === "object" && rawCampaignAward?.$numberDecimal
      ? Number(rawCampaignAward.$numberDecimal)
      : Number(rawCampaignAward || 0);
  const realAwardAmount = Number(
    app.scholarship?.allocatedAmount ?? (app.awardAmountPerStudent || parsedCampaignAward || 0),
  );
  const isScholarshipAllocated =
    Boolean(app.scholarship) || app.status === "APPROVED" || app.disbursementStatus === "SUCCESS";

  const orgName =
    currentAssignment?.organizationName || currentAssignment?.organization?.name || null;
  const orgId =
    currentAssignment?.organization?.id || currentAssignment?.organizationId || null;

  const statusDisplay = resolveAdminApplicationStatusDisplay(app);
  const appStatusLabel = statusDisplay.label;
  const appStatusColor = statusDisplay.color;

  const selectionMeta =
    app.selectionStatus && SELECTION_STATUS_LABELS[app.selectionStatus]
      ? SELECTION_STATUS_LABELS[app.selectionStatus]
      : null;
  const disbursementMeta =
    app.disbursementStatus && DISBURSEMENT_STATUS_LABELS[app.disbursementStatus]
      ? DISBURSEMENT_STATUS_LABELS[app.disbursementStatus]
      : null;

  const residenceAddress = formatResidenceAddress(app);

  return (
    <div className="space-y-5">
      <Breadcrumb
        className="text-sm"
        items={[
          {
            title: (
              <Link to={ROUTES.ADMIN.HOME} className="inline-flex items-center gap-1.5">
                <HomeOutlined /> Tổng quan
              </Link>
            ),
          },
          {
            title: <Link to={ROUTES.ADMIN.SCHOLARSHIP_APPLICATIONS}>Hồ sơ học bổng</Link>,
          },
          {
            title: (
              <span className="font-semibold text-[#0F766E]">
                {app.applicationCode || studentName}
              </span>
            ),
          },
        ]}
      />

      {/* Phần tóm tắt đầu trang nổi bật */}
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-14 h-14 shrink-0 rounded-2xl bg-[#E5F5F1] text-[#0F766E] flex items-center justify-center text-2xl">
              <FileSearchOutlined />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold text-[#163B40] m-0 leading-snug">
                  {studentName}
                </h1>
                <Tag color={appStatusColor} className="m-0 font-semibold">
                  {appStatusLabel}
                </Tag>
                {selectionMeta && selectionMeta.label !== appStatusLabel && (
                  <Tag color={selectionMeta.color} className="m-0">
                    {selectionMeta.label}
                  </Tag>
                )}
                {disbursementMeta && isScholarshipAllocated && (
                  <Tag color={disbursementMeta.color} className="m-0">
                    {disbursementMeta.label}
                  </Tag>
                )}
              </div>

              <div className="text-sm text-[#475569] flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  <strong className="text-[#163B40]">Trường & lớp:</strong>{" "}
                  {schoolAndClassLabel || "Chưa cập nhật"}
                </span>
                <span>
                  <strong className="text-[#163B40]">Chiến dịch:</strong>{" "}
                  {app.campaignId ? (
                    <Link
                      to={ROUTES.ADMIN.CAMPAIGN_DETAIL.replace(":campaignId", app.campaignId)}
                      className="text-[#0F766E] font-medium hover:underline"
                    >
                      {campaignTitle}
                    </Link>
                  ) : (
                    campaignTitle
                  )}
                </span>
                {app.applicationCode && (
                  <span className="text-xs text-[#64748B]">Mã hồ sơ: {app.applicationCode}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate(ROUTES.ADMIN.SCHOLARSHIP_APPLICATIONS)}
            >
              Quay lại danh sách
            </Button>

            {canAssignOrganization && (
              <Button
                type="primary"
                icon={<SendOutlined />}
                className="bg-[#0F766E] border-[#0F766E]"
                onClick={() => setIsBulkAssignOpen(true)}
              >
                Phân công đơn vị xác minh
              </Button>
            )}

            {canAcceptOrRevisePartner && report?.batchItemId && (
              <>
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  className="bg-[#0F766E] border-[#0F766E] font-semibold"
                  loading={acceptPartnerResultMutation.isPending}
                  onClick={() => acceptPartnerResultMutation.mutate(report.batchItemId!)}
                >
                  Chấp nhận kết quả
                </Button>
                <Button
                  danger
                  icon={<CloseCircleOutlined />}
                  onClick={() => setIsPartnerRevisionOpen(true)}
                >
                  Yêu cầu chỉnh sửa
                </Button>
              </>
            )}

            {canIntakePaper && (
              <Button icon={<InboxOutlined />} onClick={() => setIsIntakePaperModalOpen(true)}>
                Tiếp nhận hồ sơ giấy
              </Button>
            )}

            {canRequestInfo && (
              <Button
                icon={<ExclamationCircleOutlined />}
                onClick={() => setIsRequestInfoOpen(true)}
              >
                Yêu cầu bổ sung
              </Button>
            )}

            {canReject && (
              <Button
                danger
                icon={<CloseCircleOutlined />}
                onClick={() => setIsRejectOpen(true)}
              >
                Từ chối hồ sơ
              </Button>
            )}

            {canReopenPartner && (
              <Button
                icon={<RedoOutlined />}
                onClick={() => setIsPartnerReopenOpen(true)}
              >
                Mở lại kết quả
              </Button>
            )}

            {canGoToCampaignSelection && app.campaignId && (
              <Button
                type="primary"
                icon={<AuditOutlined />}
                className="bg-[#0F766E] border-[#0F766E]"
                onClick={() =>
                  navigate(ROUTES.ADMIN.CAMPAIGN_AWARDS.replace(":campaignId", app.campaignId))
                }
              >
                Đến xét chọn chiến dịch
              </Button>
            )}
          </div>
        </div>

        {/* 4 chỉ số tóm tắt chính */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#EDF3F2]">
          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3.5">
            <div className="text-xs text-[#64748B] font-medium">Tổng điểm ưu tiên</div>
            <div className="text-xl font-bold text-[#0F766E] mt-1">
              {priorityScore !== null ? `${priorityScore} điểm` : "Chưa chấm điểm"}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3.5">
            <div className="text-xs text-[#64748B] font-medium">Kết luận xác minh</div>
            <div className="mt-1.5">
              {conclusionMeta ? (
                <Tag color={conclusionMeta.color} className="m-0 text-sm font-semibold px-2.5 py-0.5">
                  {conclusionMeta.label}
                </Tag>
              ) : (
                <span className="text-sm font-medium text-slate-500">Chưa có kết luận</span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3.5">
            <div className="text-xs text-[#64748B] font-medium">
              Mức học bổng {isScholarshipAllocated ? "đã cấp" : "dự kiến"}
            </div>
            <div className="text-xl font-bold text-[#163B40] mt-1">
              {realAwardAmount > 0 ? formatVND(realAwardAmount) : "Chưa xác định"}
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFA] border border-[#E6EFEA] p-3.5">
            <div className="text-xs text-[#64748B] font-medium">Đơn vị xác minh phụ trách</div>
            <div className="mt-1 text-sm font-semibold text-[#163B40] leading-snug">
              {orgName ? (
                orgId ? (
                  <Link
                    to={ROUTES.ADMIN.VERIFICATION_ORGANIZATION_DETAIL.replace(":organizationId", orgId)}
                    className="text-[#0F766E] hover:underline"
                    title={orgName}
                  >
                    {orgName}
                  </Link>
                ) : (
                  <span title={orgName}>{orgName}</span>
                )
              ) : (
                <span className="text-slate-500 font-normal">Chưa phân công</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 4 Tab chi tiết rõ ràng */}
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-4 sm:p-6 shadow-sm">
        <Tabs
          defaultActiveKey="overview"
          items={[
            {
              key: "overview",
              label: (
                <span className="flex items-center gap-1.5">
                  <InfoCircleOutlined /> Tổng quan
                </span>
              ),
              children: (
                <OverviewTab
                  app={app}
                  studentName={studentName}
                  residenceAddress={residenceAddress}
                  displaySchoolName={displaySchoolName}
                  displayGradeKey={displayGradeKey}
                  displayClassName={displayClassName}
                  priorityScore={priorityScore}
                  conclusionMeta={conclusionMeta}
                  orgName={orgName}
                  realAwardAmount={realAwardAmount}
                  isAcceptedOrVerified={isAcceptedOrVerified}
                />
              ),
            },
            {
              key: "verification",
              label: (
                <span className="flex items-center gap-1.5">
                  <SafetyCertificateOutlined /> Kết quả xác minh
                </span>
              ),
              children: (
                <VerificationResultTab
                  app={app}
                  report={report}
                  priorityScore={priorityScore}
                  conclusionMeta={conclusionMeta}
                  orgName={orgName}
                />
              ),
            },
            {
              key: "evidence",
              label: (
                <span className="flex items-center gap-1.5">
                  <FileTextOutlined /> Minh chứng ({(app.documents || []).length})
                </span>
              ),
              children: (
                <EvidenceTab
                  app={app}
                  isAcceptedOrVerified={isAcceptedOrVerified}
                  onReviewDoc={(documentId, status) =>
                    reviewDocumentMutation.mutate({ documentId, status })
                  }
                  onOpenReconcile={(receipt) => {
                    reconcileForm.setFieldsValue({
                      status:
                        receipt.status === "RECONCILED" ||
                        receipt.status === "DISCREPANCY" ||
                        receipt.status === "IN_RECONCILIATION"
                          ? receipt.status
                          : "IN_RECONCILIATION",
                      reconciliationNote: receipt.reconciliationNote || "",
                      discrepancyReason: receipt.discrepancyReason || "",
                    });
                    setReconcileTarget(receipt);
                  }}
                  onOpenLinkReceipt={(id) => setLinkReceiptId(id)}
                  onOpenIntakePaper={() => setIsIntakePaperModalOpen(true)}
                />
              ),
            },
            {
              key: "history",
              label: (
                <span className="flex items-center gap-1.5">
                  <HistoryOutlined /> Lịch sử xử lý
                </span>
              ),
              children: <HistoryTab app={app} realAwardAmount={realAwardAmount} />,
            },
          ]}
        />
      </div>

      {/* Modal phân công đơn vị xác minh */}
      {isBulkAssignOpen && app.campaignId && (
        <BulkAssignmentModal
          open={isBulkAssignOpen}
          onClose={() => setIsBulkAssignOpen(false)}
          campaignId={app.campaignId}
          selectedApplicationIds={[app.id]}
          initialProvinceCode={app.applicantInfo?.residenceProvinceCode || undefined}
          initialProvinceName={app.applicantInfo?.residenceProvinceName || undefined}
          initialWardCode={app.applicantInfo?.residenceWardCode || undefined}
          initialWardName={app.applicantInfo?.residenceWardName || undefined}
          initialSchoolName={displaySchoolName || undefined}
          locationContextText={residenceAddress || displaySchoolName || undefined}
          onSuccess={() => {
            setIsBulkAssignOpen(false);
            refetch();
          }}
        />
      )}

      {/* Modal yêu cầu đơn vị xác minh chỉnh sửa */}
      <Modal
        open={isPartnerRevisionOpen}
        title="Yêu cầu đơn vị xác minh chỉnh sửa kết quả"
        okText="Trả về đơn vị xác minh"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
        confirmLoading={requestPartnerRevisionMutation.isPending}
        onCancel={() => setIsPartnerRevisionOpen(false)}
        onOk={() =>
          partnerRevisionForm.validateFields().then((vals) => {
            if (!report?.batchItemId) return;
            requestPartnerRevisionMutation.mutate({
              batchItemId: report.batchItemId,
              reason: vals.reason,
            });
          })
        }
      >
        <Alert
          type="info"
          showIcon
          className="mb-3 rounded-xl text-xs"
          message={`Hồ sơ sẽ được trả trực tiếp về ${orgName || "đơn vị xác minh phụ trách"} để cập nhật, không yêu cầu học sinh nộp lại hồ sơ.`}
        />
        <Form form={partnerRevisionForm} layout="vertical">
          <Form.Item
            name="reason"
            label="Lý do yêu cầu chỉnh sửa"
            rules={[
              {
                required: true,
                min: 5,
                message: "Vui lòng nhập lý do cụ thể (tối thiểu 5 ký tự)",
              },
            ]}
          >
            <TextArea
              rows={4}
              placeholder="Nêu rõ nội dung thông tin, minh chứng hoặc tiêu chí điểm cần đơn vị kiểm tra lại..."
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal mở lại kết quả đã chấp nhận */}
      <Modal
        open={isPartnerReopenOpen}
        title="Mở lại kết quả xác minh"
        okText="Xác nhận mở lại"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
        confirmLoading={reopenPartnerResultMutation.isPending}
        onCancel={() => setIsPartnerReopenOpen(false)}
        onOk={() =>
          partnerReopenForm.validateFields().then((vals) => {
            if (!report?.id) return;
            reopenPartnerResultMutation.mutate({
              reportId: report.id,
              reason: vals.reason,
            });
          })
        }
      >
        <Alert
          type="warning"
          showIcon
          className="mb-3 rounded-xl text-xs"
          message="Hồ sơ sẽ tạm rút khỏi danh sách xét chọn và trả về đơn vị xác minh để thẩm định lại."
        />
        <Form form={partnerReopenForm} layout="vertical">
          <Form.Item
            name="reason"
            label="Lý do mở lại"
            rules={[{ required: true, min: 5, message: "Vui lòng nhập lý do (tối thiểu 5 ký tự)" }]}
          >
            <TextArea rows={3} placeholder="Nhập lý do cần thẩm định lại..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal tiếp nhận hồ sơ giấy (chỉ dành cho quy trình cũ LEGACY_DIRECT) */}
      {!isOrgBased && isIntakePaperModalOpen && (
        <IntakePaperDossierModal
          open={isIntakePaperModalOpen}
          onClose={() => setIsIntakePaperModalOpen(false)}
          application={app}
          onSuccess={() => {
            setIsIntakePaperModalOpen(false);
            refetch();
          }}
        />
      )}

      {/* Modal yêu cầu bổ sung thông tin */}
      <Modal
        open={isRequestInfoOpen}
        title="Yêu cầu học sinh bổ sung thông tin"
        okText="Gửi yêu cầu"
        cancelText="Hủy"
        confirmLoading={requestInfoMutation.isPending}
        onCancel={() => setIsRequestInfoOpen(false)}
        onOk={() =>
          requestInfoForm.validateFields().then((vals) => requestInfoMutation.mutate(vals.reviewNote))
        }
      >
        <Form form={requestInfoForm} layout="vertical">
          <Form.Item
            name="reviewNote"
            label="Nội dung cần bổ sung"
            rules={[{ required: true, message: "Vui lòng nhập nội dung cần học sinh bổ sung" }]}
          >
            <TextArea rows={4} placeholder="Nêu rõ giấy tờ hoặc thông tin cần cập nhật lại..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal từ chối hồ sơ */}
      <Modal
        open={isRejectOpen}
        title="Xác nhận từ chối hồ sơ"
        okText="Xác nhận từ chối"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
        confirmLoading={rejectMutation.isPending}
        onCancel={() => setIsRejectOpen(false)}
        onOk={() =>
          rejectForm.validateFields().then((vals) => rejectMutation.mutate(vals.reviewNote))
        }
      >
        <Form form={rejectForm} layout="vertical">
          <Form.Item
            name="reviewNote"
            label="Lý do từ chối"
            rules={[{ required: true, message: "Vui lòng nhập lý do từ chối hồ sơ" }]}
          >
            <TextArea rows={4} placeholder="Nhập lý do từ chối cụ thể..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal đối chiếu biên nhận giấy */}
      <Modal
        open={Boolean(reconcileTarget)}
        title={`Đối chiếu biên nhận ${reconcileTarget?.receiptCode || ""}`}
        okText="Lưu kết quả"
        cancelText="Hủy"
        confirmLoading={reconcileMutation.isPending}
        onCancel={() => setReconcileTarget(null)}
        onOk={() =>
          reconcileForm.validateFields().then((vals) => {
            const receiptId = reconcileTarget?.id || reconcileTarget?._id;
            if (!receiptId) return;
            reconcileMutation.mutate({ receiptId, ...vals });
          })
        }
      >
        <Form form={reconcileForm} layout="vertical">
          <Form.Item name="status" label="Kết quả đối chiếu" rules={[{ required: true }]}>
            <Select
              options={[
                { value: "IN_RECONCILIATION", label: "Đang đối chiếu" },
                { value: "RECONCILED", label: "Đã đối chiếu khớp" },
                { value: "DISCREPANCY", label: "Có sai lệch" },
              ]}
            />
          </Form.Item>
          <Form.Item name="reconciliationNote" label="Ghi chú đối chiếu">
            <TextArea rows={3} />
          </Form.Item>
          <Form.Item name="discrepancyReason" label="Lý do sai lệch (nếu có)">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal liên kết biên nhận giấy */}
      <Modal
        open={Boolean(linkReceiptId)}
        title="Liên kết biên nhận với hồ sơ học sinh"
        okText="Liên kết"
        cancelText="Hủy"
        confirmLoading={linkReceiptMutation.isPending}
        onCancel={() => setLinkReceiptId(null)}
        onOk={() =>
          linkForm.validateFields().then((vals) => {
            if (!linkReceiptId) return;
            linkReceiptMutation.mutate({ receiptId: linkReceiptId, note: vals.note });
          })
        }
      >
        <Form form={linkForm} layout="vertical">
          <Form.Item name="note" label="Ghi chú liên kết">
            <TextArea rows={3} placeholder="Ghi chú bổ sung nếu có..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
