import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Card,
  Tabs,
  Button,
  Tag,
  Space,
  Form,
  Input,
  Select,
  DatePicker,
  Checkbox,
  Upload,
  Table,
  Modal,
  Alert,
  Descriptions,
  Spin,
  Radio,
  Tooltip,
  message,
} from "antd";
import {
  ArrowLeftOutlined,
  PlayCircleOutlined,
  SaveOutlined,
  SendOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  QuestionCircleOutlined,
  UploadOutlined,
  ExclamationCircleOutlined,
  AuditOutlined,
  FileTextOutlined,
  EyeOutlined,
  SwapOutlined,
  SafetyCertificateOutlined,
  ClockCircleOutlined,
  LockOutlined,
} from "@ant-design/icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  dossierVerificationService,
  dossierVerificationKeys,
} from "../../services/dossierVerification.service";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import { assignmentKeys } from "../../services/verificationAssignment.service";
import { verificationReviewKeys } from "../../services/verificationReview.service";
import { ProvinceSelect } from "../../components/location/ProvinceSelect";
import { WardSelect } from "../../components/location/WardSelect";
import {
  HARDSHIP_CATEGORY_LABELS,
  CONCLUSION_LABELS,
  HANDOVER_STATUS_LABELS,
  HANDOVER_STATUS_COLORS,
  type HandoverStatus,
} from "../../types/dossierVerification";
import { formatGradeLevelVN, GRADE_LEVEL_LABELS } from "../../types/verificationAssignment";
import {
  humanizePriorityText,
  normalizeVnPhone,
  VN_PHONE_REGEX,
  validateIdNumberFormat,
  validateAcademicYearFormat,
  isMinorDob,
} from "../../utils/priorityDisplay";
import { ROUTES } from "../../routes/routePaths";
import VerifierPageHero from "./components/VerifierPageHero";
import dayjs from "dayjs";

const { TextArea } = Input;

const SESSION_METHOD_LABELS: Record<string, string> = {
  DIRECT_EXAMINATION: "Kiểm tra trực tiếp hồ sơ giấy tờ",
  SCHOOL_VISIT: "Xác minh tại nhà trường",
  LOCAL_AUTHORITY_VISIT: "Xác minh tại UBND / Cơ quan địa phương",
  HOME_VISIT: "Khảo sát thực tế tại nơi cư trú",
  PHONE_CALL: "Liên hệ qua điện thoại",
  OTHER: "Phương thức khác",
};

const DOC_VERIFY_METHOD_LABELS: Record<string, string> = {
  DIRECT_EXAMINATION: "Đối chiếu trực tiếp",
  CERTIFIED_COPY: "Bản sao công chứng",
  AUTHORITY_INQUIRY: "Xác nhận địa phương",
  SCHOOL_INQUIRY: "Xác nhận nhà trường",
  OTHER: "Khác",
};

const HARDSHIP_STATUS_OPTIONS = [
  { value: "NOT_ASSESSED", label: "Chưa đánh giá" },
  { value: "VERIFIED", label: "Đã xác minh (Đạt)" },
  { value: "REJECTED", label: "Không đủ căn cứ" },
  { value: "NOT_APPLICABLE", label: "Không áp dụng" },
];

export default function VerifierDossierDetailPage() {
  const { assignmentId } = useParams<{ assignmentId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState("1");
  const [profileForm] = Form.useForm();
  const [guardianForm] = Form.useForm();
  const [schoolForm] = Form.useForm();
  const [notesForm] = Form.useForm();
  const [sessionForm] = Form.useForm();
  const [conclusionForm] = Form.useForm();

  const [draftOverrides, setDraftOverrides] = useState<Record<string, any>>({});
  const [supplementModalOpen, setSupplementModalOpen] = useState(false);
  const [supplementForm] = Form.useForm();

  const [rejectDocModalOpen, setRejectDocModalOpen] = useState(false);
  const [rejectingDocId, setRejectingDocId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const [uploadDocModalOpen, setUploadDocModalOpen] = useState(false);
  const [replacingDoc, setReplacingDoc] = useState<{
    documentId: string;
    title?: string;
    checklistItemCode?: string;
  } | null>(null);
  const [uploadForm] = Form.useForm();
  const [fileList, setFileList] = useState<any[]>([]);

  const { data, isLoading, error } = useQuery({
    queryKey: dossierVerificationKeys.details(assignmentId!),
    queryFn: () => dossierVerificationService.getVerificationDetails(assignmentId!),
    enabled: Boolean(assignmentId),
  });

  const { data: checklistData } = useQuery({
    queryKey: dossierVerificationKeys.checklist(assignmentId!),
    queryFn: () => dossierVerificationService.getCompletionChecklist(assignmentId!),
    enabled: Boolean(assignmentId),
  });

  const { data: verifierMe } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });
  const isManager = verifierMe?.member?.memberRole === "MANAGER";

  const invalidateAllVerification = () => {
    queryClient.invalidateQueries({ queryKey: dossierVerificationKeys.all });
    queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
    queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
  };

  const startMutation = useMutation({
    mutationFn: () => dossierVerificationService.startVerification(assignmentId!),
    onSuccess: () => {
      message.success("Đã bắt đầu thẩm định hồ sơ!");
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Không thể bắt đầu thẩm định"),
  });

  const profileMutation = useMutation({
    mutationFn: (values: any) => dossierVerificationService.updateVerifiedProfile(assignmentId!, values),
    onSuccess: () => {
      message.success("Đã lưu thông tin cá nhân và cư trú!");
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi lưu thông tin cá nhân"),
  });

  const guardianMutation = useMutation({
    mutationFn: (values: any) => dossierVerificationService.updateVerifiedGuardian(assignmentId!, values),
    onSuccess: () => {
      message.success("Đã lưu thông tin người giám hộ!");
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi lưu thông tin người giám hộ"),
  });

  const schoolMutation = useMutation({
    mutationFn: (values: any) => dossierVerificationService.updateVerifiedSchool(assignmentId!, values),
    onSuccess: () => {
      message.success("Đã lưu thông tin trường học!");
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi lưu thông tin trường học"),
  });

  const hardshipMutation = useMutation({
    mutationFn: (values: any) => dossierVerificationService.updateHardshipAssessment(assignmentId!, values),
    onSuccess: () => {
      message.success("Đã lưu đánh giá hoàn cảnh & cập nhật điểm ưu tiên!");
      setDraftOverrides({});
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi lưu đánh giá hoàn cảnh"),
  });

  const docVerifyMutation = useMutation({
    mutationFn: ({
      docId,
      status,
      rejectionReason,
    }: {
      docId: string;
      status: "VERIFIED" | "REJECTED";
      rejectionReason?: string;
    }) => dossierVerificationService.verifyDocument(assignmentId!, docId, { status, rejectionReason }),
    onSuccess: (_res, vars) => {
      message.success("Đã cập nhật trạng thái minh chứng và tính lại điểm!");
      setRejectDocModalOpen(false);
      setRejectReason("");
      setDraftOverrides((prev) => {
        const next: Record<string, any> = {};
        for (const [k, v] of Object.entries(prev)) {
          const refs: string[] = Array.isArray(v?.evidenceDocumentIds) ? v.evidenceDocumentIds.map(String) : [];
          if (!refs.includes(String(vars.docId))) {
            next[k] = v;
          }
        }
        return next;
      });
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi cập nhật minh chứng"),
  });

  const uploadDocMutation = useMutation({
    mutationFn: (formData: FormData) => dossierVerificationService.uploadDocument(assignmentId!, formData),
    onSuccess: () => {
      message.success(
        replacingDoc
          ? "Đã thay thế tài liệu minh chứng (Trạng thái: Chờ kiểm tra)!"
          : "Đã tải lên minh chứng mới (Trạng thái: Chờ kiểm tra)!",
      );
      setUploadDocModalOpen(false);
      setReplacingDoc(null);
      uploadForm.resetFields();
      setFileList([]);
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi tải lên minh chứng"),
  });

  const supplementMutation = useMutation({
    mutationFn: (values: any) => dossierVerificationService.createSupplementRequest(assignmentId!, values),
    onSuccess: () => {
      message.success("Đã gửi yêu cầu bổ sung đến học sinh!");
      setSupplementModalOpen(false);
      supplementForm.resetFields();
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi tạo yêu cầu bổ sung"),
  });

  const sessionMutation = useMutation({
    mutationFn: (values: any) => dossierVerificationService.createVerificationSession(assignmentId!, values),
    onSuccess: () => {
      message.success("Đã lưu biên bản xác minh!");
      sessionForm.resetFields();
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi lưu biên bản"),
  });

  const conclusionMutation = useMutation({
    mutationFn: (values: any) => dossierVerificationService.updateConclusion(assignmentId!, values),
    onSuccess: () => {
      message.success("Đã lưu đề xuất kết luận thẩm định!");
      invalidateAllVerification();
    },
    onError: (err: any) => {
      const msg = err?.message || "Lỗi cập nhật kết luận";
      if (err?.details?.missingFields?.length) {
        Modal.error({
          title: "Không thể kết luận Đủ điều kiện khi thiếu thông tin bắt buộc",
          content: (
            <div className="space-y-2 text-xs">
              <p>Vui lòng hoàn thiện đầy đủ các trường sau trước khi kết luận Đủ điều kiện:</p>
              <ul className="list-disc pl-5 text-rose-700 font-medium space-y-0.5">
                {err.details.missingFields.map((f: string) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
          ),
        });
      } else {
        message.error(msg);
      }
    },
  });

  const watchedUseGuardianPhone = Form.useWatch("useGuardianPhone", profileForm);
  const watchedDob = Form.useWatch("dob", profileForm);
  const watchedProfilePhone = Form.useWatch("phone", profileForm);
  const watchedProposedConclusion = Form.useWatch("proposedConclusion", conclusionForm);

  // Synchronize AntD form fields safely whenever report refreshes from server
  const reportObj = data?.report;
  useEffect(() => {
    if (!reportObj) return;
    profileForm.setFieldsValue({
      fullName: reportObj.verifiedProfile?.fullName,
      dob: reportObj.verifiedProfile?.dob ? dayjs(reportObj.verifiedProfile.dob) : undefined,
      gender: reportObj.verifiedProfile?.gender || undefined,
      idType: reportObj.verifiedProfile?.idType || "CCCD",
      residenceProvinceCode: reportObj.verifiedProfile?.residenceProvinceCode || undefined,
      residenceWardCode: reportObj.verifiedProfile?.residenceWardCode || undefined,
      residenceAddressDetail: reportObj.verifiedProfile?.residenceAddressDetail || undefined,
      phone: reportObj.verifiedProfile?.phone || "",
      useGuardianPhone: Boolean(reportObj.verifiedProfile?.useGuardianPhone),
    });
    guardianForm.setFieldsValue({
      fullName: reportObj.verifiedGuardian?.fullName || "",
      relationship: reportObj.verifiedGuardian?.relationship || undefined,
      phone: reportObj.verifiedGuardian?.phone || "",
      notes: reportObj.verifiedGuardian?.notes || "",
    });
    schoolForm.setFieldsValue({
      schoolName: reportObj.verifiedSchoolInfo?.schoolName || "",
      gradeLevel: reportObj.verifiedSchoolInfo?.gradeLevel || undefined,
      className: reportObj.verifiedSchoolInfo?.className || "",
      academicYear: reportObj.verifiedSchoolInfo?.academicYear || "",
      academicPerformance: reportObj.verifiedSchoolInfo?.academicPerformance || undefined,
      conduct: reportObj.verifiedSchoolInfo?.conduct || undefined,
    });
    notesForm.setFieldsValue({
      familyCircumstancesDetail: reportObj.familyCircumstancesDetail || "",
      academicEffortDetail: reportObj.academicEffortDetail || "",
      supportNeedDetail: reportObj.supportNeedDetail || "",
      verifierNotes: reportObj.verifierNotes === "null" ? "" : reportObj.verifierNotes || "",
    });
    conclusionForm.setFieldsValue({
      proposedConclusion: reportObj.approvedConclusion || reportObj.proposedConclusion || undefined,
      conclusionReason: reportObj.conclusionReason || "",
    });
  }, [reportObj?._id, reportObj?.updatedAt]);

  const submitReviewMutation = useMutation({
    mutationFn: (opts?: { completeAndApprove?: boolean; completeAndSubmitToAdmin?: boolean }) =>
      dossierVerificationService.submitForReview(assignmentId!, opts),
    onSuccess: (res) => {
      if (res.handoverStatus === "SUBMITTED_TO_ADMIN") {
        message.success(
          `Đã hoàn tất thẩm định và gửi kết quả (${res.batchCode || "thành công"}) về Edunity Admin!`,
        );
      } else if (res.verificationStatus === "MANAGER_APPROVED") {
        message.success("Đã hoàn tất thẩm định và chốt kết quả!");
      } else {
        message.success(
          `Đã gửi hồ sơ cho Trưởng nhóm kiểm duyệt! Kết luận đề xuất: ${
            CONCLUSION_LABELS[res.proposedConclusion] || res.proposedConclusion
          }`,
        );
      }
      invalidateAllVerification();
    },
    onError: (err: any) => message.error(err?.message || "Chưa đủ điều kiện hoàn tất thẩm định"),
  });

  if (isLoading) {
    return (
      <div className="flex flex-col justify-center items-center gap-3 h-64">
        <Spin size="large" />
        <span className="text-xs text-[#64748B]">Đang tải dữ liệu hồ sơ xác minh...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Alert
        type="error"
        title="Không thể tải hồ sơ xác minh"
        description={(error as any)?.message || "Bạn không có quyền truy cập hoặc hồ sơ không tồn tại."}
        showIcon
        className="rounded-2xl"
        action={
          <Button onClick={() => navigate("/verifier/scholarship-applications")}>Quay lại danh sách</Button>
        }
      />
    );
  }

  const { assignment, application, campaign, report, supplementRequests, permissions } = data;
  const hardshipDrafts = (report.verifiedHardshipCategories || []).map((h) => ({
    ...h,
    evidenceDocumentIds: Array.isArray(h.evidenceDocumentIds)
      ? h.evidenceDocumentIds.map(String)
      : [],
    ...(draftOverrides[h.categoryKey] || {}),
  }));
  const isReadOnly = !permissions.canEdit;
  const handoverStatus = (report.handoverStatus || "NOT_SUBMITTED") as HandoverStatus;
  const isAlreadyHandedOver = [
    "LOCKED_IN_BATCH",
    "SUBMITTED_TO_ADMIN",
    "ADMIN_REVIEWING",
    "ADMIN_ACCEPTED",
  ].includes(handoverStatus);
  const currentMemberId = verifierMe?.member?.id;
  const isSelfVerifiedByManager =
    isManager &&
    Boolean(currentMemberId) &&
    (!assignment.assignedMembershipId ||
      String(assignment.assignedMembershipId) === String(currentMemberId));
  const isAssignedToOtherStaff =
    isManager &&
    Boolean(assignment.assignedMembershipId) &&
    Boolean(currentMemberId) &&
    String(assignment.assignedMembershipId) !== String(currentMemberId);
  const isStaffPendingReview =
    isAssignedToOtherStaff &&
    (report.verificationStatus === "READY_FOR_REVIEW" ||
      report.verificationStatus === "MANAGER_REVIEWING");

  const STATUS_TAGS: Record<string, { color: string; label: string }> = {
    NOT_STARTED: { color: "default", label: "Chờ tiếp nhận / Chưa bắt đầu" },
    IN_PROGRESS: { color: "processing", label: "Đang thẩm định" },
    NEEDS_SUPPLEMENT: { color: "warning", label: "Cần bổ sung" },
    READY_FOR_REVIEW: { color: "geekblue", label: "Chờ Trưởng nhóm duyệt" },
    REVISION_REQUIRED: { color: "red", label: "Yêu cầu chỉnh sửa" },
    MANAGER_APPROVED: { color: "success", label: "Đã thẩm định" },
  };
  const statusInfo = STATUS_TAGS[report.verificationStatus] || {
    color: "default",
    label: report.verificationStatus,
  };

  const docChecklist = campaign.documentChecklist || [];
  const evidenceRefs = report.evidenceReferences || [];
  const docOptions = evidenceRefs.map((d) => ({
    value: String(d.documentId),
    label: `${d.title || d.checklistItemCode || "Tài liệu"} (${
      d.status === "VERIFIED" ? "Hợp lệ" : d.status === "REJECTED" ? "Từ chối" : "Chờ kiểm tra"
    })`,
  }));

  const getHardshipDisplayMeta = (categoryKey: string) => {
    const key = String(categoryKey || "").toUpperCase();
    const meta = campaign.hardshipMetaMap?.[key];
    const matchedCriterion = (campaign.priorityCriteria || []).find(
      (c: any) =>
        c.enabled !== false &&
        c.sourceField === "HARDSHIP_CATEGORY" &&
        String(c.matchValue || "").toUpperCase() === key,
    );
    return {
      label: HARDSHIP_CATEGORY_LABELS[key] || meta?.label || matchedCriterion?.label || key,
      points: meta?.points ?? (matchedCriterion ? Number(matchedCriterion.points || 0) : null),
      criterionLabel: meta?.criterionLabel || matchedCriterion?.label || null,
    };
  };

  const effectiveUseGuardianPhone =
    watchedUseGuardianPhone !== undefined
      ? Boolean(watchedUseGuardianPhone)
      : Boolean(report.verifiedProfile?.useGuardianPhone);
  const effectiveStudentPhone =
    watchedProfilePhone !== undefined
      ? String(watchedProfilePhone || "").trim()
      : String(report.verifiedProfile?.phone || "").trim();
  const effectiveDob = watchedDob !== undefined ? watchedDob : report.verifiedProfile?.dob || application.applicantInfo?.dob;
  const isGuardianRequired = Boolean(
    isMinorDob(effectiveDob) ||
      effectiveUseGuardianPhone ||
      !effectiveStudentPhone ||
      report.verifiedGuardian?.fullName?.trim() ||
      report.verifiedGuardian?.phone?.trim() ||
      application.guardianInfo?.fullName?.trim() ||
      application.guardianInfo?.phone?.trim() ||
      checklistData?.isGuardianRequired,
  );

  const handleSaveProfileDraft = () => {
    const vals = profileForm.getFieldsValue(true);
    if (vals.idNumber && String(vals.idNumber).trim()) {
      const idErr = validateIdNumberFormat(vals.idType || "CCCD", vals.idNumber);
      if (idErr) {
        message.error(idErr);
        return;
      }
    }
    const cleanPhone = normalizeVnPhone(vals.phone);
    if (cleanPhone && !VN_PHONE_REGEX.test(cleanPhone)) {
      message.error("Số điện thoại học sinh không đúng định dạng Việt Nam (10–11 chữ số, bắt đầu bằng 0)");
      return;
    }
    profileMutation.mutate({
      ...vals,
      dob: vals.dob ? (typeof vals.dob.toISOString === "function" ? vals.dob.toISOString() : vals.dob) : null,
      phone: vals.useGuardianPhone ? "" : cleanPhone,
    });
  };

  const handleSaveGuardianDraft = () => {
    const vals = guardianForm.getFieldsValue(true);
    const cleanPhone = normalizeVnPhone(vals.phone);
    if (cleanPhone && !VN_PHONE_REGEX.test(cleanPhone)) {
      message.error("Số điện thoại người giám hộ không đúng định dạng Việt Nam (10–11 chữ số, bắt đầu bằng 0)");
      return;
    }
    guardianMutation.mutate({ ...vals, phone: cleanPhone });
  };

  const handleSaveSchoolDraft = () => {
    const vals = schoolForm.getFieldsValue(true);
    if (vals.academicYear && String(vals.academicYear).trim()) {
      const yrErr = validateAcademicYearFormat(vals.academicYear);
      if (yrErr) {
        message.error(yrErr);
        return;
      }
    }
    schoolMutation.mutate(vals);
  };

  const handleSaveNotesAndHardship = () => {
    const notesVals = notesForm.getFieldsValue();
    hardshipMutation.mutate({
      categories: hardshipDrafts.map((c) => ({
        categoryKey: c.categoryKey,
        status: c.status,
        evidenceDocumentIds: c.evidenceDocumentIds || [],
        notes: c.notes,
      })),
      ...notesVals,
    });
  };

  const handleOneClickCompleteAndSubmit = async () => {
    const formVals = conclusionForm.getFieldsValue();
    const proposedConclusion = formVals.proposedConclusion || report.proposedConclusion;
    const conclusionReason = (
      formVals.conclusionReason !== undefined
        ? formVals.conclusionReason
        : report.conclusionReason || ""
    ).trim();

    if (!proposedConclusion || !conclusionReason) {
      message.warning("Vui lòng chọn kết luận thẩm định và nhập căn cứ đầy đủ trước khi hoàn tất");
      setActiveTab("3");
      return;
    }

    if (proposedConclusion === "ELIGIBLE" && checklistData) {
      const failedItems = checklistData.checklistItems.filter(
        (i) => i.key !== "CONCLUSION_PROPOSED" && !i.passed,
      );
      if (failedItems.length > 0 || (checklistData.missingFields && checklistData.missingFields.length > 0)) {
        setActiveTab("3");
        Modal.warning({
          title: "Chưa đủ thông tin bắt buộc để hoàn tất thẩm định",
          content: (
            <div className="space-y-2 text-xs">
              <p>Hồ sơ kết luận Đủ điều kiện phải hoàn thiện đầy đủ thông tin và biên bản trước khi gửi:</p>
              <ul className="list-disc pl-5 text-rose-700 font-medium space-y-1">
                {failedItems.map((it) => (
                  <li key={it.key}>
                    <strong>{it.label}:</strong> {it.note}
                  </li>
                ))}
              </ul>
            </div>
          ),
          okText: "Tôi đã hiểu",
        });
        return;
      }
    }

    const needsConclusionSave =
      proposedConclusion !== report.proposedConclusion ||
      conclusionReason !== (report.conclusionReason || "").trim();

    if (needsConclusionSave) {
      await conclusionMutation.mutateAsync({
        proposedConclusion,
        conclusionReason,
      });
    }

    Modal.confirm({
      title: "Hoàn tất thẩm định và gửi kết quả về Edunity?",
      icon: <ExclamationCircleOutlined />,
      content:
        "Hệ thống sẽ kiểm tra điều kiện hoàn tất, chốt báo cáo thẩm định, khóa đợt bàn giao và gửi kết quả ngay về Edunity Admin để đối chiếu. Sau khi gửi, hồ sơ sẽ chuyển sang chế độ chỉ xem.",
      okText: "Hoàn tất & Gửi về Edunity",
      cancelText: "Hủy",
      okButtonProps: { className: "bg-emerald-600 hover:bg-emerald-700" },
      onOk: () => submitReviewMutation.mutate({ completeAndSubmitToAdmin: true }),
    });
  };

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        icon={<SafetyCertificateOutlined />}
        parents={[{ label: "Hồ sơ học bổng", to: ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS }]}
        crumb={application.applicationCode || "Chi tiết hồ sơ"}
        title={report.verifiedProfile?.fullName || application.applicantInfo?.fullName || "Hồ sơ học sinh"}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-[#64748B]">
            <span className="font-mono font-bold text-[#0F766E]">
              {application.applicationCode || "HỒ SƠ HỌC BỔNG"}
            </span>
            <span>•</span>
            <span>
              Chiến dịch: <strong className="text-[#163B40]">{campaign.title}</strong>
            </span>
            <span>•</span>
            <span>
              Phụ trách:{" "}
              <strong className="text-[#0F766E]">
                {assignment.assignedStaffName || "Quản lý trực tiếp thẩm định"}
              </strong>
            </span>
            <Tag color={statusInfo.color} className="m-0">{statusInfo.label}</Tag>
            {handoverStatus !== "NOT_SUBMITTED" && (
              <Tag color={HANDOVER_STATUS_COLORS[handoverStatus] || "default"} className="m-0">
                {HANDOVER_STATUS_LABELS[handoverStatus] || handoverStatus}
              </Tag>
            )}
            {assignment.deadlineAt && (
              <Tag
                color={assignment.isOverdue ? "red" : "blue"}
                icon={<ClockCircleOutlined />}
                className="m-0"
              >
                Hạn: {dayjs(assignment.deadlineAt).format("DD/MM/YYYY")}
                {assignment.isOverdue ? " (Quá hạn)" : ""}
              </Tag>
            )}
            {(report.approvedConclusion || report.proposedConclusion) && (
              <Tag
                color={
                  (report.approvedConclusion || report.proposedConclusion) === "ELIGIBLE"
                    ? "green"
                    : (report.approvedConclusion || report.proposedConclusion) === "INELIGIBLE"
                    ? "red"
                    : "gold"
                }
                className="m-0"
              >
                Kết luận:{" "}
                {CONCLUSION_LABELS[
                  (report.approvedConclusion || report.proposedConclusion) as string
                ] || report.approvedConclusion || report.proposedConclusion}
              </Tag>
            )}
          </div>
        }
        extra={
          <Space wrap>
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate(ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS)}
              className="rounded-xl"
            >
              Quay lại
            </Button>

            {report.verificationStatus === "NOT_STARTED" && permissions.canEdit && (
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                className="rounded-xl font-semibold"
                loading={startMutation.isPending}
                onClick={() => startMutation.mutate()}
              >
                Bắt đầu thẩm định
              </Button>
            )}

            {permissions.canEdit && (
              <Button
                icon={<QuestionCircleOutlined />}
                onClick={() => setSupplementModalOpen(true)}
                className="rounded-xl"
              >
                Yêu cầu bổ sung
              </Button>
            )}

            {isStaffPendingReview && !isAlreadyHandedOver && (
              <Button
                type="primary"
                icon={<SafetyCertificateOutlined />}
                className="rounded-xl font-semibold"
                onClick={() =>
                  navigate(ROUTES.VERIFIER.REVIEW_DETAIL.replace(":reportId", report._id))
                }
              >
                Kiểm duyệt kết quả
              </Button>
            )}

            {isSelfVerifiedByManager &&
              !isAlreadyHandedOver &&
              (permissions.canEdit ||
                report.verificationStatus === "READY_FOR_REVIEW" ||
                report.verificationStatus === "MANAGER_APPROVED") && (
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  className="rounded-xl font-semibold"
                  loading={submitReviewMutation.isPending || conclusionMutation.isPending}
                  onClick={handleOneClickCompleteAndSubmit}
                >
                  Hoàn tất thẩm định và gửi kết quả về Edunity
                </Button>
              )}

            {isAssignedToOtherStaff &&
              !isAlreadyHandedOver &&
              report.verificationStatus === "MANAGER_APPROVED" && (
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  className="rounded-xl font-semibold"
                  loading={submitReviewMutation.isPending || conclusionMutation.isPending}
                  onClick={handleOneClickCompleteAndSubmit}
                >
                  Gửi kết quả về Edunity
                </Button>
              )}

            {!isManager && permissions.canEdit && (
              <Button
                type="primary"
                icon={<SendOutlined />}
                className="rounded-xl font-semibold"
                loading={submitReviewMutation.isPending}
                disabled={!checklistData?.canSubmit}
                onClick={() =>
                  Modal.confirm({
                    title: "Gửi hồ sơ cho Trưởng nhóm kiểm duyệt?",
                    icon: <ExclamationCircleOutlined />,
                    content:
                      "Sau khi gửi, hồ sơ sẽ tạm khóa để Trưởng nhóm kiểm tra và chốt kết quả gửi về Edunity.",
                    okText: "Gửi kiểm duyệt",
                    cancelText: "Hủy",
                    onOk: () => submitReviewMutation.mutate(undefined),
                  })
                }
              >
                Gửi Trưởng nhóm duyệt
              </Button>
            )}
          </Space>
        }
      />

      {/* Summary Metrics Strip */}
      <Card className="shadow-sm border-[#D6E5E2] rounded-2xl">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <span className="text-slate-400 block">Tiêu chí hoàn tất:</span>
            <span className="font-semibold text-slate-700">
              {checklistData?.checklistItems.filter((i) => i.passed).length || 0} /{" "}
              {checklistData?.checklistItems.length || 0} mục đạt
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Điểm ưu tiên tự động:</span>
            <span className="font-bold text-teal-700 text-sm">
              {report.approvedPriorityScore ?? report.priorityAssessment?.proposedTotalScore ?? 0} điểm
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Minh chứng & Biên bản:</span>
            <span className="font-semibold text-slate-700">
              {evidenceRefs.filter((e) => e.status === "VERIFIED").length}/{evidenceRefs.length} minh chứng hợp lệ ·{" "}
              {report.verificationSessions?.length || 0} biên bản
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Yêu cầu bổ sung mở:</span>
            <span className="font-semibold text-slate-700">
              {supplementRequests.filter((r) => r.status === "OPEN").length} đang chờ
            </span>
          </div>
        </div>
      </Card>

      {/* Banners for Admin Revision or Read-Only Locked */}
      {handoverStatus === "ADMIN_REVISION_REQUIRED" && report.adminRevisionReason && (
        <Alert
          type="error"
          showIcon
          className="rounded-2xl"
          title="Edunity yêu cầu chỉnh sửa lại hồ sơ"
          description={report.adminRevisionReason}
        />
      )}
      {isReadOnly && (
        <Alert
          type={isAlreadyHandedOver ? "success" : "info"}
          showIcon
          icon={<LockOutlined />}
          className="rounded-2xl"
          title={
            isAlreadyHandedOver
              ? "Hồ sơ đã hoàn tất thẩm định và gửi kết quả về Edunity"
              : "Hồ sơ đang ở chế độ chỉ xem"
          }
          description={
            isAlreadyHandedOver
              ? "Thông tin đã được khóa để đảm bảo tính minh bạch khi xét duyệt. Chỉ mở lại chỉnh sửa khi Edunity yêu cầu điều chỉnh."
              : "Hồ sơ đang chờ kiểm duyệt hoặc đã chốt kết quả."
          }
        />
      )}

      {/* 3-TAB VERIFICATION WORKSPACE */}
      <Card className="shadow-sm border-[#D6E5E2] rounded-2xl">
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          size="large"
          items={[
            {
              key: "1",
              label: (
                <span>
                  <AuditOutlined /> 1. Thông tin hồ sơ
                </span>
              ),
              children: (
                <div className="space-y-6">
                  {/* Student original registration summary */}
                  <Descriptions
                    title="Thông tin học sinh đăng ký ban đầu"
                    bordered
                    size="small"
                    column={{ xs: 1, sm: 2 }}
                  >
                    <Descriptions.Item label="Họ và tên">{application.applicantInfo?.fullName || "—"}</Descriptions.Item>
                    <Descriptions.Item label="Ngày sinh">
                      {application.applicantInfo?.dob
                        ? dayjs(application.applicantInfo.dob).format("DD/MM/YYYY")
                        : "—"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Số điện thoại">{application.applicantInfo?.phone || "—"}</Descriptions.Item>
                    <Descriptions.Item label="Địa phương cư trú">
                      {[
                        application.applicantInfo?.residenceAddressDetail,
                        application.applicantInfo?.residenceWardName,
                        application.applicantInfo?.residenceProvinceName,
                      ]
                        .filter(Boolean)
                        .join(", ") || "—"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Trường đang học">
                      {application.schoolInfo?.schoolName || "—"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Khối / Lớp">
                      {formatGradeLevelVN(application.schoolInfo?.gradeLevel)}
                      {application.schoolInfo?.className ? ` — Lớp ${application.schoolInfo.className}` : ""}
                    </Descriptions.Item>
                    <Descriptions.Item label="Người giám hộ">
                      {application.guardianInfo?.fullName || "—"} · {application.guardianInfo?.phone || "—"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Nguyện vọng học sinh">
                      <span className="italic text-slate-600">
                        {application.statement || "Không có nội dung thêm."}
                      </span>
                    </Descriptions.Item>
                  </Descriptions>

                  {/* 1A: Verified Profile & Residence */}
                  <Card
                    size="small"
                    className="bg-slate-50/60 border-slate-200"
                    title="Đối chiếu thông tin cá nhân & nơi cư trú"
                    extra={<span className="text-xs text-rose-600 font-medium">* Bắt buộc hoàn thiện khi kết luận Đủ điều kiện</span>}
                  >
                    <Form
                      form={profileForm}
                      layout="vertical"
                      initialValues={{
                        fullName: report.verifiedProfile?.fullName,
                        dob: report.verifiedProfile?.dob ? dayjs(report.verifiedProfile.dob) : undefined,
                        gender: report.verifiedProfile?.gender,
                        idType: report.verifiedProfile?.idType || "CCCD",
                        residenceProvinceCode: report.verifiedProfile?.residenceProvinceCode,
                        residenceWardCode: report.verifiedProfile?.residenceWardCode,
                        residenceAddressDetail: report.verifiedProfile?.residenceAddressDetail,
                        phone: report.verifiedProfile?.phone,
                        useGuardianPhone: Boolean(report.verifiedProfile?.useGuardianPhone),
                      }}
                      disabled={isReadOnly}
                      onFinish={(values) => {
                        const cleanPhone = normalizeVnPhone(values.phone);
                        profileMutation.mutate({
                          ...values,
                          dob: values.dob ? (typeof values.dob.toISOString === "function" ? values.dob.toISOString() : values.dob) : null,
                          phone: values.useGuardianPhone ? "" : cleanPhone,
                        });
                      }}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Form.Item
                          name="fullName"
                          label="Họ và tên"
                          rules={[
                            { required: true, whitespace: true, message: "Vui lòng nhập họ và tên" },
                            { min: 2, message: "Họ và tên phải có ít nhất 2 ký tự" },
                          ]}
                        >
                          <Input placeholder="Nhập đầy đủ họ và tên" />
                        </Form.Item>
                        <Form.Item
                          name="dob"
                          label="Ngày sinh"
                          rules={[{ required: true, message: "Vui lòng chọn ngày sinh" }]}
                        >
                          <DatePicker
                            className="w-full"
                            format="DD/MM/YYYY"
                            disabledDate={(d) => Boolean(d && d.isAfter(dayjs(), "day"))}
                          />
                        </Form.Item>
                        <Form.Item
                          name="gender"
                          label="Giới tính"
                          rules={[{ required: true, message: "Vui lòng chọn giới tính" }]}
                        >
                          <Select
                            placeholder="Chọn giới tính"
                            options={[
                              { value: "MALE", label: "Nam" },
                              { value: "FEMALE", label: "Nữ" },
                              { value: "OTHER", label: "Khác" },
                            ]}
                          />
                        </Form.Item>
                        <Form.Item
                          name="idType"
                          label="Loại giấy tờ định danh"
                          rules={[{ required: true, message: "Vui lòng chọn loại giấy tờ định danh" }]}
                        >
                          <Select
                            onChange={() => {
                              if (profileForm.getFieldValue("idNumber")) {
                                profileForm.validateFields(["idNumber"]).catch(() => {});
                              }
                            }}
                            options={[
                              { value: "CCCD", label: "Căn cước công dân / Thẻ căn cước" },
                              { value: "PERSONAL_ID", label: "Mã định danh cá nhân (chưa có CCCD)" },
                              { value: "BIRTH_CERTIFICATE", label: "Giấy khai sinh" },
                              { value: "PASSPORT", label: "Hộ chiếu" },
                              { value: "OTHER", label: "Giấy tờ định danh hợp lệ khác" },
                            ]}
                          />
                        </Form.Item>
                        <Form.Item
                          name="idNumber"
                          label="Số CCCD / Giấy tờ định danh"
                          required
                          dependencies={["idType"]}
                          rules={[
                            {
                              validator: (_, value) => {
                                const trimmed = String(value || "").trim();
                                if (!trimmed) {
                                  if (report.verifiedProfile?.idNumberMasked) {
                                    return Promise.resolve();
                                  }
                                  return Promise.reject(
                                    new Error("Vui lòng nhập số CCCD hoặc mã định danh / giấy tờ hợp lệ"),
                                  );
                                }
                                const idErr = validateIdNumberFormat(profileForm.getFieldValue("idType"), trimmed);
                                return idErr ? Promise.reject(new Error(idErr)) : Promise.resolve();
                              },
                            },
                          ]}
                        >
                          <Input
                            placeholder={
                              report.verifiedProfile?.idNumberMasked
                                ? `Đã lưu: ${report.verifiedProfile.idNumberMasked} (nhập mới nếu cần đổi)`
                                : "VD: 079208001234 hoặc mã định danh"
                            }
                          />
                        </Form.Item>
                        <div>
                          <Form.Item
                            name="phone"
                            label="Số điện thoại liên hệ"
                            required={!effectiveUseGuardianPhone}
                            dependencies={["useGuardianPhone"]}
                            className="mb-1"
                            rules={[
                              {
                                validator: (_, value) => {
                                  if (profileForm.getFieldValue("useGuardianPhone")) {
                                    return Promise.resolve();
                                  }
                                  const cleaned = normalizeVnPhone(value);
                                  if (!cleaned) {
                                    return Promise.reject(
                                      new Error("Nhập số điện thoại hoặc chọn dùng SĐT người giám hộ bên dưới"),
                                    );
                                  }
                                  if (!VN_PHONE_REGEX.test(cleaned)) {
                                    return Promise.reject(
                                      new Error("Số điện thoại không đúng định dạng Việt Nam (10–11 số, bắt đầu bằng 0)"),
                                    );
                                  }
                                  return Promise.resolve();
                                },
                              },
                            ]}
                          >
                            <Input
                              disabled={isReadOnly || effectiveUseGuardianPhone}
                              placeholder={
                                effectiveUseGuardianPhone
                                  ? "Đang dùng SĐT của người giám hộ"
                                  : "VD: 0901234567"
                              }
                            />
                          </Form.Item>
                          <Form.Item name="useGuardianPhone" valuePropName="checked" className="mb-0">
                            <Checkbox
                              onChange={(e) => {
                                if (e.target.checked) {
                                  profileForm.setFieldValue("phone", "");
                                }
                                profileForm.validateFields(["phone"]).catch(() => {});
                              }}
                            >
                              <span className="text-xs text-slate-600">
                                Học sinh chưa có SĐT riêng (dùng SĐT người giám hộ)
                              </span>
                            </Checkbox>
                          </Form.Item>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-2">
                        <Form.Item
                          name="residenceProvinceCode"
                          label="Tỉnh / Thành phố cư trú"
                          rules={[{ required: true, message: "Vui lòng chọn Tỉnh/Thành phố" }]}
                        >
                          <ProvinceSelect
                            onChange={(val) => {
                              profileForm.setFieldsValue({
                                residenceProvinceCode: val,
                                residenceWardCode: undefined,
                              });
                            }}
                          />
                        </Form.Item>
                        <Form.Item
                          noStyle
                          shouldUpdate={(prev, cur) => prev.residenceProvinceCode !== cur.residenceProvinceCode}
                        >
                          {({ getFieldValue }) => (
                            <Form.Item
                              name="residenceWardCode"
                              label="Xã / Phường cư trú"
                              rules={[{ required: true, message: "Vui lòng chọn Xã/Phường" }]}
                            >
                              <WardSelect provinceCode={getFieldValue("residenceProvinceCode")} />
                            </Form.Item>
                          )}
                        </Form.Item>
                        <Form.Item
                          name="residenceAddressDetail"
                          label="Địa chỉ chi tiết"
                          rules={[
                            { required: true, whitespace: true, message: "Vui lòng nhập địa chỉ chi tiết" },
                            { min: 3, message: "Địa chỉ chi tiết phải có ít nhất 3 ký tự" },
                          ]}
                        >
                          <Input placeholder="Thôn, xóm, số nhà, tên đường..." />
                        </Form.Item>
                      </div>

                      {!isReadOnly && (
                        <Space wrap>
                          <Button
                            type="primary"
                            htmlType="submit"
                            icon={<SaveOutlined />}
                            loading={profileMutation.isPending}
                            className="bg-teal-600"
                          >
                            Lưu thông tin cá nhân
                          </Button>
                          <Button
                            type="default"
                            icon={<SaveOutlined />}
                            loading={profileMutation.isPending}
                            onClick={handleSaveProfileDraft}
                          >
                            Lưu nháp
                          </Button>
                        </Space>
                      )}
                    </Form>
                  </Card>

                  {/* 1B: Guardian + School */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <Card
                      size="small"
                      className="bg-slate-50/60 border-slate-200"
                      title="Thông tin người giám hộ"
                      extra={
                        isGuardianRequired ? (
                          <Tag color="red" className="m-0">Bắt buộc</Tag>
                        ) : (
                          <Tag color="default" className="m-0">Nếu áp dụng</Tag>
                        )
                      }
                    >
                      <Form
                        form={guardianForm}
                        layout="vertical"
                        initialValues={{
                          fullName: report.verifiedGuardian?.fullName,
                          relationship: report.verifiedGuardian?.relationship,
                          phone: report.verifiedGuardian?.phone,
                          notes: report.verifiedGuardian?.notes,
                        }}
                        disabled={isReadOnly}
                        onFinish={(values) =>
                          guardianMutation.mutate({
                            ...values,
                            phone: normalizeVnPhone(values.phone),
                          })
                        }
                      >
                        <Form.Item
                          name="fullName"
                          label="Họ tên người giám hộ"
                          rules={
                            isGuardianRequired
                              ? [
                                  { required: true, whitespace: true, message: "Vui lòng nhập họ tên người giám hộ" },
                                  { min: 2, message: "Họ tên phải có ít nhất 2 ký tự" },
                                ]
                              : []
                          }
                        >
                          <Input placeholder="Nhập họ tên cha/mẹ hoặc người nuôi dưỡng" />
                        </Form.Item>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <Form.Item
                            name="relationship"
                            label="Quan hệ với học sinh"
                            rules={
                              isGuardianRequired
                                ? [{ required: true, message: "Vui lòng chọn quan hệ" }]
                                : []
                            }
                          >
                            <Select
                              placeholder="Chọn quan hệ"
                              options={[
                                { value: "FATHER", label: "Cha" },
                                { value: "MOTHER", label: "Mẹ" },
                                { value: "GRANDPARENT", label: "Ông / Bà" },
                                { value: "GRANDFATHER", label: "Ông" },
                                { value: "GRANDMOTHER", label: "Bà" },
                                { value: "SIBLING", label: "Anh / Chị / Em" },
                                { value: "LEGAL_GUARDIAN", label: "Người giám hộ hợp pháp" },
                                { value: "OTHER", label: "Khác" },
                              ]}
                            />
                          </Form.Item>
                          <Form.Item
                            name="phone"
                            label="Số điện thoại người giám hộ"
                            required={isGuardianRequired}
                            rules={[
                              {
                                validator: (_, value) => {
                                  const cleaned = normalizeVnPhone(value);
                                  if (!cleaned) {
                                    return isGuardianRequired
                                      ? Promise.reject(new Error("Vui lòng nhập SĐT người giám hộ"))
                                      : Promise.resolve();
                                  }
                                  if (!VN_PHONE_REGEX.test(cleaned)) {
                                    return Promise.reject(
                                      new Error("SĐT không hợp lệ (10–11 chữ số, bắt đầu bằng 0)"),
                                    );
                                  }
                                  return Promise.resolve();
                                },
                              },
                            ]}
                          >
                            <Input placeholder="VD: 0987654321" />
                          </Form.Item>
                        </div>
                        <Form.Item name="notes" label="Ghi chú">
                          <Input placeholder="Nghề nghiệp, hoàn cảnh người nuôi dưỡng..." />
                        </Form.Item>
                        {!isReadOnly && (
                          <Space wrap>
                            <Button
                              type="primary"
                              htmlType="submit"
                              icon={<SaveOutlined />}
                              loading={guardianMutation.isPending}
                              className="bg-teal-600"
                            >
                              Lưu người giám hộ
                            </Button>
                            <Button
                              type="default"
                              icon={<SaveOutlined />}
                              loading={guardianMutation.isPending}
                              onClick={handleSaveGuardianDraft}
                            >
                              Lưu nháp
                            </Button>
                          </Space>
                        )}
                      </Form>
                    </Card>

                    <Card
                      size="small"
                      className="bg-slate-50/60 border-slate-200"
                      title="Thông tin trường học"
                      extra={<Tag color="red" className="m-0">Bắt buộc</Tag>}
                    >
                      <Form
                        form={schoolForm}
                        layout="vertical"
                        initialValues={{
                          schoolName: report.verifiedSchoolInfo?.schoolName,
                          gradeLevel: report.verifiedSchoolInfo?.gradeLevel,
                          className: report.verifiedSchoolInfo?.className,
                          academicYear: report.verifiedSchoolInfo?.academicYear,
                          academicPerformance: report.verifiedSchoolInfo?.academicPerformance,
                          conduct: report.verifiedSchoolInfo?.conduct,
                          achievements: report.verifiedSchoolInfo?.achievements,
                        }}
                        disabled={isReadOnly}
                        onFinish={(values) => schoolMutation.mutate(values)}
                      >
                        <Form.Item
                          name="schoolName"
                          label="Tên trường học"
                          rules={[
                            { required: true, whitespace: true, message: "Vui lòng nhập tên trường học" },
                            { min: 2, message: "Tên trường học phải có ít nhất 2 ký tự" },
                          ]}
                        >
                          <Input placeholder="VD: Trường THPT Đồng Yên" />
                        </Form.Item>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <Form.Item
                            name="gradeLevel"
                            label="Cấp lớp"
                            rules={[{ required: true, message: "Vui lòng chọn cấp lớp" }]}
                          >
                            <Select
                              placeholder="Chọn cấp lớp"
                              options={Object.entries(GRADE_LEVEL_LABELS).map(([k, lbl]) => ({
                                value: k,
                                label: lbl,
                              }))}
                            />
                          </Form.Item>
                          <Form.Item
                            name="className"
                            label="Tên lớp"
                            rules={[{ required: true, whitespace: true, message: "Vui lòng nhập tên lớp" }]}
                          >
                            <Input placeholder="VD: 12A1" />
                          </Form.Item>
                          <Form.Item
                            name="academicYear"
                            label="Năm học"
                            required
                            rules={[
                              {
                                validator: (_, value) => {
                                  const yrErr = validateAcademicYearFormat(value);
                                  return yrErr ? Promise.reject(new Error(yrErr)) : Promise.resolve();
                                },
                              },
                            ]}
                          >
                            <Input placeholder="VD: 2026-2027" />
                          </Form.Item>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <Form.Item name="academicPerformance" label="Học lực">
                            <Select
                              allowClear
                              placeholder="Chọn học lực"
                              options={[
                                { value: "EXCELLENT", label: "Xuất sắc" },
                                { value: "GOOD", label: "Giỏi / Tốt" },
                                { value: "FAIR", label: "Khá" },
                                { value: "AVERAGE", label: "Trung bình / Đạt" },
                              ]}
                            />
                          </Form.Item>
                          <Form.Item name="conduct" label="Hạnh kiểm">
                            <Select
                              allowClear
                              placeholder="Chọn hạnh kiểm"
                              options={[
                                { value: "GOOD", label: "Tốt" },
                                { value: "FAIR", label: "Khá" },
                                { value: "AVERAGE", label: "Đạt" },
                              ]}
                            />
                          </Form.Item>
                        </div>
                        {!isReadOnly && (
                          <Space wrap>
                            <Button
                              type="primary"
                              htmlType="submit"
                              icon={<SaveOutlined />}
                              loading={schoolMutation.isPending}
                              className="bg-teal-600"
                            >
                              Lưu trường học
                            </Button>
                            <Button
                              type="default"
                              icon={<SaveOutlined />}
                              loading={schoolMutation.isPending}
                              onClick={handleSaveSchoolDraft}
                            >
                              Lưu nháp
                            </Button>
                          </Space>
                        )}
                      </Form>
                    </Card>
                  </div>

                  <div className="flex justify-end">
                    <Button type="primary" className="bg-teal-600" onClick={() => setActiveTab("2")}>
                      Tiếp theo: Xác minh hoàn cảnh & Minh chứng →
                    </Button>
                  </div>
                </div>
              ),
            },
            {
              key: "2",
              label: (
                <span>
                  <SafetyCertificateOutlined /> 2. Xác minh hoàn cảnh
                </span>
              ),
              children: (
                <div className="space-y-6">
                  {/* A. Dynamic Hardship Criteria Assessment */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-800 m-0">
                          Đánh giá tiêu chí ưu tiên của chiến dịch
                        </h3>
                        <p className="text-xs text-slate-500 m-0">
                          Điểm ưu tiên được tính tự động trên Backend chỉ khi tiêu chí được xác nhận &quot;Đã xác minh&quot; kèm căn cứ/minh chứng hợp lệ.
                        </p>
                      </div>
                      <Tag color="teal" className="text-sm px-3 py-1 font-bold self-start">
                        Điểm hiện tại: {report.priorityAssessment?.proposedTotalScore || 0} điểm
                      </Tag>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {hardshipDrafts.map((item) => {
                        const meta = getHardshipDisplayMeta(item.categoryKey);
                        const linkedDocs = evidenceRefs.filter((d) =>
                          (item.evidenceDocumentIds || []).includes(String(d.documentId)),
                        );
                        return (
                          <Card
                            key={item.categoryKey}
                            size="small"
                            className={`border ${
                              item.status === "VERIFIED"
                                ? "border-emerald-300 bg-emerald-50/40"
                                : "border-slate-200 bg-slate-50/40"
                            }`}
                          >
                            <div className="space-y-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="font-semibold text-slate-800 text-sm">{meta.label}</div>
                                  {meta.criterionLabel && meta.criterionLabel !== meta.label && (
                                    <div className="text-xs text-slate-500">{meta.criterionLabel}</div>
                                  )}
                                </div>
                                {meta.points !== null && (() => {
                                  const matchedBreakdown = (report.priorityAssessment?.scoreBreakdown || []).find(
                                    (b) => String(b.criterionCode || "").toUpperCase() === String(item.categoryKey || "").toUpperCase(),
                                  );
                                  const awarded = matchedBreakdown?.awardedPoints ?? 0;
                                  const bStatus = matchedBreakdown?.verificationStatus;
                                  return (
                                    <Tag color={bStatus === "VERIFIED" ? "green" : bStatus === "EXCLUSIVE_EXCLUDED" ? "orange" : "default"}>
                                      {bStatus === "VERIFIED"
                                        ? `Đạt +${awarded} / ${meta.points} điểm`
                                        : `0 / ${meta.points} điểm`}
                                    </Tag>
                                  );
                                })()}
                              </div>

                              <Select
                                size="small"
                                className="w-full"
                                disabled={isReadOnly}
                                value={item.status}
                                options={HARDSHIP_STATUS_OPTIONS}
                                onChange={(val) => {
                                  setDraftOverrides((prev) => {
                                    const next: Record<string, any> = {
                                      ...prev,
                                      [item.categoryKey]: {
                                        ...(prev[item.categoryKey] || {}),
                                        status: val,
                                      },
                                    };
                                    if (val === "VERIFIED") {
                                      const upperKey = String(item.categoryKey || "").toUpperCase();
                                      if (upperKey === "POOR_HOUSEHOLD" || upperKey === "NEAR_POOR_HOUSEHOLD") {
                                        const oppKey =
                                          upperKey === "POOR_HOUSEHOLD"
                                            ? "NEAR_POOR_HOUSEHOLD"
                                            : "POOR_HOUSEHOLD";
                                        const oppDraft = hardshipDrafts.find(
                                          (d) => String(d.categoryKey || "").toUpperCase() === oppKey,
                                        );
                                        if (oppDraft && oppDraft.status === "VERIFIED") {
                                          next[oppKey] = {
                                            ...(prev[oppKey] || {}),
                                            status: "NOT_APPLICABLE",
                                            evidenceDocumentIds: [],
                                          };
                                          message.info(
                                            "Đã tự động bỏ chọn tiêu chí đối lập (Hộ nghèo / Hộ cận nghèo) do quy tắc loại trừ lẫn nhau.",
                                          );
                                        }
                                      }
                                    }
                                    return next;
                                  });
                                }}
                              />

                              <Select
                                mode="multiple"
                                size="small"
                                className="w-full"
                                allowClear
                                disabled={isReadOnly}
                                placeholder="Gắn minh chứng chứng minh tiêu chí (nếu có)"
                                value={item.evidenceDocumentIds || []}
                                options={docOptions}
                                onChange={(vals) => {
                                  setDraftOverrides((prev) => ({
                                    ...prev,
                                    [item.categoryKey]: {
                                      ...(prev[item.categoryKey] || {}),
                                      evidenceDocumentIds: vals,
                                    },
                                  }));
                                }}
                              />

                              <Input
                                size="small"
                                disabled={isReadOnly}
                                placeholder="Căn cứ xác minh (VD: Sổ hộ nghèo số..., Biên bản UBND xã...)"
                                value={item.notes || ""}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDraftOverrides((prev) => ({
                                    ...prev,
                                    [item.categoryKey]: {
                                      ...(prev[item.categoryKey] || {}),
                                      notes: val,
                                    },
                                  }));
                                }}
                              />

                              {item.status === "VERIFIED" && linkedDocs.length === 0 && !item.notes?.trim() && (
                                <div className="text-[11px] text-amber-700">
                                  Lưu ý: Nên gắn tài liệu minh chứng hoặc ghi rõ căn cứ xác minh.
                                </div>
                              )}
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  </div>

                  {/* B. Evidence Management (PDF, JPG, JPEG, PNG) */}
                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-800 m-0">
                          Tài liệu minh chứng (PDF, JPG, PNG)
                        </h3>
                        <p className="text-xs text-slate-500 m-0">
                          Tải lên, xem trước, thay thế và xác nhận tính hợp lệ của tài liệu minh chứng.
                        </p>
                      </div>
                      {!isReadOnly && (
                        <Button
                          type="primary"
                          icon={<UploadOutlined />}
                          className="bg-teal-600"
                          onClick={() => {
                            setReplacingDoc(null);
                            uploadForm.resetFields();
                            setFileList([]);
                            setUploadDocModalOpen(true);
                          }}
                        >
                          Tải lên minh chứng
                        </Button>
                      )}
                    </div>

                    <Table
                      size="small"
                      scroll={{ x: 680 }}
                      dataSource={evidenceRefs}
                      rowKey="documentId"
                      pagination={false}
                      locale={{ emptyText: "Chưa có tài liệu minh chứng nào được tải lên" }}
                      columns={[
                        {
                          title: "Tài liệu & Danh mục",
                          key: "title",
                          render: (_: any, r: any) => {
                            const cat = docChecklist.find((c: any) => c.code === r.checklistItemCode);
                            return (
                              <div>
                                <div className="font-medium text-slate-800">{r.title || "Tài liệu minh chứng"}</div>
                                <span className="text-xs text-slate-500">
                                  {cat?.label || cat?.title || r.checklistItemCode || "Tài liệu bổ trợ"}
                                </span>
                              </div>
                            );
                          },
                        },
                        {
                          title: "Phương thức",
                          dataIndex: "verificationMethod",
                          key: "method",
                          render: (m: string) => (
                            <span className="text-xs">{DOC_VERIFY_METHOD_LABELS[m] || "Đối chiếu trực tiếp"}</span>
                          ),
                        },
                        {
                          title: "Trạng thái",
                          dataIndex: "status",
                          key: "status",
                          render: (st: string, r: any) => {
                            const colors: Record<string, string> = {
                              PENDING: "gold",
                              VERIFIED: "green",
                              REJECTED: "red",
                              NEEDS_SUPPLEMENT: "orange",
                            };
                            const labels: Record<string, string> = {
                              PENDING: "Chờ kiểm tra",
                              VERIFIED: "Hợp lệ",
                              REJECTED: "Không hợp lệ",
                              NEEDS_SUPPLEMENT: "Cần bổ sung",
                            };
                            return (
                              <Space direction="vertical" size={2}>
                                <Tag color={colors[st] || "default"}>{labels[st] || st}</Tag>
                                {r.rejectionReason && (
                                  <span className="text-[11px] text-rose-600">{r.rejectionReason}</span>
                                )}
                              </Space>
                            );
                          },
                        },
                        {
                          title: "Thao tác",
                          key: "action",
                          render: (_: any, r: any) => (
                            <Space wrap size="small">
                              {r.fileUrl && (
                                <Tooltip title="Xem trước / Tải về">
                                  <Button
                                    size="small"
                                    icon={<EyeOutlined />}
                                    onClick={() => window.open(r.fileUrl, "_blank", "noopener,noreferrer")}
                                  >
                                    Xem
                                  </Button>
                                </Tooltip>
                              )}
                              {!isReadOnly && (
                                <>
                                  <Tooltip title="Thay thế tài liệu mới">
                                    <Button
                                      size="small"
                                      icon={<SwapOutlined />}
                                      onClick={() => {
                                        setReplacingDoc({
                                          documentId: String(r.documentId),
                                          title: r.title,
                                          checklistItemCode: r.checklistItemCode,
                                        });
                                        uploadForm.setFieldsValue({
                                          title: r.title,
                                          checklistItemCode: r.checklistItemCode,
                                        });
                                        setFileList([]);
                                        setUploadDocModalOpen(true);
                                      }}
                                    >
                                      Thay thế
                                    </Button>
                                  </Tooltip>
                                  {r.status !== "VERIFIED" && (
                                    <Button
                                      size="small"
                                      type="primary"
                                      className="bg-emerald-600"
                                      loading={docVerifyMutation.isPending}
                                      onClick={() =>
                                        docVerifyMutation.mutate({
                                          docId: String(r.documentId),
                                          status: "VERIFIED",
                                        })
                                      }
                                    >
                                      Xác nhận
                                    </Button>
                                  )}
                                  {r.status !== "REJECTED" && (
                                    <Button
                                      size="small"
                                      danger
                                      onClick={() => {
                                        setRejectingDocId(String(r.documentId));
                                        setRejectDocModalOpen(true);
                                      }}
                                    >
                                      Từ chối
                                    </Button>
                                  )}
                                </>
                              )}
                            </Space>
                          ),
                        },
                      ]}
                    />
                  </div>

                  {/* C. Verification Minutes & Notes (combined in Tab 2, persisted in verificationSessions & report notes) */}
                  <div className="pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <h3 className="text-base font-bold text-slate-800 m-0 flex items-center gap-2">
                        <FileTextOutlined className="text-teal-600" />
                        Ghi chú & Đánh giá hoàn cảnh
                      </h3>
                      <Form
                        form={notesForm}
                        layout="vertical"
                        disabled={isReadOnly}
                        initialValues={{
                          familyCircumstancesDetail: report.familyCircumstancesDetail,
                          academicEffortDetail: report.academicEffortDetail,
                          supportNeedDetail: report.supportNeedDetail,
                          verifierNotes: report.verifierNotes,
                        }}
                      >
                        <Form.Item name="familyCircumstancesDetail" label="Mô tả hoàn cảnh gia đình">
                          <TextArea rows={2} placeholder="Tóm tắt điều kiện kinh tế, người nuôi dưỡng..." />
                        </Form.Item>
                        <Form.Item name="verifierNotes" label="Ghi chú của cán bộ xác minh">
                          <TextArea rows={2} placeholder="Ghi nhận quá trình đối chiếu và độ tin cậy thông tin..." />
                        </Form.Item>
                      </Form>
                      {!isReadOnly && (
                        <Button
                          type="primary"
                          icon={<SaveOutlined />}
                          className="bg-teal-600"
                          loading={hardshipMutation.isPending}
                          onClick={handleSaveNotesAndHardship}
                        >
                          Lưu đánh giá hoàn cảnh & Tính điểm
                        </Button>
                      )}
                    </div>

                    <div className="space-y-3">
                      <h3 className="text-base font-bold text-slate-800 m-0">
                        Biên bản xác minh ({report.verificationSessions?.length || 0})
                      </h3>
                      {!isReadOnly && (
                        <Card size="small" className="bg-slate-50 border-slate-200">
                          <Form
                            form={sessionForm}
                            layout="vertical"
                            onFinish={(values) => sessionMutation.mutate(values)}
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <Form.Item
                                name="method"
                                label="Phương thức"
                                rules={[{ required: true }]}
                                initialValue="DIRECT_EXAMINATION"
                              >
                                <Select
                                  options={Object.entries(SESSION_METHOD_LABELS).map(([k, v]) => ({
                                    value: k,
                                    label: v,
                                  }))}
                                />
                              </Form.Item>
                              <Form.Item name="location" label="Địa điểm / Kênh thực hiện">
                                <Input placeholder="UBND xã, Trường THPT..." />
                              </Form.Item>
                            </div>
                            <Form.Item
                              name="findings"
                              label="Nội dung biên bản xác minh"
                              rules={[{ required: true, message: "Nhập nội dung xác minh" }]}
                            >
                              <TextArea rows={2} placeholder="Ghi nhận kết quả làm việc, người xác nhận..." />
                            </Form.Item>
                            <Button
                              type="primary"
                              htmlType="submit"
                              icon={<SaveOutlined />}
                              loading={sessionMutation.isPending}
                              className="bg-teal-600"
                            >
                              Lưu biên bản xác minh
                            </Button>
                          </Form>
                        </Card>
                      )}

                      {(report.verificationSessions || []).length > 0 && (
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {(report.verificationSessions || []).map((s: any, idx: number) => (
                            <div
                              key={s._id || idx}
                              className="p-2.5 rounded-lg border border-slate-200 bg-white text-xs space-y-1"
                            >
                              <div className="flex justify-between font-semibold text-slate-700">
                                <span>
                                  {s.sessionCode} · {SESSION_METHOD_LABELS[s.method] || s.method}
                                </span>
                                <span className="text-slate-400">
                                  {s.sessionDate ? dayjs(s.sessionDate).format("DD/MM/YYYY") : ""}
                                </span>
                              </div>
                              {s.location && <div className="text-slate-500">Địa điểm: {s.location}</div>}
                              <div className="text-slate-700">{s.findings}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* D. Synced Priority Score Breakdown Table inside Tab 2 */}
                  <div className="pt-4 border-t border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-800">
                        Bảng tổng hợp điểm ưu tiên hiện hành
                      </span>
                      <Tag color="teal" className="font-bold m-0">
                        Tổng điểm thực tế: {report.priorityAssessment?.proposedTotalScore ?? 0} điểm
                      </Tag>
                    </div>
                    <Table
                      size="small"
                      scroll={{ x: 680 }}
                      dataSource={report.priorityAssessment?.scoreBreakdown || []}
                      rowKey="criterionCode"
                      pagination={false}
                      locale={{ emptyText: "Chưa có tiêu chí tính điểm nào" }}
                      columns={[
                        {
                          title: "Tiêu chí ưu tiên",
                          dataIndex: "label",
                          key: "label",
                          render: (text: string) => (
                            <span className="font-medium text-slate-800">{humanizePriorityText(text)}</span>
                          ),
                        },
                        {
                          title: "Điểm tối đa",
                          dataIndex: "configuredPoints",
                          key: "configuredPoints",
                          render: (p: number) => <span>+{p} điểm</span>,
                        },
                        {
                          title: "Điểm thực tế",
                          dataIndex: "awardedPoints",
                          key: "awardedPoints",
                          render: (p: number) => (
                            <span className={`font-bold ${p > 0 ? "text-emerald-600" : "text-slate-400"}`}>
                              +{p} điểm
                            </span>
                          ),
                        },
                        {
                          title: "Trạng thái",
                          dataIndex: "verificationStatus",
                          key: "status",
                          render: (st: string) => {
                            if (st === "VERIFIED") return <Tag color="green">Đạt</Tag>;
                            if (st === "EXCLUSIVE_EXCLUDED") return <Tag color="orange">Không cộng trùng nhóm</Tag>;
                            return <Tag color="default">Không đạt</Tag>;
                          },
                        },
                        {
                          title: "Căn cứ",
                          dataIndex: "reason",
                          key: "reason",
                          render: (r: string) => humanizePriorityText(r) || "—",
                        },
                      ]}
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="primary" className="bg-teal-600" onClick={() => setActiveTab("3")}>
                      Tiếp theo: Kết luận & Gửi kết quả →
                    </Button>
                  </div>
                </div>
              ),
            },
            {
              key: "3",
              label: (
                <span>
                  <CheckCircleOutlined /> 3. Kết luận
                </span>
              ),
              children: (
                <div className="space-y-6">
                  {/* A. Auto-calculated Priority Score Breakdown */}
                  <div className="p-5 bg-gradient-to-r from-teal-50 to-emerald-50 rounded-xl border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <span className="text-xs uppercase font-bold text-teal-800 tracking-wider">
                        Tổng điểm ưu tiên (Tính tự động từ minh chứng đã xác minh)
                      </span>
                      <div className="text-3xl font-extrabold text-teal-900 mt-1">
                        {report.approvedPriorityScore ?? report.priorityAssessment?.proposedTotalScore ?? 0}{" "}
                        <span className="text-lg font-normal">điểm</span>
                      </div>
                    </div>
                    <div className="text-xs text-teal-800 max-w-md">
                      Điểm số không cho phép nhập tay. Hệ thống tự động quy đổi theo bộ tiêu chí chiến dịch và loại trừ trùng lặp nhóm tiêu chí.
                    </div>
                  </div>

                  <Table
                    size="small"
                    scroll={{ x: 680 }}
                    dataSource={report.priorityAssessment?.scoreBreakdown || []}
                    rowKey="criterionCode"
                    pagination={false}
                    locale={{ emptyText: "Chưa có tiêu chí tính điểm nào" }}
                    columns={[
                      {
                        title: "Tiêu chí ưu tiên",
                        dataIndex: "label",
                        key: "label",
                        render: (text: string) => (
                          <span className="font-medium text-slate-800">{humanizePriorityText(text)}</span>
                        ),
                      },
                      {
                        title: "Điểm tối đa",
                        dataIndex: "configuredPoints",
                        key: "configuredPoints",
                        render: (p: number) => <span>+{p} điểm</span>,
                      },
                      {
                        title: "Điểm thực tế",
                        dataIndex: "awardedPoints",
                        key: "awardedPoints",
                        render: (p: number) => (
                          <span className={`font-bold ${p > 0 ? "text-emerald-600" : "text-slate-400"}`}>
                            +{p} điểm
                          </span>
                        ),
                      },
                      {
                        title: "Trạng thái",
                        dataIndex: "verificationStatus",
                        key: "status",
                        render: (st: string) => {
                          if (st === "VERIFIED") return <Tag color="green">Đạt</Tag>;
                          if (st === "EXCLUSIVE_EXCLUDED") return <Tag color="orange">Không cộng trùng nhóm</Tag>;
                          return <Tag color="default">Không đạt</Tag>;
                        },
                      },
                      {
                        title: "Căn cứ",
                        dataIndex: "reason",
                        key: "reason",
                        render: (r: string) => humanizePriorityText(r) || "—",
                      },
                    ]}
                  />

                  {/* Specific Missing Fields Warning when ELGIBLE / completing */}
                  {Boolean(checklistData?.missingFields?.length) &&
                    (!watchedProposedConclusion || watchedProposedConclusion === "ELIGIBLE") && (
                      <Alert
                        type="warning"
                        showIcon
                        className="rounded-xl"
                        title="Còn thiếu thông tin bắt buộc để kết luận Đủ điều kiện và hoàn tất thẩm định"
                        description={
                          <div className="space-y-1.5 text-xs mt-1">
                            <div>Vui lòng hoàn thiện các thông tin còn thiếu tại Tab 1:</div>
                            <div className="font-semibold text-amber-900">
                              {checklistData!.missingFields!.join(" • ")}
                            </div>
                            <div>
                              <Button size="small" type="link" className="px-0" onClick={() => setActiveTab("1")}>
                                ← Quay lại Tab 1 bổ sung ngay
                              </Button>
                            </div>
                          </div>
                        }
                      />
                    )}

                  {/* B. Completion Checklist */}
                  <div>
                    <h4 className="font-semibold text-slate-800 mb-2 text-sm">
                      Kiểm tra điều kiện hoàn tất thẩm định:
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {checklistData?.checklistItems.map((item) => (
                        <div
                          key={item.key}
                          className={`px-3 py-2 rounded-lg border flex items-center justify-between text-xs ${
                            item.passed
                              ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                              : "bg-slate-50 border-slate-200 text-slate-700"
                          }`}
                        >
                          <span className="font-medium flex items-center gap-1.5">
                            {item.passed ? (
                              <CheckCircleOutlined className="text-emerald-600" />
                            ) : (
                              <CloseCircleOutlined className="text-amber-500" />
                            )}
                            {item.label}
                          </span>
                          <span className="text-slate-500">{item.note}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* C. Conclusion Form + Submit Action */}
                  <Form
                    form={conclusionForm}
                    layout="vertical"
                    initialValues={{
                      proposedConclusion: report.approvedConclusion || report.proposedConclusion,
                      conclusionReason: report.conclusionReason,
                    }}
                    disabled={isReadOnly}
                    onFinish={(values) => conclusionMutation.mutate(values)}
                  >
                    <Form.Item
                      name="proposedConclusion"
                      label={<span className="font-semibold text-slate-800">Kết luận thẩm định</span>}
                      rules={[{ required: true, message: "Vui lòng chọn kết luận thẩm định" }]}
                    >
                      <Radio.Group>
                        <Space direction="vertical">
                          <Radio value="ELIGIBLE">
                            <span className="font-semibold text-emerald-700">Đủ điều kiện nhận học bổng</span>
                          </Radio>
                          <Radio value="INELIGIBLE">
                            <span className="font-semibold text-rose-700">Không đủ điều kiện</span>
                          </Radio>
                          <Radio value="UNABLE_TO_VERIFY">
                            <span className="font-semibold text-amber-700">Chưa đủ căn cứ xác minh</span>
                          </Radio>
                        </Space>
                      </Radio.Group>
                    </Form.Item>

                    <Form.Item
                      name="conclusionReason"
                      label="Căn cứ và giải trình kết luận"
                      rules={[{ required: true, message: "Vui lòng nhập căn cứ kết luận" }]}
                    >
                      <TextArea rows={3} placeholder="Nêu rõ căn cứ địa phương/nhà trường xác nhận cho kết luận trên..." />
                    </Form.Item>

                    {!isReadOnly && (
                      <Space wrap>
                        <Button
                          type="default"
                          htmlType="submit"
                          icon={<SaveOutlined />}
                          loading={conclusionMutation.isPending}
                        >
                          Lưu kết luận tạm thời
                        </Button>
                        {isSelfVerifiedByManager ? (
                          <Button
                            type="primary"
                            size="large"
                            icon={<SendOutlined />}
                            className="rounded-xl font-semibold"
                            loading={submitReviewMutation.isPending || conclusionMutation.isPending}
                            onClick={handleOneClickCompleteAndSubmit}
                          >
                            Hoàn tất thẩm định và gửi kết quả về Edunity
                          </Button>
                        ) : isManager ? (
                          <Button
                            type="primary"
                            size="large"
                            icon={<SafetyCertificateOutlined />}
                            className="rounded-xl font-semibold"
                            disabled={report.verificationStatus === "NOT_STARTED"}
                            onClick={() =>
                              navigate(ROUTES.VERIFIER.REVIEW_DETAIL.replace(":reportId", report._id))
                            }
                          >
                            Mở màn hình Kiểm duyệt
                          </Button>
                        ) : (
                          <Button
                            type="primary"
                            size="large"
                            icon={<SendOutlined />}
                            className="rounded-xl font-semibold"
                            disabled={!checklistData?.canSubmit}
                            loading={submitReviewMutation.isPending}
                            onClick={() => submitReviewMutation.mutate(undefined)}
                          >
                            Gửi Trưởng nhóm kiểm duyệt
                          </Button>
                        )}
                      </Space>
                    )}
                  </Form>
                </div>
              ),
            },
          ]}
        />
      </Card>

      {/* MODAL: Reject Document Reason */}
      <Modal
        title="Đánh dấu minh chứng không hợp lệ"
        open={rejectDocModalOpen}
        onCancel={() => setRejectDocModalOpen(false)}
        okText="Xác nhận không hợp lệ"
        cancelText="Hủy"
        okButtonProps={{ danger: true }}
        onOk={() => {
          if (!rejectReason.trim()) {
            message.error("Vui lòng nhập lý do từ chối minh chứng");
            return;
          }
          if (rejectingDocId) {
            docVerifyMutation.mutate({
              docId: rejectingDocId,
              status: "REJECTED",
              rejectionReason: rejectReason,
            });
          }
        }}
      >
        <p className="text-sm text-slate-600">Nêu rõ lý do để làm căn cứ kiểm tra lại:</p>
        <TextArea
          rows={3}
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="VD: Ảnh mờ không rõ dấu xác nhận, tài liệu đã hết hiệu lực..."
        />
      </Modal>

      {/* MODAL: Upload / Replace Document */}
      <Modal
        title={replacingDoc ? `Thay thế tài liệu: ${replacingDoc.title || ""}` : "Tải lên tài liệu minh chứng"}
        open={uploadDocModalOpen}
        onCancel={() => {
          setUploadDocModalOpen(false);
          setReplacingDoc(null);
        }}
        footer={null}
      >
        <Form
          form={uploadForm}
          layout="vertical"
          onFinish={(values) => {
            if (!fileList.length) {
              message.error("Vui lòng chọn tệp PDF, JPG hoặc PNG để tải lên");
              return;
            }
            const fd = new FormData();
            fd.append("file", fileList[0].originFileObj);
            fd.append("title", values.title || "");
            if (values.checklistItemCode) fd.append("checklistItemCode", values.checklistItemCode);
            if (values.hardshipCategoryKey) fd.append("hardshipCategoryKey", values.hardshipCategoryKey);
            if (replacingDoc?.documentId) fd.append("replaceDocumentId", replacingDoc.documentId);
            uploadDocMutation.mutate(fd);
          }}
        >
          <Form.Item name="title" label="Tên tài liệu minh chứng" rules={[{ required: true, message: "Nhập tên tài liệu" }]}>
            <Input placeholder="VD: Giấy chứng nhận hộ nghèo năm 2026" />
          </Form.Item>
          <Form.Item
            name="checklistItemCode"
            label="Danh mục minh chứng"
            rules={[{ required: true, message: "Chọn danh mục minh chứng" }]}
          >
            <Select
              placeholder="Chọn loại minh chứng phù hợp"
              options={docChecklist.map((c: any) => ({
                value: c.code,
                label: c.label || c.title || c.code,
              }))}
            />
          </Form.Item>
          <Form.Item name="hardshipCategoryKey" label="Gắn trực tiếp vào tiêu chí hoàn cảnh (tùy chọn)">
            <Select
              allowClear
              placeholder="Chọn tiêu chí ưu tiên liên quan"
              options={hardshipDrafts.map((h) => ({
                value: h.categoryKey,
                label: getHardshipDisplayMeta(h.categoryKey).label,
              }))}
            />
          </Form.Item>
          <Form.Item label="Chọn tệp (PDF, JPG, JPEG, PNG — tối đa 10MB)" required>
            <Upload
              beforeUpload={() => false}
              fileList={fileList}
              onChange={(info) => setFileList(info.fileList.slice(-1))}
              accept=".pdf,.jpg,.jpeg,.png"
            >
              <Button icon={<UploadOutlined />}>Chọn tệp đính kèm</Button>
            </Upload>
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={uploadDocMutation.isPending} className="bg-teal-600 w-full">
            {replacingDoc ? "Tải lên bản thay thế" : "Tải lên tài liệu"}
          </Button>
        </Form>
      </Modal>

      {/* MODAL: Create Supplement Request */}
      <Modal
        title="Gửi yêu cầu học sinh bổ sung thông tin"
        open={supplementModalOpen}
        onCancel={() => setSupplementModalOpen(false)}
        footer={null}
      >
        <Form form={supplementForm} layout="vertical" onFinish={(values) => supplementMutation.mutate(values)}>
          <Form.Item name="requestTitle" label="Tiêu đề yêu cầu" rules={[{ required: true }]}>
            <Input placeholder="VD: Bổ sung xác nhận gia đình hộ nghèo năm 2026" />
          </Form.Item>
          <Form.Item name="requestType" label="Loại yêu cầu" initialValue="DOCUMENT">
            <Select
              options={[
                { value: "DOCUMENT", label: "Tài liệu minh chứng" },
                { value: "PROFILE_INFO", label: "Thông tin cá nhân" },
                { value: "GUARDIAN_INFO", label: "Thông tin người giám hộ" },
                { value: "SCHOOL_INFO", label: "Thông tin trường lớp" },
                { value: "OTHER", label: "Khác" },
              ]}
            />
          </Form.Item>
          <Form.Item name="description" label="Hướng dẫn chi tiết cho học sinh" rules={[{ required: true }]}>
            <TextArea rows={3} placeholder="Nêu rõ học sinh cần cập nhật thông tin gì..." />
          </Form.Item>
          <Form.Item name="deadlineAt" label="Hạn bổ sung">
            <DatePicker className="w-full" format="DD/MM/YYYY" />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={supplementMutation.isPending} className="bg-teal-600 w-full">
            Gửi yêu cầu đến học sinh
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
