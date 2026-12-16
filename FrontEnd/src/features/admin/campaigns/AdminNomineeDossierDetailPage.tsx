import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  Modal,
  Skeleton,
  Space,
  Tag,
  Timeline,
} from "antd";
import {
  ArrowLeftOutlined,
  BankOutlined,
  BookOutlined,
  CheckCircleOutlined,
  CommentOutlined,
  EditOutlined,
  EyeOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  HeartOutlined,
  HistoryOutlined,
  HomeOutlined,
  ReloadOutlined,
  SolutionOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { AdminPageHero } from "../../../components/admin";
import { DocumentPreviewModal, type PreviewableFile } from "../../../components/common/DocumentPreviewModal";
import {
  nominationKeys,
  scholarshipNominationService as api,
  type NomineeReviewStatus,
} from "../../../services/scholarshipNomination.service";
import { campaignKeys } from "../../../services/campaign.service";
import { scholarshipAwardKeys } from "../../../services/scholarshipAward.service";
import { ROUTES } from "../../../routes/routePaths";
import { HARDSHIP_CATEGORY_LABELS } from "../../../types/dossierVerification";
import {
  ACADEMIC_PERFORMANCE_LABELS,
  CONDUCT_LABELS,
  RELATIONSHIP_LABELS,
  SESSION_METHOD_LABELS,
} from "../../verifier/utils/verifierLabels";

const GENDER_LABELS: Record<string, string> = {
  MALE: "Nam",
  FEMALE: "Nữ",
  OTHER: "Khác",
};

const REVIEW_STATUS_CONFIG: Record<NomineeReviewStatus, { label: string; color: string }> = {
  ACCEPTED: { label: "Đã chấp nhận", color: "success" },
  REVISION_REQUIRED: { label: "Yêu cầu chỉnh sửa", color: "warning" },
  ADMIN_REVIEWING: { label: "Đang kiểm tra", color: "processing" },
  SUBMITTED: { label: "Chờ kiểm tra", color: "blue" },
  DRAFT: { label: "Bản nháp (trường chưa gửi)", color: "default" },
  REJECTED: { label: "Từ chối", color: "error" },
  WITHDRAWN: { label: "Đã rút", color: "default" },
};

const REVISION_FIELD_LABELS: Record<string, string> = {
  PERSONAL_INFO: "Thông tin cá nhân",
  RESIDENCE_INFO: "Địa chỉ thường trú",
  GUARDIAN_INFO: "Người giám hộ",
  SCHOOL_INFO: "Trường lớp",
  HARDSHIP_EVIDENCE: "Minh chứng hoàn cảnh",
  EVIDENCE_DOCUMENT: "Tài liệu minh chứng",
  OTHER: "Nội dung khác",
};

function formatGradeVN(gradeLevel: string | null): string {
  if (!gradeLevel) return "—";
  if (gradeLevel.startsWith("GRADE_")) return `Khối ${gradeLevel.replace("GRADE_", "")}`;
  return gradeLevel;
}

export default function AdminNomineeDossierDetailPage() {
  const {
    campaignId = "",
    organizationId = "",
    applicationId = "",
  } = useParams<{
    campaignId: string;
    organizationId: string;
    applicationId: string;
  }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const [preview, setPreview] = useState<PreviewableFile | null>(null);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionReason, setRevisionReason] = useState("");

  const query = useQuery({
    queryKey: nominationKeys.adminNomineeDetail(campaignId, organizationId, applicationId),
    queryFn: () => api.adminNomineeDetail(campaignId, organizationId, applicationId),
    enabled: Boolean(campaignId && organizationId && applicationId),
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: nominationKeys.adminNomineeDetail(campaignId, organizationId, applicationId),
      }),
      queryClient.invalidateQueries({ queryKey: nominationKeys.adminSchool(campaignId, organizationId) }),
      queryClient.invalidateQueries({ queryKey: nominationKeys.adminOverview(campaignId) }),
      queryClient.invalidateQueries({ queryKey: campaignKeys.adminDetail(campaignId) }),
      queryClient.invalidateQueries({ queryKey: scholarshipAwardKeys.nominationReadiness(campaignId) }),
    ]);
  };

  const requestRevision = useMutation({
    mutationFn: ({ batchId, itemId, reason }: { batchId: string; itemId: string; reason: string }) =>
      api.reviewBatch(batchId, "REQUEST_REVISION", reason.trim(), itemId),
    onSuccess: async () => {
      message.success("Đã gửi yêu cầu chỉnh sửa hồ sơ cho nhà trường.");
      setRevisionOpen(false);
      setRevisionReason("");
      await refreshAll();
    },
    onError: (err: Error) => message.error(err.message || "Không thể gửi yêu cầu chỉnh sửa"),
  });

  const openFilePreview = async (storageKey: string, fileName: string) => {
    try {
      const { url } = await api.getFileUrl(storageKey);
      setPreview({ url, fileName });
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Không thể mở tệp đính kèm");
    }
  };

  const schoolListUrl = `/admin/campaigns/${campaignId}/nomination-schools/${organizationId}`;
  const campaignNominationsUrl = `/admin/campaigns/${campaignId}?tab=nominations`;

  if (query.isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton active paragraph={{ rows: 10 }} />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-4">
        <Alert
          type="error"
          showIcon
          title="Không tìm thấy hồ sơ học sinh đề cử"
          description={
            query.error instanceof Error
              ? query.error.message
              : "Hồ sơ không tồn tại hoặc không thuộc trường và chiến dịch này."
          }
        />
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(schoolListUrl)}>
          Quay lại danh sách trường
        </Button>
      </div>
    );
  }

  const { campaign, organization, dossier } = query.data;
  const { personalInfo, residence, schoolInfo, guardianInfo, familyCircumstances, academicInfo, schoolRemarks } =
    dossier;
  const reviewCfg = REVIEW_STATUS_CONFIG[dossier.reviewStatus] || {
    label: dossier.reviewStatus,
    color: "default",
  };
  const canRequestRevision = Boolean(
    dossier.reviewContext?.batchId && dossier.reviewContext?.reviewItemId
  );
  const hasAcademicInfo = Boolean(
    academicInfo.academicPerformance || academicInfo.conduct || academicInfo.achievements
  );
  const hasSchoolRemarks = Boolean(
    schoolRemarks.submissionNote || schoolRemarks.sessionFindings.length > 0
  );

  return (
    <div className="flex flex-col gap-5 w-full pb-10 min-w-0">
      <AdminPageHero
        icon={<SolutionOutlined />}
        title={personalInfo.fullName || "Hồ sơ học sinh đề cử"}
        crumb={personalInfo.fullName || dossier.applicationCode || "Chi tiết hồ sơ"}
        parents={[
          { label: "Chiến dịch", to: ROUTES.ADMIN.CAMPAIGNS },
          { label: campaign.title, to: campaignNominationsUrl },
          { label: organization.name, to: schoolListUrl },
        ]}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1">
            {dossier.applicationCode && (
              <Tag className="m-0 font-mono font-semibold rounded-full px-2.5">{dossier.applicationCode}</Tag>
            )}
            <Tag color={reviewCfg.color} className="m-0 font-semibold rounded-full px-3">
              Trạng thái xét duyệt: {reviewCfg.label}
            </Tag>
            {dossier.hasAward && dossier.scholarshipCode && (
              <Tag color="green" icon={<CheckCircleOutlined />} className="m-0 font-semibold rounded-full px-3">
                Đã cấp học bổng ({dossier.scholarshipCode})
              </Tag>
            )}
          </div>
        }
        extra={
          <Space wrap>
            <Button icon={<ArrowLeftOutlined />} className="rounded-xl" onClick={() => navigate(schoolListUrl)}>
              Danh sách trường
            </Button>
            <Button
              icon={<ReloadOutlined spin={query.isFetching} />}
              className="rounded-xl"
              onClick={() => query.refetch()}
            >
              Làm mới
            </Button>
            {canRequestRevision && (
              <Button
                icon={<EditOutlined />}
                className="rounded-xl text-amber-700 border-amber-300 hover:text-amber-600 hover:border-amber-400 font-medium"
                onClick={() => setRevisionOpen(true)}
              >
                Yêu cầu chỉnh sửa
              </Button>
            )}
          </Space>
        }
      />

      {dossier.reviewStatus === "REVISION_REQUIRED" && dossier.adminRevisionReason && (
        <Alert
          type="warning"
          showIcon
          className="rounded-2xl"
          title="Hồ sơ đang chờ nhà trường chỉnh sửa"
          description={`Nội dung yêu cầu: ${dossier.adminRevisionReason}`}
        />
      )}

      {/* Row 1: Personal + Residence + School + Guardian */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card
          size="small"
          className="rounded-2xl border-[#D6E5E2] shadow-xs"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-bold">
              <UserOutlined className="text-[#0D9488]" />
              <span>Thông tin cá nhân & Địa chỉ thường trú</span>
            </span>
          }
        >
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label="Họ và tên">
              <strong className="text-[#163B40]">{personalInfo.fullName || "—"}</strong>
            </Descriptions.Item>
            <Descriptions.Item label="Ngày sinh">
              {personalInfo.dob ? dayjs(personalInfo.dob).format("DD/MM/YYYY") : "—"}
            </Descriptions.Item>
            <Descriptions.Item label="Giới tính">
              {personalInfo.gender ? GENDER_LABELS[personalInfo.gender] || personalInfo.gender : "Chưa cung cấp"}
            </Descriptions.Item>
            {personalInfo.cccdMasked && (
              <Descriptions.Item label="Số định danh (ẩn bảo mật)">
                <span className="font-mono">{personalInfo.cccdMasked}</span>
              </Descriptions.Item>
            )}
            {(personalInfo.phone || personalInfo.email) && (
              <Descriptions.Item label="Liên hệ học sinh">
                {[personalInfo.phone, personalInfo.email].filter(Boolean).join(" · ")}
              </Descriptions.Item>
            )}
            <Descriptions.Item
              label={
                <span className="inline-flex items-center gap-1">
                  <HomeOutlined /> Địa chỉ thường trú
                </span>
              }
            >
              {residence.formattedAddress || "Chưa cập nhật"}
            </Descriptions.Item>
          </Descriptions>
        </Card>

        <div className="space-y-4">
          <Card
            size="small"
            className="rounded-2xl border-[#D6E5E2] shadow-xs"
            title={
              <span className="flex items-center gap-2 text-[#163B40] font-bold">
                <BankOutlined className="text-[#0D9488]" />
                <span>Trường, khối, lớp</span>
              </span>
            }
          >
            <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
              <Descriptions.Item label="Trường theo học" span={2}>
                <strong className="text-[#163B40]">{schoolInfo.schoolName || organization.name}</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Khối">
                {formatGradeVN(schoolInfo.gradeLevel)}
              </Descriptions.Item>
              <Descriptions.Item label="Lớp">
                {schoolInfo.className || "—"}
              </Descriptions.Item>
              {schoolInfo.academicYear && (
                <Descriptions.Item label="Năm học">{schoolInfo.academicYear}</Descriptions.Item>
              )}
              {schoolInfo.studentCode && (
                <Descriptions.Item label="Mã học sinh">{schoolInfo.studentCode}</Descriptions.Item>
              )}
              {schoolInfo.homeroomTeacherName && (
                <Descriptions.Item label="Giáo viên chủ nhiệm" span={2}>
                  {[schoolInfo.homeroomTeacherName, schoolInfo.homeroomTeacherPhone].filter(Boolean).join(" · ")}
                </Descriptions.Item>
              )}
            </Descriptions>
          </Card>

          <Card
            size="small"
            className="rounded-2xl border-[#D6E5E2] shadow-xs"
            title={
              <span className="flex items-center gap-2 text-[#163B40] font-bold">
                <TeamOutlined className="text-[#0D9488]" />
                <span>Thông tin người giám hộ</span>
              </span>
            }
          >
            {guardianInfo ? (
              <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
                <Descriptions.Item label="Họ và tên">
                  <strong className="text-[#163B40]">{guardianInfo.fullName || "—"}</strong>
                </Descriptions.Item>
                <Descriptions.Item label="Quan hệ">
                  {guardianInfo.relationship
                    ? RELATIONSHIP_LABELS[guardianInfo.relationship] || guardianInfo.relationship
                    : "—"}
                </Descriptions.Item>
                <Descriptions.Item label="Số điện thoại">{guardianInfo.phone || "—"}</Descriptions.Item>
                {guardianInfo.occupation && (
                  <Descriptions.Item label="Nghề nghiệp">{guardianInfo.occupation}</Descriptions.Item>
                )}
                {guardianInfo.email && (
                  <Descriptions.Item label="Email" span={2}>{guardianInfo.email}</Descriptions.Item>
                )}
                {guardianInfo.address && (
                  <Descriptions.Item label="Địa chỉ" span={2}>{guardianInfo.address}</Descriptions.Item>
                )}
                {guardianInfo.notes && (
                  <Descriptions.Item label="Ghi chú" span={2}>{guardianInfo.notes}</Descriptions.Item>
                )}
              </Descriptions>
            ) : (
              <p className="text-xs text-[#64748B] m-0 py-1">Nhà trường không kê khai thông tin người giám hộ riêng.</p>
            )}
          </Card>
        </div>
      </div>

      {/* Row 2: Family Circumstances & Nomination Reason + Academic & School Remarks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card
          size="small"
          className="rounded-2xl border-[#D6E5E2] shadow-xs"
          title={
            <span className="flex items-center gap-2 text-[#163B40] font-bold">
              <HeartOutlined className="text-[#0D9488]" />
              <span>Hoàn cảnh gia đình & Lý do đề cử</span>
            </span>
          }
        >
          <div className="space-y-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
                Nhóm hoàn cảnh khó khăn
              </div>
              {familyCircumstances.hardshipCategories.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {familyCircumstances.hardshipCategories.map((code) => (
                    <Tag key={code} color="cyan" className="m-0 font-medium rounded-lg">
                      {HARDSHIP_CATEGORY_LABELS[code] || code}
                    </Tag>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-[#64748B]">Không phân nhóm cụ thể</span>
              )}
            </div>

            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-1">
                Hoàn cảnh gia đình
              </div>
              <div className="rounded-xl bg-[#F5FAF9] border border-[#D6E5E2] p-3.5 text-sm text-[#163B40] whitespace-pre-line leading-relaxed">
                {familyCircumstances.statement ||
                  familyCircumstances.supportNeedDetail ||
                  "Nhà trường chưa ghi chú mô tả chi tiết hoàn cảnh gia đình."}
              </div>
              {familyCircumstances.supportNeedDetail && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 mt-2 whitespace-pre-line">
                  <strong>Chi tiết nhu cầu hỗ trợ:</strong> {familyCircumstances.supportNeedDetail}
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-1">
                Lý do đề cử từ đơn vị
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-sm text-[#163B40] whitespace-pre-line leading-relaxed">
                {dossier.nominationReason || "Đơn vị đề cử theo danh sách xác nhận chính thức của nhà trường."}
              </div>
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card
            size="small"
            className="rounded-2xl border-[#D6E5E2] shadow-xs"
            title={
              <span className="flex items-center gap-2 text-[#163B40] font-bold">
                <BookOutlined className="text-[#0D9488]" />
                <span>Thành tích & Kết quả học tập</span>
              </span>
            }
          >
            {hasAcademicInfo ? (
              <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
                <Descriptions.Item label="Học lực">
                  {academicInfo.academicPerformance
                    ? ACADEMIC_PERFORMANCE_LABELS[academicInfo.academicPerformance] || academicInfo.academicPerformance
                    : "—"}
                </Descriptions.Item>
                <Descriptions.Item label="Hạnh kiểm / Rèn luyện">
                  {academicInfo.conduct
                    ? CONDUCT_LABELS[academicInfo.conduct] || academicInfo.conduct
                    : "—"}
                </Descriptions.Item>
                {academicInfo.achievements && (
                  <Descriptions.Item label="Thành tích tiêu biểu" span={2}>
                    <span className="whitespace-pre-line">{academicInfo.achievements}</span>
                  </Descriptions.Item>
                )}
              </Descriptions>
            ) : (
              <p className="text-xs text-[#64748B] m-0 py-1">
                Chưa có thông tin thành tích hoặc kết quả học tập riêng ngoài văn bản đề cử của nhà trường.
              </p>
            )}
          </Card>

          <Card
            size="small"
            className="rounded-2xl border-[#D6E5E2] shadow-xs"
            title={
              <span className="flex items-center gap-2 text-[#163B40] font-bold">
                <CommentOutlined className="text-[#0D9488]" />
                <span>Nhận xét của nhà trường</span>
              </span>
            }
          >
            {hasSchoolRemarks ? (
              <div className="space-y-2.5 text-sm">
                {schoolRemarks.submissionNote && (
                  <div className="rounded-xl bg-[#F5FAF9] border border-[#D6E5E2] p-3 text-[#163B40] whitespace-pre-line">
                    <div className="text-xs font-bold text-[#0F766E] mb-0.5">Ghi chú đợt nộp danh sách</div>
                    {schoolRemarks.submissionNote}
                  </div>
                )}
                {schoolRemarks.sessionFindings.map((s) => (
                  <div key={s.id} className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs">
                    <div className="font-semibold text-[#163B40]">
                      {s.method ? SESSION_METHOD_LABELS[s.method] || s.method : "Ghi nhận xác minh"}
                      {s.sessionDate ? ` · ${dayjs(s.sessionDate).format("DD/MM/YYYY")}` : ""}
                    </div>
                    {s.findings && <div className="text-slate-700 whitespace-pre-line">{s.findings}</div>}
                    {s.notes && <div className="text-slate-500 whitespace-pre-line">{s.notes}</div>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#64748B] m-0 py-1">
                Nhà trường xác nhận học sinh đủ điều kiện thông qua công văn đề cử đính kèm, không có ghi chú bổ sung.
              </p>
            )}
          </Card>
        </div>
      </div>

      {/* Row 3: Evidence Documents & Confirmation Letters */}
      <Card
        size="small"
        className="rounded-2xl border-[#D6E5E2] shadow-xs"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-bold">
            <FileTextOutlined className="text-[#0D9488]" />
            <span>Giấy tờ minh chứng & Công văn liên quan</span>
          </span>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
              Công văn xác nhận của nhà trường ({dossier.documents.confirmationDocuments.length})
            </div>
            {dossier.documents.confirmationDocuments.length > 0 ? (
              <div className="space-y-2">
                {dossier.documents.confirmationDocuments.map((doc) => (
                  <div
                    key={doc.batchId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D6E5E2] bg-[#F5FAF9]/60 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#163B40] truncate flex items-center gap-1.5">
                        <FilePdfOutlined className="text-[#0D9488]" />
                        <span>{doc.originalFileName}</span>
                      </div>
                      <div className="text-xs text-[#64748B]">
                        Phiên bản V{doc.version} · {doc.batchCode}
                        {doc.submittedAt ? ` · ${dayjs(doc.submittedAt).format("DD/MM/YYYY HH:mm")}` : ""}
                      </div>
                    </div>
                    <Button
                      size="small"
                      type="primary"
                      ghost
                      icon={<EyeOutlined />}
                      className="rounded-lg"
                      onClick={() => openFilePreview(doc.storageKey, doc.originalFileName)}
                    >
                      Xem trực tiếp
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-[#64748B]">
                Nhà trường chưa tải công văn xác nhận chính thức.
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Tài liệu minh chứng cá nhân đính kèm ({dossier.documents.evidenceDocuments.length})
            </div>
            {dossier.documents.evidenceDocuments.length > 0 ? (
              <div className="space-y-2">
                {dossier.documents.evidenceDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#163B40] truncate">{doc.title}</div>
                      <div className="text-xs text-[#64748B]">
                        {doc.uploadedAt ? `Tải lên: ${dayjs(doc.uploadedAt).format("DD/MM/YYYY HH:mm")}` : "Tệp minh chứng"}
                      </div>
                    </div>
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      className="rounded-lg"
                      onClick={() => openFilePreview(doc.storageKey, doc.fileName)}
                    >
                      Xem minh chứng
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-[#64748B]">
                Không có tệp minh chứng cá nhân tách lẻ (hồ sơ được nhà trường xác nhận chung theo công văn đề cử).
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Row 4: Revision & Review History */}
      <Card
        size="small"
        className="rounded-2xl border-[#D6E5E2] shadow-xs"
        title={
          <span className="flex items-center gap-2 text-[#163B40] font-bold">
            <HistoryOutlined className="text-[#0D9488]" />
            <span>Lịch sử xét duyệt & yêu cầu chỉnh sửa</span>
          </span>
        }
      >
        {dossier.revisionHistory.length > 0 ? (
          <Timeline
            className="pt-2"
            items={dossier.revisionHistory.map((item) => {
              const isRevision = item.decision === "REVISION_REQUIRED";
              return {
                color: isRevision ? "orange" : "green",
                children: (
                  <div className="space-y-1 pb-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag color={isRevision ? "warning" : "success"} className="m-0 font-semibold">
                        {isRevision ? "Yêu cầu chỉnh sửa" : "Chấp nhận hồ sơ"}
                      </Tag>
                      <span className="text-xs font-semibold text-[#163B40]">{item.reviewerName}</span>
                      {item.reviewedAt && (
                        <span className="text-xs text-[#64748B]">
                          · {dayjs(item.reviewedAt).format("DD/MM/YYYY HH:mm")}
                        </span>
                      )}
                    </div>
                    {item.reason && (
                      <div className="text-sm text-[#163B40] whitespace-pre-line">{item.reason}</div>
                    )}
                    {item.requestedRevisionFields.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {item.requestedRevisionFields.map((f) => (
                          <Tag key={f} className="m-0 text-[11px]">
                            {REVISION_FIELD_LABELS[f] || f}
                          </Tag>
                        ))}
                      </div>
                    )}
                  </div>
                ),
              };
            })}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Chưa có lịch sử yêu cầu chỉnh sửa cho hồ sơ này."
          />
        )}
      </Card>

      <Modal
        open={revisionOpen}
        title="Yêu cầu nhà trường chỉnh sửa hồ sơ"
        onCancel={() => {
          setRevisionOpen(false);
          setRevisionReason("");
        }}
        confirmLoading={requestRevision.isPending}
        okText="Gửi yêu cầu"
        cancelText="Hủy"
        okButtonProps={{ disabled: revisionReason.trim().length < 5 }}
        onOk={() => {
          if (dossier.reviewContext?.batchId && dossier.reviewContext?.reviewItemId) {
            requestRevision.mutate({
              batchId: dossier.reviewContext.batchId,
              itemId: dossier.reviewContext.reviewItemId,
              reason: revisionReason,
            });
          }
        }}
      >
        <Input.TextArea
          aria-label="Nội dung yêu cầu chỉnh sửa"
          placeholder="Nhập rõ nội dung cần nhà trường kiểm tra hoặc điều chỉnh (tối thiểu 5 ký tự)"
          rows={3}
          maxLength={1000}
          value={revisionReason}
          onChange={(e) => setRevisionReason(e.target.value)}
        />
      </Modal>

      <DocumentPreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
