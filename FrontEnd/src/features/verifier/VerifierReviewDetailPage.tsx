import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Divider,
  Form,
  Input,
  Modal,
  Result,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  App as AntdApp,
} from "antd";
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  FileDoneOutlined,
  FileTextOutlined,
  HistoryOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  verificationReviewService,
  verificationReviewKeys,
} from "../../services/verificationReview.service";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import { assignmentKeys } from "../../services/verificationAssignment.service";
import { CONCLUSION_LABELS, type VerificationStatus } from "../../types/dossierVerification";
import { formatGradeLevelVN } from "../../types/verificationAssignment";
import { humanizePriorityText } from "../../utils/priorityDisplay";
import { AdminStatusBadge, AdminTableCard } from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";
import {
  ACADEMIC_PERFORMANCE_LABELS,
  CONCLUSION_BADGE_MAP,
  CONDUCT_LABELS,
  DOC_VERIFY_METHOD_LABELS,
  EVIDENCE_STATUS_BADGE_MAP,
  ID_TYPE_LABELS,
  RELATIONSHIP_LABELS,
  REVIEW_DECISION_BADGE_MAP,
  REVIEW_LEVEL_LABELS,
  REVISION_STATUS_BADGE_MAP,
  SCORE_STATUS_BADGE_MAP,
  SESSION_METHOD_LABELS,
  VERIFICATION_STATUS_BADGE_MAP,
} from "./utils/verifierLabels";
import { ROUTES } from "../../routes/routePaths";

const { TextArea } = Input;

export default function VerifierReviewDetailPage() {
  const { reportId } = useParams<{ reportId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [revisionForm] = Form.useForm();
  const [approveForm] = Form.useForm();

  const { data: verifierInfo, isLoading: isInfoLoading } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });
  const isManager = verifierInfo?.member?.memberRole === "MANAGER";

  const { data, isLoading, refetch } = useQuery({
    queryKey: verificationReviewKeys.reviewDetail(reportId || ""),
    queryFn: () => verificationReviewService.getReviewDetail(reportId || ""),
    enabled: Boolean(reportId && isManager),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
    queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
    refetch();
  };

  const requestRevisionMutation = useMutation({
    mutationFn: (values: any) =>
      verificationReviewService.requestRevision(reportId || "", {
        ...values,
        deadlineAt: values.deadlineAt ? values.deadlineAt.toISOString() : undefined,
      }),
    onSuccess: () => {
      message.success("Đã gửi yêu cầu chỉnh sửa tới chuyên viên phụ trách");
      setIsRevisionModalOpen(false);
      revisionForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => {
      message.error(err?.message || "Lỗi khi gửi yêu cầu chỉnh sửa");
    },
  });

  const approveMutation = useMutation({
    mutationFn: (values: any) => verificationReviewService.approveReport(reportId || "", values),
    onSuccess: () => {
      message.success("Đã phê duyệt kết quả xác minh thành công");
      setIsApproveModalOpen(false);
      approveForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => {
      message.error(err?.message || "Lỗi khi phê duyệt kết quả");
    },
  });

  if (!isInfoLoading && !isManager) {
    return (
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-8 max-w-3xl mx-auto">
        <Result
          status="403"
          title="Không có quyền truy cập"
          subTitle="Chỉ Người phụ trách nhà trường mới có quyền kiểm duyệt và phê duyệt kết quả của chuyên viên."
          extra={
            <Button
              type="primary"
              onClick={() => navigate(ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS)}
            >
              Về danh sách hồ sơ
            </Button>
          }
        />
      </div>
    );
  }

  if (isLoading || isInfoLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Spin size="large" />
      </div>
    );
  }

  const report = data?.report;
  const app = data?.application;
  const reviews = data?.reviews || [];
  const revisions = data?.revisions || [];

  if (!report) {
    return (
      <Alert
        type="error"
        className="rounded-2xl"
        title="Không tìm thấy báo cáo xác minh"
        showIcon
        action={
          <Button onClick={() => navigate(`${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?tab=reviews`)}>
            Quay lại
          </Button>
        }
      />
    );
  }

  const isPendingReview =
    report.verificationStatus === "READY_FOR_REVIEW" ||
    report.verificationStatus === "MANAGER_REVIEWING";
  const isApproved = report.verificationStatus === "MANAGER_APPROVED";

  const origApplicant = app?.applicantInfo || {};
  const origSchool = app?.schoolInfo || {};
  const verifiedProfile = report.verifiedProfile || {};
  const verifiedGuardian = report.verifiedGuardian || {};
  const verifiedSchool = report.verifiedSchoolInfo || {};
  const priorityAssessment = report.priorityAssessment || {};

  const statusBadge =
    VERIFICATION_STATUS_BADGE_MAP[report.verificationStatus as VerificationStatus] || {
      label: "Đang xử lý",
      type: "neutral" as const,
    };
  const conclusionBadge = report.proposedConclusion
    ? CONCLUSION_BADGE_MAP[report.proposedConclusion]
    : null;
  const backUrl = `${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?tab=reviews`;

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        icon={<SafetyCertificateOutlined />}
        parents={[
          { label: "Hồ sơ học bổng", to: backUrl },
          { label: "Kiểm duyệt kết quả", to: backUrl },
        ]}
        crumb={app?.applicationCode || "Chi tiết kiểm duyệt"}
        title={`Kiểm duyệt: ${verifiedProfile.fullName || origApplicant.fullName || "Học sinh"}`}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-[#64748B]">
            <span className="font-mono font-bold text-[#0F766E]">
              {app?.applicationCode || "HỒ SƠ"}
            </span>
            <span>•</span>
            <span>
              Chiến dịch: <strong className="text-[#163B40]">{data?.campaign?.title}</strong>
            </span>
            <span>•</span>
            <span>
              Cán bộ:{" "}
              <strong className="text-[#163B40]">
                {report.preparedByMembershipId?.userId?.fullName || "Chuyên viên đơn vị"}
              </strong>
            </span>
            <AdminStatusBadge label={statusBadge.label} type={statusBadge.type} pulse={statusBadge.pulse} />
            {conclusionBadge && (
              <AdminStatusBadge label={conclusionBadge.label} type={conclusionBadge.type} />
            )}
            <AdminStatusBadge
              label={`${priorityAssessment.proposedTotalScore ?? 0} điểm ưu tiên · Bản v${report.revision || 1}`}
              type="teal"
            />
          </div>
        }
        extra={
          <Space wrap>
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate(backUrl)}
              className="rounded-xl"
            >
              Quay lại
            </Button>
            {isPendingReview && (
              <>
                <Button
                  danger
                  icon={<CloseCircleOutlined />}
                  onClick={() => setIsRevisionModalOpen(true)}
                  className="rounded-xl font-semibold"
                >
                  Yêu cầu chỉnh sửa
                </Button>
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  onClick={() => setIsApproveModalOpen(true)}
                  className="rounded-xl font-semibold"
                >
                  Phê duyệt kết quả
                </Button>
              </>
            )}
          </Space>
        }
      />

      {isApproved && (
        <Alert
          type="success"
          showIcon
          className="rounded-2xl"
          title="Đã phê duyệt kết quả xác minh"
          description={
            report.approvedAt
              ? `Phê duyệt lúc: ${dayjs(report.approvedAt).format("HH:mm DD/MM/YYYY")}. Bạn có thể bàn giao hồ sơ tại mục Bàn giao Edunity.`
              : "Hồ sơ đã hoàn tất phê duyệt cấp đơn vị."
          }
          action={
            <Button
              size="small"
              type="primary"
              onClick={() =>
                navigate(`${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?tab=handover`)
              }
              className="rounded-lg"
            >
              Đi tới Bàn giao Edunity
            </Button>
          }
        />
      )}

      <Card className="rounded-2xl shadow-sm border-[#D6E5E2]">
        <Tabs
          defaultActiveKey="compare"
          items={[
            {
              key: "compare",
              label: (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <FileTextOutlined /> So sánh đối chiếu
                </span>
              ),
              children: (
                <div className="space-y-5 pt-1">
                  <Alert
                    type="info"
                    showIcon
                    className="rounded-xl text-xs"
                    title="Nguyên tắc đối chiếu dữ liệu"
                    description="So sánh thông tin học sinh kê khai ban đầu với kết quả cán bộ đã xác minh thực tế qua minh chứng và địa phương."
                  />

                  <Card
                    title="1. Thông tin cá nhân & Nơi cư trú"
                    size="small"
                    className="rounded-xl border-[#D6E5E2]"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                        <div className="font-bold text-[#334155] mb-2 text-sm">
                          Thông tin học sinh kê khai
                        </div>
                        <Descriptions column={1} size="small">
                          <Descriptions.Item label="Họ tên">
                            {origApplicant.fullName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Ngày sinh">
                            {origApplicant.dob ? dayjs(origApplicant.dob).format("DD/MM/YYYY") : "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Số điện thoại">
                            {origApplicant.phone || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Tỉnh / Thành phố">
                            {origApplicant.residenceProvinceName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Xã / Phường">
                            {origApplicant.residenceWardName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Địa chỉ">
                            {origApplicant.permanentAddress || "—"}
                          </Descriptions.Item>
                        </Descriptions>
                      </div>

                      <div className="bg-[#F0F8F6] p-4 rounded-xl border border-[#99F6E4]">
                        <div className="font-bold text-[#0F766E] mb-2 text-sm">
                          Thông tin sau xác minh
                        </div>
                        <Descriptions column={1} size="small">
                          <Descriptions.Item label="Họ tên">
                            {verifiedProfile.fullName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Ngày sinh">
                            {verifiedProfile.dob ? dayjs(verifiedProfile.dob).format("DD/MM/YYYY") : "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Giới tính">
                            {verifiedProfile.gender === "MALE"
                              ? "Nam"
                              : verifiedProfile.gender === "FEMALE"
                              ? "Nữ"
                              : verifiedProfile.gender === "OTHER"
                              ? "Khác"
                              : "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Số điện thoại">
                            {verifiedProfile.phone || (verifiedProfile.useGuardianPhone ? "Dùng SĐT người giám hộ" : "—")}
                          </Descriptions.Item>
                          <Descriptions.Item label="Giấy tờ">
                            {verifiedProfile.idType
                              ? `${ID_TYPE_LABELS[verifiedProfile.idType] || verifiedProfile.idType}${
                                  verifiedProfile.idNumberMasked
                                    ? ` (${verifiedProfile.idNumberMasked})`
                                    : ""
                                }`
                              : "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Tỉnh / Thành phố">
                            {verifiedProfile.residenceProvinceName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Xã / Phường">
                            {verifiedProfile.residenceWardName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Địa chỉ">
                            {verifiedProfile.residenceAddressDetail || "—"}
                          </Descriptions.Item>
                        </Descriptions>
                      </div>
                    </div>
                  </Card>

                  <Card
                    title="2. Người giám hộ & Trường học"
                    size="small"
                    className="rounded-xl border-[#D6E5E2]"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                        <div className="font-bold text-[#334155] mb-2 text-sm">
                          Người giám hộ đã xác minh
                        </div>
                        <Descriptions column={1} size="small">
                          <Descriptions.Item label="Họ tên">
                            {verifiedGuardian.fullName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Quan hệ">
                            {verifiedGuardian.relationship
                              ? RELATIONSHIP_LABELS[verifiedGuardian.relationship] ||
                                verifiedGuardian.relationship
                              : "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Số điện thoại">
                            {verifiedGuardian.phone || "—"}
                          </Descriptions.Item>
                          {verifiedGuardian.notes && (
                            <Descriptions.Item label="Ghi chú">
                              {verifiedGuardian.notes}
                            </Descriptions.Item>
                          )}
                        </Descriptions>
                      </div>

                      <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                        <div className="font-bold text-[#334155] mb-2 text-sm">
                          Trường học đã xác minh
                        </div>
                        <Descriptions column={1} size="small">
                          <Descriptions.Item label="Tên trường">
                            {verifiedSchool.schoolName || origSchool.schoolName || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Khối / Lớp">
                            {formatGradeLevelVN(verifiedSchool.gradeLevel || origSchool.gradeLevel)}
                            {(verifiedSchool.className || origSchool.className)
                              ? ` — Lớp ${verifiedSchool.className || origSchool.className}`
                              : ""}
                          </Descriptions.Item>
                          <Descriptions.Item label="Năm học">
                            {verifiedSchool.academicYear || origSchool.academicYear || "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Học lực">
                            {verifiedSchool.academicPerformance
                              ? ACADEMIC_PERFORMANCE_LABELS[verifiedSchool.academicPerformance] ||
                                verifiedSchool.academicPerformance
                              : "—"}
                          </Descriptions.Item>
                          <Descriptions.Item label="Hạnh kiểm">
                            {verifiedSchool.conduct
                              ? CONDUCT_LABELS[verifiedSchool.conduct] || verifiedSchool.conduct
                              : "—"}
                          </Descriptions.Item>
                        </Descriptions>
                      </div>
                    </div>
                  </Card>
                </div>
              ),
            },
            {
              key: "evidence",
              label: (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <FileDoneOutlined /> Minh chứng & Biên bản
                </span>
              ),
              children: (
                <div className="space-y-6 pt-1">
                  <AdminTableCard>
                    <div className="p-4 bg-[#F0F8F6] border-b border-[#D6E5E2] font-bold text-[#163B40] text-sm">
                      Danh sách tài liệu minh chứng
                    </div>
                    <Table
                      size="small"
                      pagination={false}
                      dataSource={report.evidenceReferences || []}
                      rowKey="documentId"
                      scroll={{ x: "max-content" }}
                      columns={[
                        {
                          title: "Tên tài liệu",
                          dataIndex: "title",
                          key: "title",
                          render: (t: string) => <span className="font-medium text-[#163B40]">{t || "Tài liệu minh chứng"}</span>,
                        },
                        {
                          title: "Phương thức xác minh",
                          dataIndex: "verificationMethod",
                          key: "verificationMethod",
                          render: (m: string) => DOC_VERIFY_METHOD_LABELS[m] || "Đối chiếu trực tiếp",
                        },
                        {
                          title: "Trạng thái",
                          dataIndex: "status",
                          key: "status",
                          render: (st: string) => {
                            const b = EVIDENCE_STATUS_BADGE_MAP[st] || {
                              label: "Chờ kiểm tra",
                              type: "neutral" as const,
                            };
                            return <AdminStatusBadge label={b.label} type={b.type} />;
                          },
                        },
                        { title: "Ghi chú", dataIndex: "notes", key: "notes", render: (n: string) => n || "—" },
                      ]}
                    />
                  </AdminTableCard>

                  <AdminTableCard>
                    <div className="p-4 bg-[#F0F8F6] border-b border-[#D6E5E2] font-bold text-[#163B40] text-sm">
                      Biên bản xác minh ({report.verificationSessions?.length || 0})
                    </div>
                    <Table
                      size="small"
                      pagination={false}
                      dataSource={report.verificationSessions || []}
                      rowKey="sessionCode"
                      scroll={{ x: "max-content" }}
                      columns={[
                        { title: "Mã biên bản", dataIndex: "sessionCode", key: "sessionCode" },
                        {
                          title: "Phương thức",
                          dataIndex: "method",
                          key: "method",
                          render: (m: string) => SESSION_METHOD_LABELS[m] || "Khác",
                        },
                        { title: "Địa điểm", dataIndex: "location", key: "location", render: (v: string) => v || "—" },
                        { title: "Kết quả ghi nhận", dataIndex: "findings", key: "findings" },
                        {
                          title: "Ngày thực hiện",
                          dataIndex: "sessionDate",
                          key: "sessionDate",
                          render: (d: string) => (d ? dayjs(d).format("DD/MM/YYYY") : "—"),
                        },
                      ]}
                    />
                  </AdminTableCard>
                </div>
              ),
            },
            {
              key: "scoring",
              label: (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <SafetyCertificateOutlined /> Điểm ưu tiên ({priorityAssessment.proposedTotalScore ?? 0} đ)
                </span>
              ),
              children: (
                <div className="space-y-5 pt-1">
                  <div className="flex flex-wrap justify-between items-center gap-3 bg-[#F0F8F6] p-4 rounded-xl border border-[#99F6E4]">
                    <div>
                      <div className="font-bold text-[#163B40] text-lg">
                        Tổng điểm ưu tiên: {priorityAssessment.proposedTotalScore ?? 0} điểm
                      </div>
                      <div className="text-xs text-[#0F766E]">
                        Hệ thống tính tự động theo bộ tiêu chí chiến dịch
                      </div>
                    </div>
                  </div>

                  <AdminTableCard>
                    <Table
                      size="small"
                      pagination={false}
                      dataSource={priorityAssessment.scoreBreakdown || []}
                      rowKey="criterionCode"
                      scroll={{ x: "max-content" }}
                      columns={[
                        {
                          title: "Tiêu chí ưu tiên",
                          dataIndex: "label",
                          key: "label",
                          render: (lbl: string) => humanizePriorityText(lbl),
                        },
                        {
                          title: "Điểm tối đa",
                          dataIndex: "configuredPoints",
                          key: "configuredPoints",
                          render: (p: number) => `+${p ?? 0} đ`,
                        },
                        {
                          title: "Điểm thực tế",
                          dataIndex: "awardedPoints",
                          key: "awardedPoints",
                          render: (pts: number) => (
                            <span className="font-bold text-[#0F766E]">+{pts ?? 0} đ</span>
                          ),
                        },
                        {
                          title: "Trạng thái",
                          dataIndex: "verificationStatus",
                          key: "verificationStatus",
                          render: (st: string) => {
                            const b = SCORE_STATUS_BADGE_MAP[st] || {
                              label: "Không đạt",
                              type: "neutral" as const,
                            };
                            return <AdminStatusBadge label={b.label} type={b.type} />;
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
                  </AdminTableCard>
                </div>
              ),
            },
            {
              key: "history",
              label: (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <HistoryOutlined /> Lịch sử kiểm duyệt ({reviews.length})
                </span>
              ),
              children: (
                <div className="space-y-5 pt-1">
                  <AdminTableCard>
                    <div className="p-4 bg-[#F0F8F6] border-b border-[#D6E5E2] font-bold text-[#163B40] text-sm">
                      Các phiên bản hồ sơ ({revisions.length})
                    </div>
                    <Table
                      size="small"
                      pagination={false}
                      dataSource={revisions}
                      rowKey="revisionNumber"
                      scroll={{ x: "max-content" }}
                      columns={[
                        {
                          title: "Phiên bản",
                          dataIndex: "revisionNumber",
                          key: "revisionNumber",
                          render: (r: number) => <Tag color="cyan">Phiên bản {r}</Tag>,
                        },
                        {
                          title: "Người gửi",
                          dataIndex: ["createdByMembershipId", "userId", "fullName"],
                          key: "creator",
                          render: (n: string) => n || "Cán bộ đơn vị",
                        },
                        {
                          title: "Thời gian gửi",
                          dataIndex: "submittedAt",
                          key: "submittedAt",
                          render: (d: string) => (d ? dayjs(d).format("HH:mm DD/MM/YYYY") : "—"),
                        },
                        {
                          title: "Kết luận đề xuất",
                          dataIndex: "proposedConclusion",
                          key: "proposedConclusion",
                          render: (c: string) => {
                            const b = c ? CONCLUSION_BADGE_MAP[c] : null;
                            return b ? <AdminStatusBadge label={b.label} type={b.type} /> : "—";
                          },
                        },
                        {
                          title: "Điểm số",
                          dataIndex: "totalScore",
                          key: "totalScore",
                          render: (s: number) => `${s ?? 0} đ`,
                        },
                        {
                          title: "Trạng thái",
                          dataIndex: "status",
                          key: "status",
                          render: (st: string) => {
                            const b = REVISION_STATUS_BADGE_MAP[st] || {
                              label: "Đã lưu",
                              type: "neutral" as const,
                            };
                            return <AdminStatusBadge label={b.label} type={b.type} />;
                          },
                        },
                      ]}
                    />
                  </AdminTableCard>

                  <Divider className="my-2" />

                  <AdminTableCard>
                    <div className="p-4 bg-[#F0F8F6] border-b border-[#D6E5E2] font-bold text-[#163B40] text-sm">
                      Lịch sử đánh giá & Phê duyệt ({reviews.length})
                    </div>
                    <Table
                      size="small"
                      pagination={false}
                      dataSource={reviews}
                      rowKey="_id"
                      scroll={{ x: "max-content" }}
                      columns={[
                        {
                          title: "Cấp kiểm duyệt",
                          dataIndex: "reviewLevel",
                          key: "reviewLevel",
                          render: (lvl: string) => (
                            <AdminStatusBadge
                              label={REVIEW_LEVEL_LABELS[lvl] || "Cấp đơn vị"}
                              type={lvl === "ADMIN" ? "warning" : "info"}
                            />
                          ),
                        },
                        {
                          title: "Người đánh giá",
                          dataIndex: ["reviewerUserId", "fullName"],
                          key: "reviewer",
                          render: (n: string) => n || "—",
                        },
                        {
                          title: "Quyết định",
                          dataIndex: "decision",
                          key: "decision",
                          render: (dec: string) => {
                            const b = REVIEW_DECISION_BADGE_MAP[dec] || {
                              label: dec,
                              type: "neutral" as const,
                            };
                            return <AdminStatusBadge label={b.label} type={b.type} />;
                          },
                        },
                        {
                          title: "Ý kiến / Lý do",
                          dataIndex: "reviewNote",
                          key: "reviewNote",
                          render: (n: string) => n || "—",
                        },
                        {
                          title: "Thời gian",
                          dataIndex: "reviewedAt",
                          key: "reviewedAt",
                          render: (d: string) => (d ? dayjs(d).format("HH:mm DD/MM/YYYY") : "—"),
                        },
                      ]}
                    />
                  </AdminTableCard>
                </div>
              ),
            },
          ]}
        />
      </Card>

      {/* Modal: Request Revision */}
      <Modal
        title="Yêu cầu chuyên viên chỉnh sửa hồ sơ"
        open={isRevisionModalOpen}
        onCancel={() => setIsRevisionModalOpen(false)}
        onOk={() => revisionForm.submit()}
        confirmLoading={requestRevisionMutation.isPending}
        okText="Gửi yêu cầu"
        cancelText="Hủy"
      >
        <Form form={revisionForm} layout="vertical" onFinish={(val) => requestRevisionMutation.mutate(val)}>
          <Form.Item
            name="requestedRevisionFields"
            label="Nhóm nội dung cần chỉnh sửa"
            rules={[{ required: true, message: "Vui lòng chọn ít nhất một nhóm nội dung" }]}
          >
            <Select
              mode="multiple"
              placeholder="Chọn các nhóm thông tin cần bổ sung/chỉnh sửa"
              options={[
                { value: "PERSONAL_INFO", label: "Thông tin cá nhân & Giấy tờ định danh" },
                { value: "GUARDIAN", label: "Thông tin người giám hộ" },
                { value: "SCHOOL", label: "Thông tin trường học & Học tập" },
                { value: "RESIDENCE", label: "Địa giới cư trú" },
                { value: "HARDSHIP", label: "Hoàn cảnh gia đình" },
                { value: "EVIDENCE", label: "Giấy tờ minh chứng" },
                { value: "MINUTES", label: "Biên bản xác minh" },
                { value: "PRIORITY_SCORE", label: "Căn cứ tính điểm ưu tiên" },
                { value: "CONCLUSION", label: "Kết luận thẩm định" },
                { value: "OTHER", label: "Nội dung khác" },
              ]}
            />
          </Form.Item>

          <Form.Item
            name="reviewNote"
            label="Lý do và hướng dẫn chỉnh sửa cụ thể"
            rules={[{ required: true, message: "Vui lòng nhập lý do cụ thể (tối thiểu 5 ký tự)", min: 5 }]}
          >
            <TextArea
              rows={4}
              placeholder="Nêu rõ thông tin chưa chính xác hoặc minh chứng cần bổ sung..."
            />
          </Form.Item>

          <Form.Item name="deadlineAt" label="Hạn hoàn thành chỉnh sửa">
            <DatePicker showTime className="w-full" placeholder="Chọn thời hạn" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Approve Report */}
      <Modal
        title="Xác nhận phê duyệt kết quả xác minh"
        open={isApproveModalOpen}
        onCancel={() => setIsApproveModalOpen(false)}
        onOk={() => approveForm.submit()}
        confirmLoading={approveMutation.isPending}
        okText="Xác nhận phê duyệt"
        cancelText="Hủy"
      >
        <Alert
          type="warning"
          showIcon
          className="mb-4 rounded-xl"
          title="Lưu ý quan trọng"
          description="Thao tác này phê duyệt kết quả xác minh ở cấp đơn vị đối tác để chuẩn bị bàn giao về Edunity."
        />

        <Form form={approveForm} layout="vertical" onFinish={(val) => approveMutation.mutate(val)}>
          <div className="bg-[#F5FAF9] border border-[#D6E5E2] p-3.5 rounded-xl mb-4 text-xs space-y-1.5">
            <div>
              Kết luận đề xuất:{" "}
              <strong>
                {(report.proposedConclusion && CONCLUSION_LABELS[report.proposedConclusion]) ||
                  "Chưa kết luận"}
              </strong>
            </div>
            <div>
              Điểm ưu tiên: <strong className="text-[#0F766E]">{priorityAssessment.proposedTotalScore ?? 0} điểm</strong>
            </div>
            <div>
              Cán bộ thực hiện:{" "}
              <strong>{report.preparedByMembershipId?.userId?.fullName || "Chuyên viên"}</strong>
            </div>
          </div>

          <Form.Item
            name="reviewNote"
            label="Ghi chú kiểm duyệt của Trưởng nhóm"
            initialValue="Đã kiểm tra minh chứng và đồng ý với kết luận xác minh"
          >
            <TextArea rows={3} placeholder="Ghi nhận căn cứ phê duyệt..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
