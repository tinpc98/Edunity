import PublicStoryControl from "./components/PublicStoryControl";
import PublicConsentControl from "./components/PublicConsentControl";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App as AntdApp,
  Typography,
  Card,
  Tag,
  Button,
  Modal,
  Form,
  Input,
  Upload,
  Skeleton,
  Empty,
  Pagination,
  Alert,
  Segmented,
  Steps,
  Select,
  Checkbox,
} from "antd";
import {
  ExclamationCircleOutlined,
  UploadOutlined,
  FileSearchOutlined,
  SendOutlined,
  InboxOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ArrowRightOutlined,
  BankOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import PaperDossierInstructionCard from "../../../components/scholarship/PaperDossierInstructionCard";
import DeclarePaperDispatchModal from "../../../components/scholarship/DeclarePaperDispatchModal";
import type { UploadFile } from "antd/es/upload/interface";
import {
  scholarshipApplicationService,
  scholarshipApplicationKeys,
} from "../../../services/scholarshipApplication.service";
import type {
  ResubmitScholarshipPayload,
  ScholarshipApplication,
  ScholarshipApplicationStatus,
  ScholarshipGuardianInfo,
  ScholarshipSchoolInfo,
} from "../../../types/scholarship";
import {
  SCHOLARSHIP_APP_STATUS_LABELS,
  SCHOLARSHIP_APP_STATUS_COLORS,
} from "../../../types/scholarship";
import { formatVND } from "../../../types/payment";
import { ROUTES } from "../../../routes/routePaths";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import {
  SCHOLARSHIP_DOCUMENT_ACCEPT,
  validateScholarshipDocument,
} from "../../../utils/fileValidation";
import { useAllMyApplications } from "./hooks/useMyApplications";

const { Title, Text, Paragraph } = Typography;
const { TextArea } = Input;

const SUBMISSION_MODE_LABELS: Record<string, string> = {
  HYBRID: "Kết hợp trực tuyến và giấy (Bản cứng)",
  ONLINE: "Nộp trực tuyến",
  PAPER: "Nộp trực tiếp bản cứng",
};

const DOC_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PENDING: { label: "Chờ kiểm tra", color: "orange" },
  APPROVED: { label: "Đã duyệt hợp lệ", color: "green" },
  REJECTED: { label: "Cần bổ sung / Không hợp lệ", color: "red" },
};

const RECEIPT_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  RECEIVED: { label: "Đã tiếp nhận hồ sơ giấy", color: "blue" },
  IN_RECONCILIATION: { label: "Đang đối chiếu giấy tờ", color: "cyan" },
  RECONCILED: { label: "Đã đối chiếu khớp hoàn toàn", color: "green" },
  DISCREPANCY: { label: "Có sai lệch cần đối chiếu lại", color: "red" },
};

const CHECKLIST_CODE_LABELS: Record<string, string> = {
  CCCD_STUDENT: "CCCD học sinh",
  CCCD_GUARDIAN: "CCCD người giám hộ",
  TRANSCRIPT: "Bảng điểm / Học bạ",
  POVERTY_CERTIFICATE: "Giấy chứng nhận hộ nghèo / cận nghèo",
  HARDSHIP_CERTIFICATE: "Giấy xác nhận hoàn cảnh khó khăn",
  ORPHAN_CERTIFICATE: "Giấy chứng nhận mồ côi",
  DISABILITY_CERTIFICATE: "Giấy xác nhận khuyết tật / bệnh lý",
  ACADEMIC_ACHIEVEMENT: "Minh chứng thành tích học tập",
  OTHER_CERTIFICATE: "Giấy tờ minh chứng khác",
  OTHER: "Giấy tờ khác",
};
type ResubmitFormValues = {
  statement: string;
  hasPovertyCertificate?: boolean;
  submissionMode?: ScholarshipApplication["submissionMode"];
  checklistItemCode?: string;
  guardianInfo?: Partial<ScholarshipGuardianInfo>;
  applicantInfo?: {
    fullName?: string | null;
    cccd?: string;
    phone?: string | null;
    email?: string | null;
    permanentAddress?: string | null;
    permanentProvince?: string | null;
    permanentDistrict?: string | null;
    permanentCommune?: string | null;
    isDisadvantaged?: boolean;
    hardshipCategories?: ScholarshipApplication["hardshipCategories"];
  };
  schoolInfo?: Partial<ScholarshipSchoolInfo>;
  isDisadvantaged?: boolean;
  hardshipCategories?: ScholarshipApplication["hardshipCategories"];
};

type StatusFilter = "ALL" | ScholarshipApplicationStatus;
const STATUS_ORDER: ScholarshipApplicationStatus[] = [
  "DRAFT",
  "SUBMITTED",
  "NEED_MORE_INFORMATION",
  "DOSSIER_VERIFIED",
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
];
const PAGE_SIZE = 10;

const formatDateTime = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : "";

const isOrgBasedApplication = (app: ScholarshipApplication) =>
  (app.verificationWorkflow ?? (app.campaign as any)?.verificationWorkflow) !==
  "LEGACY_DIRECT";

interface OrgTimelineStep {
  key: string;
  title: string;
  description: string;
  timestamp?: string | null;
}

interface OrgProgressInfo {
  currentIndex: number;
  currentLabel: string;
  currentTagColor: string;
  nextStepHint: string;
  isError: boolean;
  isFinished: boolean;
  organizationName?: string | null;
  steps: OrgTimelineStep[];
}

function resolveOrgProgress(app: ScholarshipApplication): OrgProgressInfo {
  const rep = app.verificationReport;
  const assign = app.currentAssignment;
  const vStatus = app.verificationStatus || rep?.verificationStatus || null;
  const hStatus = app.handoverStatus || rep?.handoverStatus || null;
  const orgName = assign?.organizationName || null;

  const isNeedSupplement =
    app.status === "NEED_MORE_INFORMATION" || vStatus === "NEEDS_SUPPLEMENT";

  const steps: OrgTimelineStep[] = [
    {
      key: "SUBMITTED",
      title: "Đã gửi đăng ký",
      description: "Hệ thống đã tiếp nhận hồ sơ đăng ký học bổng của bạn.",
      timestamp: app.submittedAt || app.createdAt,
    },
    {
      key: "WAITING_ASSIGNMENT",
      title: "Chờ phân công",
      description:
        "Edunity đang rà soát địa bàn cư trú hoặc trường học để phân công đơn vị xác minh phù hợp.",
      timestamp: assign ? assign.assignedAt : null,
    },
    {
      key: "ASSIGNED_ORG",
      title: "Đã phân công đơn vị xác minh",
      description: orgName
        ? `Hồ sơ đã được chuyển đến đơn vị: ${orgName}.`
        : "Hồ sơ sẽ được giao cho đơn vị phụ trách tại địa phương hoặc trường học.",
      timestamp: assign?.assignedAt || null,
    },
    {
      key: "ORG_RECEIVED",
      title: "Đơn vị đã tiếp nhận",
      description:
        "Đơn vị xác minh đã tiếp nhận hồ sơ và phân công cán bộ phụ trách kiểm tra.",
      timestamp: assign?.receivedAt || null,
    },
    {
      key: "VERIFYING",
      title: "Đang xác minh hồ sơ",
      description:
        "Cán bộ phụ trách đang kiểm tra thông tin cá nhân, hoàn cảnh và minh chứng thực tế.",
      timestamp:
        rep?.startedAt ||
        (assign?.status === "ASSIGNED_TO_STAFF" ||
        assign?.status === "RECEIVED_BY_STAFF" ||
        assign?.status === "IN_VERIFICATION"
          ? assign.updatedAt
          : null),
    },
    ...(isNeedSupplement
      ? [
          {
            key: "NEED_SUPPLEMENT",
            title: "Cần bổ sung thông tin",
            description:
              app.reviewNote ||
              "Đơn vị xác minh đang cần bạn bổ sung thêm thông tin hoặc giấy tờ đối chiếu.",
            timestamp: app.updatedAt || null,
          },
        ]
      : []),
    {
      key: "MANAGER_REVIEW",
      title: "Chờ quản lý đơn vị kiểm duyệt",
      description:
        "Cán bộ đã hoàn tất báo cáo xác minh và chuyển trưởng nhóm đơn vị thẩm duyệt.",
      timestamp: rep?.submittedForReviewAt || null,
    },
    {
      key: "ORG_COMPLETED",
      title: "Đơn vị hoàn tất xác minh",
      description:
        "Đơn vị xác minh đã phê duyệt kết quả và chuẩn bị bàn giao về Edunity.",
      timestamp: rep?.approvedAt || rep?.lockedAt || null,
    },
    {
      key: "EDUNITY_REVIEWING",
      title: "Edunity đang kiểm tra kết quả",
      description:
        "Edunity đang nghiệm thu kết quả xác minh từ đơn vị để đưa vào danh sách xét chọn.",
      timestamp: rep?.submittedToAdminAt || null,
    },
    {
      key: "FINAL_RESULT",
      title:
        app.status === "APPROVED"
          ? "Đã cấp học bổng"
          : app.status === "REJECTED"
            ? "Không đạt điều kiện"
            : app.selectionStatus === "SELECTED"
              ? "Được chọn nhận học bổng"
              : "Đã duyệt hồ sơ – Chờ xét chọn",
      description:
        app.status === "APPROVED"
          ? "Chúc mừng! Bạn đã được trao học bổng từ chiến dịch."
          : app.status === "REJECTED"
            ? "Hồ sơ chưa đáp ứng điều kiện nhận học bổng trong đợt này."
            : "Hồ sơ đủ điều kiện sẽ tham gia xếp hạng xét chọn và giải ngân tập trung theo lịch chiến dịch.",
      timestamp:
        app.disbursedAt || rep?.adminAcceptedAt || app.reviewedAt || null,
    },
  ];

  const idxOf = (key: string) => {
    const i = steps.findIndex((s) => s.key === key);
    return i >= 0 ? i : 0;
  };

  let currentIndex = idxOf("WAITING_ASSIGNMENT");
  let isError = false;
  let isFinished = false;
  let currentLabel = "Chờ phân công";
  let currentTagColor = "gold";

  if (app.status === "REJECTED") {
    currentIndex = idxOf("FINAL_RESULT");
    isError = true;
    currentLabel = "Không được duyệt";
    currentTagColor = "red";
  } else if (app.status === "WITHDRAWN") {
    currentIndex = idxOf("SUBMITTED");
    isError = true;
    currentLabel = "Đã rút hồ sơ";
    currentTagColor = "default";
  } else if (app.status === "APPROVED") {
    currentIndex = idxOf("FINAL_RESULT");
    isFinished = true;
    currentLabel = "Đã cấp học bổng";
    currentTagColor = "green";
  } else if (app.status === "DRAFT") {
    currentIndex = idxOf("SUBMITTED");
    currentLabel = "Bản nháp";
    currentTagColor = "default";
  } else if (isNeedSupplement) {
    currentIndex = idxOf("NEED_SUPPLEMENT");
    currentLabel = "Cần bổ sung thông tin";
    currentTagColor = "orange";
  } else if (
    app.status === "DOSSIER_VERIFIED" ||
    hStatus === "ADMIN_ACCEPTED"
  ) {
    currentIndex = idxOf("FINAL_RESULT");
    isFinished = app.approvedConclusion === "ELIGIBLE" || app.status === "DOSSIER_VERIFIED";
    currentLabel =
      app.selectionStatus === "SELECTED"
        ? "Được chọn nhận học bổng"
        : app.selectionStatus === "WAITLISTED"
          ? "Danh sách dự phòng"
          : app.approvedConclusion === "INELIGIBLE"
            ? "Không đủ điều kiện"
            : app.approvedConclusion === "UNABLE_TO_VERIFY"
              ? "Chưa đủ căn cứ"
              : "Đã duyệt hồ sơ – Chờ xét chọn";
    currentTagColor =
      app.approvedConclusion === "INELIGIBLE"
        ? "red"
        : app.approvedConclusion === "UNABLE_TO_VERIFY"
          ? "orange"
          : "green";
  } else if (hStatus === "ADMIN_REVISION_REQUIRED") {
    currentIndex = idxOf("VERIFYING");
    currentLabel = "Đơn vị đang rà soát lại hồ sơ";
    currentTagColor = "processing";
  } else if (
    hStatus === "SUBMITTED_TO_ADMIN" ||
    hStatus === "ADMIN_REVIEWING"
  ) {
    currentIndex = idxOf("EDUNITY_REVIEWING");
    currentLabel = "Edunity đang kiểm tra kết quả";
    currentTagColor = "blue";
  } else if (
    vStatus === "MANAGER_APPROVED" ||
    hStatus === "LOCKED_IN_BATCH"
  ) {
    currentIndex = idxOf("ORG_COMPLETED");
    currentLabel = "Đơn vị hoàn tất xác minh";
    currentTagColor = "cyan";
  } else if (
    vStatus === "READY_FOR_REVIEW" ||
    vStatus === "MANAGER_REVIEWING"
  ) {
    currentIndex = idxOf("MANAGER_REVIEW");
    currentLabel = "Chờ quản lý đơn vị kiểm duyệt";
    currentTagColor = "geekblue";
  } else if (
    vStatus === "IN_PROGRESS" ||
    vStatus === "REVISION_REQUIRED" ||
    assign?.status === "ASSIGNED_TO_STAFF" ||
    assign?.status === "RECEIVED_BY_STAFF" ||
    assign?.status === "IN_VERIFICATION" ||
    assign?.assignedToStaff
  ) {
    currentIndex = idxOf("VERIFYING");
    currentLabel = "Đang xác minh hồ sơ";
    currentTagColor = "processing";
  } else if (assign?.status === "RECEIVED_BY_ORGANIZATION") {
    currentIndex = idxOf("ORG_RECEIVED");
    currentLabel = "Đơn vị đã tiếp nhận";
    currentTagColor = "cyan";
  } else if (assign?.status === "ASSIGNED_TO_ORGANIZATION" || assign) {
    currentIndex = idxOf("ASSIGNED_ORG");
    currentLabel = "Đã phân công đơn vị xác minh";
    currentTagColor = "blue";
  } else {
    currentIndex = idxOf("WAITING_ASSIGNMENT");
    currentLabel = "Chờ phân công";
    currentTagColor = "gold";
  }

  const nextStep =
    !isFinished && !isError && currentIndex + 1 < steps.length
      ? steps[currentIndex + 1]
      : null;

  const nextStepHint = isFinished
    ? app.status === "APPROVED"
      ? "Học bổng đã được cấp và kích hoạt trên tài khoản của bạn."
      : "Chờ Hội đồng xét chọn công bố kết quả và giải ngân theo lịch chiến dịch."
    : isError
      ? "Hồ sơ đã kết thúc quy trình xử lý."
      : nextStep
        ? `${nextStep.title} — ${nextStep.description}`
        : "Đang hoàn tất bước cuối cùng.";

  return {
    currentIndex,
    currentLabel,
    currentTagColor,
    nextStepHint,
    isError,
    isFinished,
    organizationName: orgName,
    steps,
  };
}

/** Submitted → Verification → Result progress view. */
function ApplicationProgress({ app }: { app: ScholarshipApplication }) {
  const isOrgBased = isOrgBasedApplication(app);
  const [showFullTimeline, setShowFullTimeline] = useState(true);

  if (isOrgBased) {
    const progress = resolveOrgProgress(app);
    const hStatus =
      app.handoverStatus || app.verificationReport?.handoverStatus;
    const completedCount = progress.isFinished
      ? progress.steps.length
      : progress.currentIndex;

    return (
      <div className="space-y-3">
        {/* Summary bar: Current Step + Next Step + Org */}
        <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-100 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-teal-950">
                Tiến trình xử lý hồ sơ
              </span>
              <Tag
                color={progress.currentTagColor}
                className="m-0 font-semibold text-xs border-0"
              >
                {progress.currentLabel}
              </Tag>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-teal-800">
                Bước {Math.min(progress.currentIndex + 1, progress.steps.length)}/
                {progress.steps.length}
              </span>
              <Button
                type="link"
                size="small"
                className="!p-0 !h-auto text-xs font-semibold text-teal-700"
                onClick={() => setShowFullTimeline((v) => !v)}
              >
                {showFullTimeline ? "Thu gọn" : "Xem chi tiết tiến trình"}
              </Button>
            </div>
          </div>

          {progress.organizationName && (
            <div className="text-xs text-slate-700 flex items-center gap-1.5">
              <BankOutlined className="text-teal-600" />
              <span>
                Đơn vị xác minh phụ trách:{" "}
                <strong className="text-slate-900">
                  {progress.organizationName}
                </strong>
              </span>
            </div>
          )}

          <div className="text-xs text-slate-600 flex items-start gap-1.5 pt-0.5">
            <ArrowRightOutlined className="text-teal-600 mt-0.5 shrink-0" />
            <span>
              <strong className="text-slate-800">Bước tiếp theo:</strong>{" "}
              {progress.nextStepHint}
            </span>
          </div>
        </div>

        {/* Clean Responsive Vertical Timeline */}
        {showFullTimeline && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <ol className="relative space-y-3 m-0 p-0 list-none">
              {progress.steps.map((step, idx) => {
                const isDone =
                  progress.isFinished ||
                  (!progress.isError && idx < completedCount);
                const isCurrent =
                  !progress.isFinished && idx === progress.currentIndex;
                const isErrStep = progress.isError && isCurrent;
                const isLast = idx === progress.steps.length - 1;

                return (
                  <li
                    key={step.key}
                    className="relative flex items-start gap-3"
                  >
                    {/* Vertical connector line */}
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-[11px] top-6 -bottom-3 w-0.5 ${
                          isDone ? "bg-emerald-300" : "bg-slate-200"
                        }`}
                      />
                    )}

                    {/* Status icon */}
                    <span
                      className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        isErrStep
                          ? "bg-rose-100 text-rose-600 ring-2 ring-rose-200"
                          : isDone
                            ? "bg-emerald-100 text-emerald-700"
                            : isCurrent
                              ? "bg-teal-600 text-white ring-4 ring-teal-100"
                              : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {isErrStep ? (
                        <CloseCircleOutlined />
                      ) : isDone ? (
                        <CheckCircleOutlined />
                      ) : isCurrent ? (
                        <ClockCircleOutlined />
                      ) : (
                        idx + 1
                      )}
                    </span>

                    {/* Step content */}
                    <div
                      className={`flex-1 min-w-0 rounded-lg px-2.5 py-1.5 ${
                        isCurrent
                          ? isErrStep
                            ? "bg-rose-50/70 border border-rose-200"
                            : "bg-teal-50/70 border border-teal-200"
                          : ""
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-xs font-bold leading-snug ${
                              isErrStep
                                ? "text-rose-800"
                                : isCurrent
                                  ? "text-teal-900"
                                  : isDone
                                    ? "text-slate-800"
                                    : "text-slate-400"
                            }`}
                          >
                            {step.title}
                          </span>
                          {isDone && (
                            <Tag
                              color="success"
                              className="!m-0 text-[10px] leading-tight px-1.5 py-0 border-0"
                            >
                              Hoàn thành
                            </Tag>
                          )}
                          {isCurrent && !isErrStep && (
                            <Tag
                              color="processing"
                              className="!m-0 text-[10px] leading-tight px-1.5 py-0 border-0"
                            >
                              Đang thực hiện
                            </Tag>
                          )}
                          {isErrStep && (
                            <Tag
                              color="error"
                              className="!m-0 text-[10px] leading-tight px-1.5 py-0 border-0"
                            >
                              Đã dừng
                            </Tag>
                          )}
                        </div>
                        {step.timestamp && (isDone || isCurrent) && (
                          <span className="text-[11px] text-slate-500 whitespace-nowrap">
                            {formatDateTime(step.timestamp)}
                          </span>
                        )}
                      </div>
                      {(isCurrent || isDone) && (
                        <p className="text-[11px] text-slate-600 mt-0.5 mb-0 leading-relaxed">
                          {step.description}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {app.status === "APPROVED" ? (
          <div className="pt-1">
            <Alert
              type="success"
              showIcon
              title="Đã cấp học bổng thành công"
              description="Chúc mừng bạn! Hồ sơ của bạn đã được trao học bổng thành công từ chiến dịch. Quyền lợi học tập đã được kích hoạt trên tài khoản của bạn."
              className="rounded-xl text-xs"
            />
          </div>
        ) : (app.status === "DOSSIER_VERIFIED" ||
            hStatus === "ADMIN_ACCEPTED") && (
          <div className="pt-1">
            {app.selectionStatus === "SELECTED" ? (
              <Alert
                type="success"
                showIcon
                title="Được lựa chọn nhận học bổng"
                description="Hồ sơ của bạn đã được Hội đồng lựa chọn nhận học bổng và đang chờ đợt giải ngân chính thức."
                className="rounded-xl text-xs"
              />
            ) : app.selectionStatus === "WAITLISTED" ? (
              <Alert
                type="warning"
                showIcon
                title="Danh sách dự phòng"
                description="Hồ sơ của bạn đủ điều kiện và nằm trong danh sách dự phòng của chiến dịch."
                className="rounded-xl text-xs"
              />
            ) : app.selectionStatus === "ELIGIBLE_NOT_SELECTED" ? (
              <Alert
                type="info"
                showIcon
                title="Đủ điều kiện nhưng chưa được lựa chọn"
                description="Hồ sơ của bạn đủ điều kiện nhưng số lượng suất học bổng theo quỹ của chiến dịch đã được phân bổ hết cho các hồ sơ có điểm ưu tiên cao hơn."
                className="rounded-xl text-xs"
              />
            ) : app.approvedConclusion === "ELIGIBLE" ||
              app.dossierVerification?.status === "VERIFIED" ||
              app.status === "DOSSIER_VERIFIED" ? (
              <Alert
                type="success"
                showIcon
                title="Đã duyệt hồ sơ – Chờ xét chọn"
                description="Hồ sơ của bạn đã được Edunity duyệt kết quả xác minh và tự động đưa vào danh sách xét chọn học bổng."
                className="rounded-xl text-xs"
              />
            ) : app.approvedConclusion === "INELIGIBLE" ? (
              <Alert
                type="info"
                showIcon
                title="Kết quả xác minh hồ sơ"
                description={
                  app.reviewNote ||
                  "Hồ sơ của bạn đã hoàn thành xác minh nhưng chưa đủ điều kiện nhận học bổng theo quy chế chiến dịch."
                }
                className="rounded-xl text-xs"
              />
            ) : (
              <Alert
                type="warning"
                showIcon
                title="Chưa đủ căn cứ xác nhận hồ sơ"
                description="Đơn vị xác minh chưa có đủ căn cứ để hoàn tất việc xác nhận hồ sơ. Edunity sẽ hướng dẫn các bước tiếp theo nếu có."
                className="rounded-xl text-xs"
              />
            )}
          </div>
        )}
      </div>
    );
  }

  const resultTitle =
    app.status === "APPROVED"
      ? "Được cấp học bổng"
      : app.status === "REJECTED"
        ? "Không được duyệt"
        : app.status === "DOSSIER_VERIFIED"
          ? "Đã xác minh hồ sơ"
          : app.status === "WITHDRAWN"
            ? "Đã rút hồ sơ"
            : "Kết quả";

  const current =
    app.status === "DRAFT"
      ? 0
      : app.status === "SUBMITTED" || app.status === "NEED_MORE_INFORMATION"
        ? 1
        : 2;
  const status =
    app.status === "REJECTED"
      ? "error"
      : app.status === "APPROVED" ||
          app.status === "DOSSIER_VERIFIED" ||
          app.status === "WITHDRAWN"
        ? "finish"
        : "process";

  return (
    <Steps
      size="small"
      current={current}
      status={status}
      items={[
        {
          title:
            app.status === "DRAFT"
              ? "Đang hoàn thiện bản nháp"
              : "Đã nộp hồ sơ",
          content: formatDateTime(
            app.status === "DRAFT"
              ? app.updatedAt || app.createdAt
              : app.submittedAt,
          ),
        },
        {
          title:
            app.status === "NEED_MORE_INFORMATION"
              ? "Cần bổ sung"
              : "Đang xét duyệt",
        },
        {
          title: resultTitle,
          content:
            app.reviewedAt && current === 2
              ? formatDateTime(app.reviewedAt)
              : undefined,
        },
      ]}
    />
  );
}

export default function StudentScholarshipApplicationsPage() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedApplicationId, setExpandedApplicationId] = useState<string>();

  // Selected application for resubmission
  const [resubmitTarget, setResubmitTarget] =
    useState<ScholarshipApplication | null>(null);
  const [resubmitForm] = Form.useForm<ResubmitFormValues>();
  const resubmitIsDisadvantaged = Form.useWatch(
    "isDisadvantaged",
    resubmitForm,
  );
  const resubmitHasPovertyCertificate =
    Form.useWatch("hasPovertyCertificate", resubmitForm) === true;
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [isResubmitting, setIsResubmitting] = useState(false);
  const [isPaperDispatchModalOpen, setIsPaperDispatchModalOpen] =
    useState(false);
  const [selectedAppForPaperDispatch, setSelectedAppForPaperDispatch] =
    useState<ScholarshipApplication | null>(null);

  // The endpoint has no status filter: load all of the student's applications and filter locally
  const { data, isLoading, isError, refetch } = useAllMyApplications();
  const allItems = useMemo(() => data?.items ?? [], [data]);
  const resubmitDetailQuery = useQuery({
    queryKey: scholarshipApplicationKeys.detail(resubmitTarget?.id ?? ""),
    queryFn: () =>
      scholarshipApplicationService.getMyApplicationDetail(
        resubmitTarget?.id ?? "",
      ),
    enabled: Boolean(resubmitTarget),
    retry: false,
  });
  const expandedDetailQuery = useQuery({
    queryKey: scholarshipApplicationKeys.detail(expandedApplicationId ?? ""),
    queryFn: () =>
      scholarshipApplicationService.getMyApplicationDetail(
        expandedApplicationId ?? "",
      ),
    enabled: Boolean(expandedApplicationId),
    retry: false,
  });
  useEffect(() => {
    const app = resubmitDetailQuery.data;
    if (!app || app.id !== resubmitTarget?.id) return;
    const {
      isDisadvantaged: legacyDisadvantaged,
      hardshipCategories: legacyHardshipCategories,
      ...schoolInfo
    } = app.schoolInfo || {};
    resubmitForm.setFieldsValue({
      applicantInfo: {
        ...app.applicantInfo,
        cccd: app.studentCccd || undefined,
      },
      guardianInfo: app.guardianInfo ?? undefined,
      schoolInfo: schoolInfo ?? undefined,
      isDisadvantaged: app.isDisadvantaged ?? legacyDisadvantaged ?? false,
      hardshipCategories:
        app.hardshipCategories ?? legacyHardshipCategories ?? [],
      hasPovertyCertificate: app.hasPovertyCertificate === true,
    });
  }, [resubmitDetailQuery.data, resubmitTarget?.id, resubmitForm]);
  const resubmitChecklist =
    resubmitDetailQuery.data?.campaign?.documentChecklist ?? [];
  const requiresFullDossier = Boolean(resubmitTarget);

  const counts = useMemo(() => {
    const result = Object.fromEntries(
      STATUS_ORDER.map((status) => [status, 0]),
    ) as Record<ScholarshipApplicationStatus, number>;
    for (const app of allItems) result[app.status] += 1;
    return result;
  }, [allItems]);

  const filtered =
    statusFilter === "ALL"
      ? allItems
      : allItems.filter((app) => app.status === statusFilter);
  const pageItems = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const handleOpenResubmit = (app: ScholarshipApplication) => {
    setResubmitTarget(app);
    const {
      isDisadvantaged: legacyDisadvantaged,
      hardshipCategories: legacyHardshipCategories,
      ...schoolInfo
    } = app.schoolInfo || {};
    resubmitForm.setFieldsValue({
      statement: app.statement,
      submissionMode: "HYBRID",
      hasPovertyCertificate: app.hasPovertyCertificate === true,
      guardianInfo: app.guardianInfo ?? undefined,
      schoolInfo: schoolInfo ?? undefined,
      isDisadvantaged: app.isDisadvantaged ?? legacyDisadvantaged ?? false,
      hardshipCategories:
        app.hardshipCategories ?? legacyHardshipCategories ?? [],
    });
    setFileList([]);
  };

  const handleCloseResubmit = () => {
    if (isResubmitting) return;
    setResubmitTarget(null);
    resubmitForm.resetFields();
    setFileList([]);
  };

  const handleResubmit = async () => {
    if (!resubmitTarget) return;

    let values: ResubmitFormValues;
    try {
      const validatedValues = await resubmitForm.validateFields();
      values = {
        ...validatedValues,
        guardianInfo: resubmitForm.getFieldValue("guardianInfo"),
        applicantInfo: resubmitForm.getFieldValue("applicantInfo"),
        schoolInfo: resubmitForm.getFieldValue("schoolInfo"),
        isDisadvantaged: resubmitForm.getFieldValue("isDisadvantaged") === true,
        hardshipCategories:
          resubmitForm.getFieldValue("hardshipCategories") || [],
        hasPovertyCertificate:
          resubmitForm.getFieldValue("hasPovertyCertificate") === true,
      };
    } catch {
      return; // field errors are shown inline
    }

    setIsResubmitting(true);
    try {
      if (resubmitDetailQuery.isError) {
        throw new Error(
          "Không thể tải yêu cầu hồ sơ hiện hành. Vui lòng đóng và mở lại biểu mẫu.",
        );
      }
      if (
        fileList.length > 0 &&
        resubmitChecklist.length > 0 &&
        !values.checklistItemCode
      ) {
        throw new Error(
          "Vui lòng chọn loại tài liệu cần bổ sung theo checklist của chiến dịch.",
        );
      }
      const existingPovertyCertificate = Boolean(
        resubmitDetailQuery.data?.documents?.some(
          (document) =>
            document.checklistItemCode === "POVERTY_CERTIFICATE" &&
            !["REJECTED", "SUPERSEDED", "REMOVED_BY_STUDENT"].includes(
              document.status || "",
            ),
        ),
      );
      const newlySelectedPovertyCertificate =
        values.checklistItemCode === "POVERTY_CERTIFICATE" &&
        fileList.some((item) => item.originFileObj);
      if (
        values.hasPovertyCertificate &&
        !existingPovertyCertificate &&
        !newlySelectedPovertyCertificate
      ) {
        throw new Error(
          "Bạn đã chọn có giấy chứng nhận. Vui lòng tải lên tệp PDF hoặc ảnh minh chứng giấy hộ nghèo/cận nghèo.",
        );
      }
      const uploadedFiles: {
        storageKey: string;
        mimeType?: string;
        side: "SINGLE";
      }[] = [];
      for (const item of fileList) {
        if (!item.originFileObj) continue;
        try {
          const res = await scholarshipApplicationService.uploadDocument(
            item.originFileObj,
          );
          uploadedFiles.push({
            storageKey: res.storageKey,
            mimeType: res.mimeType,
            side: "SINGLE",
          });
        } catch (err) {
          throw new Error(
            `Tải "${item.name}" thất bại: ${getFriendlyErrorMessage(err)}`,
          );
        }
      }

      const payload: ResubmitScholarshipPayload = {
        statement: values.statement.trim(),
        submissionMode: "HYBRID",
        hasPovertyCertificate: values.hasPovertyCertificate === true,
      };
      if (requiresFullDossier) {
        payload.guardianInfo = values.guardianInfo as ScholarshipGuardianInfo;
        payload.schoolInfo = values.schoolInfo as ScholarshipSchoolInfo;
        if (values.applicantInfo) {
          const { cccd, ...applicantInfo } = values.applicantInfo;
          payload.applicantInfo = {
            ...applicantInfo,
            isDisadvantaged: values.isDisadvantaged === true,
            hardshipCategories:
              values.isDisadvantaged === true
                ? values.hardshipCategories || []
                : [],
          };
          payload.studentCccd = cccd;
        }
      }
      if (uploadedFiles.length > 0) {
        payload.documents = [
          {
            ...(values.checklistItemCode
              ? { checklistItemCode: values.checklistItemCode }
              : {}),
            documentType:
              values.checklistItemCode === "CCCD_STUDENT" ||
              values.checklistItemCode === "CCCD_GUARDIAN"
                ? "IDENTITY"
                : values.checklistItemCode === "TRANSCRIPT"
                  ? "QUALIFICATION"
                  : "SCHOLARSHIP_PROOF",
            files: uploadedFiles,
          },
        ];
      }

      await scholarshipApplicationService.resubmit(resubmitTarget.id, payload);
      message.success(
        "Bổ sung hồ sơ thành công! Đơn đã được chuyển về trạng thái Chờ xét duyệt.",
      );
      setResubmitTarget(null);
      resubmitForm.resetFields();
      setFileList([]);
      queryClient.invalidateQueries({
        queryKey: scholarshipApplicationKeys.all,
      });
    } catch (err) {
      message.error(
        getFriendlyErrorMessage(
          err,
          "Bổ sung hồ sơ thất bại. Vui lòng thử lại.",
        ),
      );
    } finally {
      setIsResubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Title
            level={2}
            className="!mb-0 !text-2xl font-black text-slate-900 tracking-tight"
          >
            Hồ sơ xin học bổng
          </Title>
        </div>

        <Link to={ROUTES.STUDENT.SCHOLARSHIP_EXPLORE}>
          <Button
            type="primary"
            className="bg-teal-600 font-semibold text-xs rounded-xl h-10 px-5 shadow-2xs"
          >
            Tìm học bổng để ứng tuyển
          </Button>
        </Link>
      </div>

      {counts.NEED_MORE_INFORMATION > 0 && (
        <Alert
          type="warning"
          showIcon
          title={`Bạn có ${counts.NEED_MORE_INFORMATION} hồ sơ cần bổ sung thông tin`}
          description="Vui lòng bổ sung theo yêu cầu của Ban quản trị để hồ sơ tiếp tục được xét duyệt."
          action={
            <Button
              size="small"
              onClick={() => {
                setStatusFilter("NEED_MORE_INFORMATION");
                setCurrentPage(1);
              }}
            >
              Xem ngay
            </Button>
          }
          className="rounded-xl"
        />
      )}

      {!isLoading && !isError && allItems.length > 0 && (
        <div className="overflow-x-auto pb-1 max-w-full">
          <Segmented<StatusFilter>
            value={statusFilter}
            onChange={(value) => {
              setStatusFilter(value);
              setCurrentPage(1);
            }}
            options={[
              { label: `Tất cả (${allItems.length})`, value: "ALL" },
              ...STATUS_ORDER.map((status) => ({
                label: `${SCHOLARSHIP_APP_STATUS_LABELS[status]} (${counts[status]})`,
                value: status,
              })),
            ]}
          />
        </div>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton active paragraph={{ rows: 3 }} />
          <Skeleton active paragraph={{ rows: 3 }} />
        </div>
      ) : isError ? (
        <Alert
          type="error"
          showIcon
          title="Lỗi tải danh sách hồ sơ"
          description="Không thể tải danh sách hồ sơ học bổng. Vui lòng thử lại."
          action={
            <Button size="small" type="primary" onClick={() => refetch()}>
              Thử lại
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <Card className="rounded-2xl border-dashed border-slate-200 text-center py-12">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              allItems.length === 0
                ? "Bạn chưa nộp hồ sơ xin học bổng nào."
                : "Không có hồ sơ nào ở trạng thái này."
            }
          >
            {allItems.length === 0 && (
              <Link to={ROUTES.STUDENT.SCHOLARSHIP_EXPLORE}>
                <Button
                  type="primary"
                  className="bg-teal-600 font-semibold text-xs rounded-xl h-9 px-5"
                >
                  Tìm kiếm chiến dịch để ứng tuyển
                </Button>
              </Link>
            )}
          </Empty>
        </Card>
      ) : (
        <div className="space-y-4">
          {pageItems.map((app) => {
            const isNeedMoreInfo = app.status === "NEED_MORE_INFORMATION";
            const isApproved = app.status === "APPROVED";
            const isRejected = app.status === "REJECTED";
            const isDraft = app.status === "DRAFT";
            const isOrgBased = isOrgBasedApplication(app);
            const orgProgress = isOrgBased ? resolveOrgProgress(app) : null;

            return (
              <Card
                key={app.id}
                className={`rounded-2xl border transition-all shadow-2xs ${
                  isNeedMoreInfo
                    ? "border-amber-300 bg-amber-50/20"
                    : isApproved
                      ? "border-emerald-200 bg-emerald-50/10"
                      : isRejected
                        ? "border-rose-200 bg-rose-50/10"
                        : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  {/* Left: Application Details */}
                  <div className="space-y-3 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`${ROUTES.STUDENT.SCHOLARSHIP_EXPLORE}/${app.campaignId}`}
                        className="font-bold text-base text-slate-900 hover:text-teal-600 transition-colors"
                      >
                        {app.campaignTitle || "Chiến dịch học bổng"}
                      </Link>

                      <Tag
                        color={
                          orgProgress
                            ? orgProgress.currentTagColor
                            : SCHOLARSHIP_APP_STATUS_COLORS[app.status]
                        }
                        className="text-[11px] font-semibold border-none"
                      >
                        {orgProgress
                          ? orgProgress.currentLabel
                          : SCHOLARSHIP_APP_STATUS_LABELS[app.status]}
                      </Tag>
                    </div>

                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>
                        Mức học bổng:{" "}
                        <strong className="text-teal-700">
                          {formatVND(app.awardAmountPerStudent)}
                        </strong>
                      </span>
                      <span>•</span>
                      <span>
                        Mã hồ sơ:{" "}
                        <strong className="font-mono text-slate-700">
                          {app.applicationCode ||
                            `#${app.id.slice(-6).toUpperCase()}`}
                        </strong>
                      </span>
                      {!isOrgBased && (
                        <>
                          <span>•</span>
                          <span>
                            Hình thức:{" "}
                            <span className="font-semibold text-slate-700">
                              {SUBMISSION_MODE_LABELS[app.submissionMode || "HYBRID"] || "Kết hợp trực tuyến và giấy"}
                            </span>
                          </span>
                        </>
                      )}
                    </div>

                    {/* Paper Dossier Status for legacy workflows only */}
                    {!isOrgBased && app.submissionMode !== "ONLINE" && (
                      <div className="p-3 rounded-xl bg-teal-50/50 border border-teal-100 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-teal-900 flex items-center gap-1.5">
                            <InboxOutlined className="text-teal-600" />
                            <span>Tình trạng hồ sơ giấy (Bản cứng):</span>
                          </div>
                          <div>
                            {app.paperReceipts && app.paperReceipts.length > 0 ? (
                              <Tag color="green" className="font-bold text-xs m-0">
                                {RECEIPT_STATUS_LABELS[app.paperReceipts[0].status]?.label || "Đã tiếp nhận"}
                              </Tag>
                            ) : app.paperDispatch?.declaredSent ? (
                              <Tag color="cyan" className="font-bold text-xs m-0">
                                Đã gửi hồ sơ giấy – Chờ Edunity tiếp nhận
                              </Tag>
                            ) : (
                              <Tag color="warning" className="font-bold text-xs m-0">
                                Chưa gửi hồ sơ giấy
                              </Tag>
                            )}
                          </div>
                        </div>

                        {app.paperDispatch?.declaredSent && (
                          <div className="text-slate-600 text-[11px] space-y-1">
                            <div>Đơn vị gửi: <strong>{app.paperDispatch.carrier || "Bưu điện"}</strong> · Mã vận đơn: <strong className="font-mono">{app.paperDispatch.trackingNumber || "—"}</strong></div>
                            {app.paperDispatch.sentAt && (
                              <div>Ngày gửi: {new Date(app.paperDispatch.sentAt).toLocaleDateString("vi-VN")}</div>
                            )}
                          </div>
                        )}

                        {(!app.paperDispatch?.declaredSent && (!app.paperReceipts || app.paperReceipts.length === 0)) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="text-slate-500 text-[11px]">
                              Sau khi nộp trực tuyến, bạn hãy gửi bản cứng và xác nhận thông tin gửi để Ban quản trị tiếp nhận.
                            </span>
                            <Button
                              size="small"
                              type="primary"
                              icon={<SendOutlined />}
                              onClick={() => {
                                setSelectedAppForPaperDispatch(app);
                                setIsPaperDispatchModalOpen(true);
                              }}
                              className="bg-teal-600 hover:bg-teal-700 font-bold rounded-lg text-xs"
                            >
                              Xác nhận đã gửi hồ sơ giấy (bản cứng)
                            </Button>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-1">
                      <ApplicationProgress app={app} />
                    </div>

                    {/* Statement snippet */}
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-700">
                      <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">
                        Thư nguyện vọng:
                      </div>
                      <Paragraph
                        ellipsis={{
                          rows: 2,
                          expandable: true,
                          symbol: "Xem thêm",
                        }}
                        className="!mb-0 whitespace-pre-wrap"
                      >
                        {app.statement}
                      </Paragraph>
                    </div>

                    {/* Review Note if any */}
                    {app.reviewNote && (
                      <div
                        className={`p-3 rounded-xl text-xs border ${
                          isNeedMoreInfo
                            ? "bg-amber-100/60 border-amber-300 text-amber-900"
                            : isRejected
                              ? "bg-rose-100/60 border-rose-200 text-rose-900"
                              : "bg-emerald-100/60 border-emerald-200 text-emerald-900"
                        }`}
                      >
                        <div className="font-bold text-[11px] uppercase mb-0.5">
                          {isNeedMoreInfo
                            ? "Yêu cầu bổ sung từ Quản trị viên:"
                            : isRejected
                              ? "Lý do từ chối:"
                              : app.status === "APPROVED"
                                ? "Ghi chú phê duyệt:"
                                : "Phản hồi từ Quản trị viên:"}
                        </div>
                        <div className="whitespace-pre-wrap">
                          {app.reviewNote}
                        </div>
                      </div>
                    )}

                    <Button
                      size="small"
                      type="link"
                      icon={<FileSearchOutlined />}
                      className="!px-0"
                      onClick={() => {
                        setExpandedApplicationId((id) =>
                          id === app.id ? undefined : app.id,
                        );
                      }}
                    >
                      {expandedApplicationId === app.id
                        ? "Ẩn chi tiết"
                        : isOrgBased
                          ? "Xem thông tin đã đăng ký"
                          : "Xem checklist và lịch sử hồ sơ"}
                    </Button>

                    {isApproved && (
                      <div className="space-y-2">
                        <PublicStoryControl
                          applicationId={app.id}
                          publicStory={app.publicStory}
                        />
                        <PublicConsentControl
                          applicationId={app.id}
                          publicConsent={app.publicConsent}
                        />
                      </div>
                    )}

                    {expandedApplicationId === app.id && (
                      <div className="rounded-xl border border-slate-200 p-3 space-y-3">
                        {expandedDetailQuery.isLoading ? (
                          <Text type="secondary">
                            Đang tải chi tiết hồ sơ...
                          </Text>
                        ) : expandedDetailQuery.isError ? (
                          <Alert
                            type="error"
                            showIcon
                            title="Không tải được chi tiết hồ sơ"
                            description="Vui lòng thử lại."
                            action={
                              <Button
                                size="small"
                                onClick={() =>
                                  void expandedDetailQuery.refetch()
                                }
                              >
                                Thử lại
                              </Button>
                            }
                          />
                        ) : expandedDetailQuery.data?.id === app.id ? (
                          <>
                            <div className="text-xs text-slate-600">
                              Mã hồ sơ:{" "}
                              <strong className="font-mono text-slate-800">{expandedDetailQuery.data.applicationCode || "—"}</strong>
                              {!isOrgBased && (
                                <>
                                  {" "}· Hình thức nộp:{" "}
                                  <strong className="text-slate-800">
                                    {SUBMISSION_MODE_LABELS[expandedDetailQuery.data.submissionMode || "HYBRID"] ||
                                      expandedDetailQuery.data.submissionMode}
                                  </strong>
                                </>
                              )}
                            </div>
                            {isOrgBased ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-100">
                                <div>
                                  <span className="text-slate-500">Họ tên: </span>
                                  <strong>{expandedDetailQuery.data.applicantInfo?.fullName || "—"}</strong>
                                </div>
                                <div>
                                  <span className="text-slate-500">Trường học: </span>
                                  <strong>{expandedDetailQuery.data.schoolInfo?.schoolName || "—"}</strong>
                                </div>
                                <div className="sm:col-span-2">
                                  <span className="text-slate-500">Địa chỉ đang cư trú: </span>
                                  <strong>
                                    {[
                                      expandedDetailQuery.data.applicantInfo?.permanentAddress,
                                      expandedDetailQuery.data.applicantInfo?.residenceWardName,
                                      expandedDetailQuery.data.applicantInfo?.residenceProvinceName,
                                    ]
                                      .filter(Boolean)
                                      .join(", ") || "—"}
                                  </strong>
                                </div>
                              </div>
                            ) : (
                              <>
                            <PaperDossierInstructionCard
                              applicationCode={
                                expandedDetailQuery.data.applicationCode
                              }
                              compact
                            />

                            {expandedDetailQuery.data.paperDispatch
                              ?.declaredSent ? (
                              <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200 space-y-2">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="font-bold text-blue-900 text-xs sm:text-sm flex items-center gap-1.5">
                                    <SendOutlined className="text-blue-600" />
                                    Trạng thái hồ sơ giấy:{" "}
                                    <Tag
                                      color="blue"
                                      className="font-semibold ml-1"
                                    >
                                      Đã gửi (chờ bưu điện)
                                    </Tag>
                                  </span>
                                  {[
                                    "SUBMITTED",
                                    "NEED_MORE_INFORMATION",
                                  ].includes(app.status) && (
                                    <Button
                                      size="small"
                                      onClick={() => {
                                        setSelectedAppForPaperDispatch(
                                          expandedDetailQuery.data || null,
                                        );
                                        setIsPaperDispatchModalOpen(true);
                                      }}
                                      className="rounded-lg text-xs"
                                    >
                                      Cập nhật thông tin gửi
                                    </Button>
                                  )}
                                </div>
                                <div className="text-xs text-blue-800">
                                  Đơn vị vận chuyển:{" "}
                                  <strong>
                                    {expandedDetailQuery.data.paperDispatch
                                      .carrier || "Bưu điện"}
                                  </strong>{" "}
                                  · Mã vận đơn:{" "}
                                  <strong className="font-mono">
                                    {expandedDetailQuery.data.paperDispatch
                                      .trackingNumber || "—"}
                                  </strong>{" "}
                                  · Gửi lúc:{" "}
                                  <strong>
                                    {formatDateTime(
                                      expandedDetailQuery.data.paperDispatch
                                        .sentAt,
                                    )}
                                  </strong>
                                </div>
                              </div>
                            ) : ["SUBMITTED", "NEED_MORE_INFORMATION"].includes(
                                app.status,
                              ) ? (
                              <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between gap-3 flex-wrap">
                                <div>
                                  <div className="font-bold text-amber-900 text-xs sm:text-sm">
                                    Chưa xác nhận gửi hồ sơ giấy
                                  </div>
                                  <div className="text-xs text-amber-700 mt-0.5">
                                    Vui lòng gửi bản cứng qua bưu điện hoặc nộp
                                    trực tiếp và bấm xác nhận để ban xét duyệt đối
                                    chiếu.
                                  </div>
                                </div>
                                <Button
                                  type="primary"
                                  icon={<SendOutlined />}
                                  onClick={() => {
                                    setSelectedAppForPaperDispatch(
                                      expandedDetailQuery.data || null,
                                    );
                                    setIsPaperDispatchModalOpen(true);
                                  }}
                                  className="bg-teal-600 hover:bg-teal-700 font-bold rounded-xl text-xs"
                                >
                                  Xác nhận đã gửi hồ sơ giấy
                                </Button>
                              </div>
                            ) : null}
                              </>
                            )}
                            {!isOrgBased && expandedDetailQuery.data.checklistProgress
                              ?.length ? (
                              <div className="space-y-1">
                                {expandedDetailQuery.data.checklistProgress.map(
                                  (item) => (
                                    <div
                                      key={item.code}
                                      className="flex items-center justify-between gap-2 text-xs"
                                    >
                                      <span>{item.title || item.code}</span>
                                      <Tag
                                        color={
                                          item.satisfied ? "success" : "warning"
                                        }
                                      >
                                        {item.satisfied
                                          ? "Đã đáp ứng"
                                          : "Còn thiếu"}
                                      </Tag>
                                    </div>
                                  ),
                                )}
                              </div>
                            ) : null}
                            {expandedDetailQuery.data.documents?.length ? (
                              <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
                                <div className="text-xs font-semibold text-slate-700">
                                  Tài liệu và minh chứng đã nộp trực tuyến
                                </div>
                                {expandedDetailQuery.data.documents.map(
                                  (document) => {
                                    const docStatusConfig = document.status ? DOC_STATUS_LABELS[document.status] : null;
                                    const docTitle =
                                      document.title ||
                                      CHECKLIST_CODE_LABELS[document.checklistItemCode || ""] ||
                                      document.checklistItemCode ||
                                      document.documentType ||
                                      "Tài liệu minh chứng";
                                    return (
                                      <div
                                        key={
                                          document._id ||
                                          document.id ||
                                          document.checklistItemCode
                                        }
                                        className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-100 last:border-b-0 pb-1.5 last:pb-0"
                                      >
                                        <div className="flex items-center gap-2">
                                          <span className="font-medium text-slate-800">
                                            {docTitle}
                                          </span>
                                          <Tag color={docStatusConfig?.color || "default"} className="text-[11px]">
                                            {docStatusConfig?.label || document.status || "Đang xử lý"}
                                          </Tag>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                          {document.files.map((file, index) => {
                                            if (!file.url) return null;
                                            const isImage = file.mimeType?.startsWith("image/") || /\.(jpg|jpeg|png|webp)$/i.test(file.url || file.storageKey || "");
                                            return (
                                              <a
                                                key={file.storageKey || index}
                                                href={file.url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-1 text-teal-700 hover:text-teal-800 underline font-medium"
                                              >
                                                {isImage ? `Xem ảnh ${index + 1}` : `Xem tài liệu ${index + 1}`}
                                              </a>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  },
                                )}
                              </div>
                            ) : null}
                            {expandedDetailQuery.data.paperReceipts?.map(
                              (receipt) => {
                                const receiptStatusConfig = receipt.status ? RECEIPT_STATUS_LABELS[receipt.status] : null;
                                return (
                                  <div
                                    key={receipt._id || receipt.id}
                                    className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between">
                                      <span className="font-semibold text-slate-800">
                                        Biên nhận hồ sơ giấy: {receipt.receiptCode}
                                      </span>
                                      <Tag color={receiptStatusConfig?.color || "default"}>
                                        {receiptStatusConfig?.label || receipt.status}
                                      </Tag>
                                    </div>
                                    <div className="text-slate-500">
                                      Thời gian tiếp nhận: {formatDateTime(receipt.receivedAt)}
                                      {receipt.receivedByName ? ` · Người tiếp nhận: ${receipt.receivedByName}` : ""}
                                    </div>
                                    {(receipt.proofPhotos?.length || receipt.proofUrl) && (
                                      <div className="flex items-center gap-2 pt-1">
                                        <span className="text-slate-600 font-medium">Ảnh minh chứng tiếp nhận:</span>
                                        {receipt.proofPhotos?.map((photo, pIdx) => {
                                          const photoUrl = typeof photo === "string" ? photo : (photo as { url?: string })?.url;
                                          if (!photoUrl) return null;
                                          return (
                                            <a key={photoUrl || pIdx} href={photoUrl} target="_blank" rel="noreferrer" className="text-teal-700 underline">
                                              Ảnh {pIdx + 1}
                                            </a>
                                          );
                                        })}
                                        {receipt.proofUrl && !receipt.proofPhotos?.length && (
                                          <a href={receipt.proofUrl} target="_blank" rel="noreferrer" className="text-teal-700 underline">
                                            Xem ảnh biên nhận
                                          </a>
                                        )}
                                      </div>
                                    )}
                                    {receipt.history?.map((event, index) => {
                                      const eventStatusConfig = event.toStatus ? RECEIPT_STATUS_LABELS[event.toStatus] : null;
                                      return (
                                        <div
                                          key={`${event.action}-${event.recordedAt}-${index}`}
                                          className="mt-1 text-slate-600"
                                        >
                                          {event.action} · {eventStatusConfig?.label || event.toStatus} ·{" "}
                                          {formatDateTime(event.recordedAt)}
                                          {event.note ? ` — ${event.note}` : ""}
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              },
                            )}
                          </>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Right: Actions */}
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    {isDraft && (
                      <Link
                        to={`${ROUTES.STUDENT.SCHOLARSHIP_EXPLORE}/${app.campaignId}?draftId=${encodeURIComponent(app.id)}`}
                      >
                        <Button
                          type="primary"
                          className="bg-teal-600 text-xs font-bold rounded-xl h-10 px-5 border-none shadow-2xs"
                        >
                          Tiếp tục hoàn thiện
                        </Button>
                      </Link>
                    )}
                    {isNeedMoreInfo && (
                      <Button
                        type="primary"
                        onClick={() => handleOpenResubmit(app)}
                        className="bg-amber-600 hover:bg-amber-500 text-xs font-bold rounded-xl h-10 px-5 border-none shadow-2xs"
                      >
                        Bổ sung hồ sơ & Gửi lại
                      </Button>
                    )}

                    {isApproved && (
                      <Link to={ROUTES.STUDENT.SCHOLARSHIPS}>
                        <Button
                          type="primary"
                          className="bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold rounded-xl h-10 px-5 border-none shadow-2xs"
                        >
                          Xem học bổng đã cấp
                        </Button>
                      </Link>
                    )}

                    {isRejected && (
                      <Link
                        to={`${ROUTES.STUDENT.SCHOLARSHIP_EXPLORE}/${app.campaignId}`}
                      >
                        <Button className="text-xs font-semibold rounded-xl h-10 px-5">
                          Xem lại chiến dịch
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}

          {filtered.length > PAGE_SIZE && (
            <div className="flex justify-center pt-4">
              <Pagination
                current={currentPage}
                total={filtered.length}
                pageSize={PAGE_SIZE}
                onChange={(page) => setCurrentPage(page)}
                showSizeChanger={false}
              />
            </div>
          )}
        </div>
      )}

      {/* Resubmit Modal */}
      <Modal
        open={Boolean(resubmitTarget)}
        onCancel={handleCloseResubmit}
        footer={null}
        width={600}
        destroyOnHidden
        mask={{ closable: !isResubmitting }}
        title={
          <div className="text-base font-bold text-slate-900">
            Bổ sung thông tin hồ sơ học bổng
          </div>
        }
      >
        {resubmitTarget && (
          <div className="py-2 space-y-4">
            <Alert
              type="warning"
              showIcon
              icon={<ExclamationCircleOutlined />}
              title="Yêu cầu bổ sung hồ sơ"
              description={
                resubmitTarget.reviewNote ||
                "Vui lòng bổ sung đầy đủ thông tin được yêu cầu."
              }
              className="rounded-xl text-xs"
            />

            {resubmitDetailQuery.isError && (
              <Alert
                type="error"
                showIcon
                title="Không tải được hồ sơ của bạn"
                description="Yêu cầu hồ sơ hiện hành không sẵn sàng; vui lòng thử lại."
                action={
                  <Button
                    size="small"
                    onClick={() => void resubmitDetailQuery.refetch()}
                  >
                    Thử lại
                  </Button>
                }
              />
            )}

            <Form form={resubmitForm} layout="vertical" className="space-y-4">
              {requiresFullDossier && (
                <>
                  <div className="font-semibold text-sm text-slate-800">
                    Thông tin người nộp
                  </div>
                  <Form.Item
                    name={["applicantInfo", "fullName"]}
                    label="Họ và tên"
                    rules={[{ required: true, min: 2, max: 120 }]}
                  >
                    <Input maxLength={120} />
                  </Form.Item>
                  <Form.Item
                    name={["applicantInfo", "cccd"]}
                    label="Số CCCD (12 số)"
                    rules={[
                      { required: true, message: "Vui lòng nhập CCCD" },
                      {
                        pattern: /^\d{12}$/,
                        message:
                          "CCCD phải gồm đúng 12 chữ số, không có khoảng trắng",
                      },
                    ]}
                  >
                    <Input inputMode="numeric" maxLength={12} />
                  </Form.Item>
                  <Form.Item
                    name={["applicantInfo", "phone"]}
                    label="Số điện thoại"
                    rules={[
                      {
                        required: true,
                        message: "Vui lòng nhập số điện thoại",
                      },
                      {
                        pattern: /^\d{10}$/,
                        message:
                          "Số điện thoại phải gồm đúng 10 chữ số, không có khoảng trắng",
                      },
                    ]}
                  >
                    <Input inputMode="numeric" maxLength={10} />
                  </Form.Item>
                  <Form.Item name={["applicantInfo", "email"]} label="Email">
                    <Input type="email" maxLength={160} />
                  </Form.Item>
                  <Form.Item
                    name={["applicantInfo", "permanentAddress"]}
                    label="Hộ khẩu thường trú"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={300} />
                  </Form.Item>
                  <Form.Item
                    name={["applicantInfo", "permanentProvince"]}
                    label="Tỉnh/thành nơi thường trú"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={100} />
                  </Form.Item>
                  <Form.Item
                    name={["applicantInfo", "permanentCommune"]}
                    label="Xã/phường nơi thường trú"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={100} />
                  </Form.Item>
                  <div className="font-semibold text-sm text-slate-800">
                    Cập nhật thông tin người giám hộ
                  </div>
                  <Form.Item
                    name={["guardianInfo", "fullName"]}
                    label="Họ tên người giám hộ"
                    rules={[{ required: true, min: 2, max: 120 }]}
                  >
                    <Input maxLength={120} />
                  </Form.Item>
                  <Form.Item
                    name={["guardianInfo", "relationship"]}
                    label="Quan hệ với học sinh"
                    rules={[{ required: true }]}
                  >
                    <Select
                      options={[
                        { value: "FATHER", label: "Cha" },
                        { value: "MOTHER", label: "Mẹ" },
                        { value: "GRANDPARENT", label: "Ông/Bà" },
                        { value: "SIBLING", label: "Anh/Chị/Em" },
                        {
                          value: "LEGAL_GUARDIAN",
                          label: "Người giám hộ hợp pháp",
                        },
                        { value: "OTHER", label: "Khác" },
                      ]}
                    />
                  </Form.Item>
                  <Form.Item
                    name={["guardianInfo", "phone"]}
                    label="Số điện thoại"
                    rules={[
                      { required: true },
                      {
                        pattern: /^\d{10}$/,
                        message:
                          "Số điện thoại phải gồm đúng 10 chữ số, không có khoảng trắng",
                      },
                    ]}
                  >
                    <Input
                      inputMode="numeric"
                      maxLength={10}
                      autoComplete="off"
                    />
                  </Form.Item>
                  <Form.Item
                    name={["guardianInfo", "email"]}
                    label="Email (không bắt buộc)"
                    rules={[{ type: "email" }]}
                  >
                    <Input maxLength={160} autoComplete="off" />
                  </Form.Item>
                  <Form.Item
                    name={["guardianInfo", "occupation"]}
                    label="Nghề nghiệp"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={120} />
                  </Form.Item>
                  <Form.Item
                    name={["guardianInfo", "cccd"]}
                    label="Số CCCD người giám hộ (12 số)"
                    rules={[
                      { required: true },
                      {
                        pattern: /^\d{12}$/,
                        message: "CCCD phải gồm đúng 12 chữ số.",
                      },
                    ]}
                  >
                    <Input
                      inputMode="numeric"
                      maxLength={12}
                      autoComplete="off"
                    />
                  </Form.Item>
                  <Form.Item
                    name={["guardianInfo", "address"]}
                    label="Địa chỉ thường trú người giám hộ"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={300} autoComplete="street-address" />
                  </Form.Item>
                  <div className="font-semibold text-sm text-slate-800">
                    Cập nhật thông tin trường học
                  </div>
                  <Form.Item
                    name={["schoolInfo", "schoolName"]}
                    label="Tên trường"
                    rules={[{ required: true, min: 2, max: 200 }]}
                  >
                    <Input maxLength={200} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "gradeLevel"]}
                    label="Cấp lớp"
                    rules={[{ required: true }]}
                  >
                    <Select
                      options={[
                        { value: "PRE_PRIMARY", label: "Mầm non" },
                        ...Array.from({ length: 12 }, (_, index) => ({
                          value: `GRADE_${index + 1}`,
                          label: `Lớp ${index + 1}`,
                        })),
                        { value: "UNIVERSITY", label: "Đại học" },
                        { value: "COLLEGE", label: "Cao đẳng" },
                      ]}
                    />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "className"]}
                    label="Lớp"
                    rules={[{ required: true, max: 50 }]}
                  >
                    <Input maxLength={50} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "academicYear"]}
                    label="Năm học"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={30} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "province"]}
                    label="Tỉnh/Thành phố"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={100} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "district"]}
                    label="Xã/Phường"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={100} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "principalName"]}
                    label="Họ tên ban giám hiệu"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={120} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "principalTitle"]}
                    label="Chức vụ"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={100} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "homeroomTeacherName"]}
                    label="Họ tên giáo viên chủ nhiệm"
                    rules={[{ required: true, whitespace: true }]}
                  >
                    <Input maxLength={120} />
                  </Form.Item>
                  <Form.Item
                    name={["schoolInfo", "homeroomTeacherPhone"]}
                    label="Số điện thoại giáo viên chủ nhiệm"
                    rules={[
                      { required: true },
                      {
                        pattern: /^\d{10}$/,
                        message: "Nhập đúng 10 chữ số, không có khoảng trắng",
                      },
                    ]}
                  >
                    <Input inputMode="numeric" maxLength={10} />
                  </Form.Item>
                  <Form.Item name="isDisadvantaged" valuePropName="checked">
                    <Checkbox>Thuộc diện khó khăn</Checkbox>
                  </Form.Item>
                  {resubmitIsDisadvantaged && (
                    <Form.Item
                      name="hardshipCategories"
                      label="Diện khó khăn"
                      rules={[{ required: true, type: "array", min: 1 }]}
                    >
                      <Select
                        mode="multiple"
                        options={[
                          { value: "POOR_HOUSEHOLD", label: "Hộ nghèo" },
                          {
                            value: "NEAR_POOR_HOUSEHOLD",
                            label: "Hộ cận nghèo",
                          },
                          { value: "REMOTE_AREA", label: "Vùng sâu, vùng xa" },
                          { value: "ORPHANED", label: "Mồ côi cha mẹ" },
                        ]}
                      />
                    </Form.Item>
                  )}
                  <Form.Item
                    name="hasPovertyCertificate"
                    valuePropName="checked"
                  >
                    <Checkbox>
                      Tôi có giấy chứng nhận hộ nghèo/cận nghèo
                    </Checkbox>
                  </Form.Item>
                </>
              )}

              <Form.Item
                name="statement"
                label={
                  <span className="text-xs font-bold text-slate-700 uppercase">
                    Cập nhật thư nguyện vọng
                  </span>
                }
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: "Vui lòng không để trống thư nguyện vọng",
                  },
                ]}
              >
                <TextArea
                  rows={4}
                  showCount
                  maxLength={3000}
                  className="rounded-xl text-sm"
                />
              </Form.Item>

              {resubmitChecklist.length > 0 && fileList.length > 0 && (
                <Form.Item
                  name="checklistItemCode"
                  label="Loại tài liệu cần bổ sung"
                  rules={[{ required: true }]}
                >
                  <Select
                    options={resubmitChecklist.map((item) => ({
                      value: item.code,
                      label: item.title,
                    }))}
                  />
                </Form.Item>
              )}

              {resubmitDetailQuery.data?.documents?.length ? (
                <Alert
                  type="info"
                  showIcon
                  title={`Hồ sơ hiện có ${resubmitDetailQuery.data.documents.length} nhóm tài liệu`}
                  description="Tải lên tài liệu mới theo yêu cầu bổ sung; tài liệu cũ vẫn được giữ nguyên."
                />
              ) : null}

              <Form.Item
                label={
                  <span className="text-xs font-bold text-slate-700 uppercase">
                    Tải lên tài liệu bổ sung (tùy chọn)
                  </span>
                }
                extra={
                  resubmitHasPovertyCertificate
                    ? "Bạn đã xác nhận diện hộ nghèo/cận nghèo; cần tải lên tệp PDF hoặc ảnh minh chứng nếu hồ sơ chưa có tệp này. Tối đa 10MB/tệp."
                    : "Tải lên tệp PDF hoặc ảnh minh chứng (JPG, PNG, WEBP) nếu Ban quản trị yêu cầu bổ sung giấy tờ — tối đa 10MB/tệp."
                }
              >
                <Upload
                  fileList={fileList}
                  onChange={({ fileList: fl }) => setFileList(fl)}
                  beforeUpload={(file) => {
                    const error = validateScholarshipDocument(file);
                    if (error) {
                      message.error(error);
                      return Upload.LIST_IGNORE;
                    }
                    return false;
                  }}
                  multiple
                  maxCount={5}
                  accept={SCHOLARSHIP_DOCUMENT_ACCEPT}
                  disabled={
                    isResubmitting ||
                    resubmitDetailQuery.isLoading ||
                    resubmitDetailQuery.isError
                  }
                >
                  <Button
                    icon={<UploadOutlined />}
                    className="rounded-xl text-xs font-medium"
                  >
                    Chọn tệp bổ sung
                  </Button>
                </Upload>
              </Form.Item>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <Button
                  onClick={handleCloseResubmit}
                  disabled={isResubmitting}
                  className="rounded-xl"
                >
                  Hủy
                </Button>
                <Button
                  type="primary"
                  onClick={handleResubmit}
                  loading={isResubmitting}
                  disabled={
                    isResubmitting ||
                    resubmitDetailQuery.isLoading ||
                    resubmitDetailQuery.isError
                  }
                  className="bg-amber-600 hover:bg-amber-500 rounded-xl font-semibold px-6 border-none"
                >
                  Gửi lại hồ sơ
                </Button>
              </div>
            </Form>
          </div>
        )}
      </Modal>

      {selectedAppForPaperDispatch && (
        <DeclarePaperDispatchModal
          open={isPaperDispatchModalOpen}
          onClose={() => {
            setIsPaperDispatchModalOpen(false);
            setSelectedAppForPaperDispatch(null);
          }}
          applicationId={selectedAppForPaperDispatch.id}
          applicationCode={selectedAppForPaperDispatch.applicationCode}
          initialValues={{
            carrier: selectedAppForPaperDispatch.paperDispatch?.carrier,
            trackingNumber:
              selectedAppForPaperDispatch.paperDispatch?.trackingNumber,
            sentAt: selectedAppForPaperDispatch.paperDispatch?.sentAt,
          }}
          onSuccess={() => {
            queryClient.invalidateQueries({
              queryKey: scholarshipApplicationKeys.all,
            });
          }}
        />
      )}
    </div>
  );
}
