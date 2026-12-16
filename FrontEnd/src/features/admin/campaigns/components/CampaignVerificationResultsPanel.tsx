import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { AdminPageHero, AdminFilterBar, AdminFilterField, AdminTableCard } from "../../../../components/admin";
import AdminKpiCard from "../../../../components/admin/AdminKpiCard";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { nominationKeys, scholarshipNominationService } from "../../../../services/scholarshipNomination.service";
import { DocumentPreviewModal, type PreviewableFile } from "../../../../components/common/DocumentPreviewModal";
import { SchoolNominationPanel } from "./SchoolNominationPanel";
import { campaignKeys, campaignService } from "../../../../services/campaign.service";
import {
  Tabs,
  Table,
  Tag,
  Button,
  Space,
  Select,
  Input,
  Alert,
  Modal,
  Form,
  Spin,
  message,
  Empty,
  Divider,
  Descriptions,
  Tooltip,
} from "antd";
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  SearchOutlined,
  SafetyCertificateOutlined,
  BankOutlined,
  ArrowLeftOutlined,
  AuditOutlined,
  RedoOutlined,
  CheckSquareOutlined,
  EyeOutlined,
  FileTextOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import {
  verificationReviewService,
  verificationReviewKeys,
} from "../../../../services/verificationReview.service";
import { invalidateAllScholarshipWorkflowCaches } from "../../scholarships/scholarshipStatusDisplay";
import { humanizePriorityText } from "../../../../utils/priorityDisplay";
import {
  HANDOVER_STATUS_LABELS,
  HANDOVER_STATUS_COLORS,
  BATCH_STATUS_LABELS,
  BATCH_STATUS_COLORS,
  HARDSHIP_CATEGORY_LABELS,
  CONCLUSION_LABELS,
  type HandoverStatus,
  type VerificationBatchStatus,
} from "../../../../types/dossierVerification";
import { formatGradeLevelVN } from "../../../../types/verificationAssignment";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";

const { TextArea } = Input;

export interface CampaignVerificationResultsPanelProps {
  campaignId: string;
  embedded?: boolean;
  onGoToAwards?: () => void;
}

export function CampaignVerificationResultsPanel(props: CampaignVerificationResultsPanelProps) {
  const campaign = useQuery({
    queryKey: campaignKeys.adminDetail(props.campaignId),
    queryFn: () => campaignService.adminGetCampaign(props.campaignId),
  });
  if (campaign.isPending) return <Spin />;
  if (campaign.isError) return <Alert type="error" showIcon title="Không tải được chiến dịch"
    action={<Button onClick={() => campaign.refetch()}>Thử lại</Button>} />;
  return campaign.data.verificationWorkflow === "LEGACY_DIRECT"
    ? <LegacyVerificationResultsPanel {...props} />
    : <SchoolNominationPanel campaignId={props.campaignId} />;
}

const LegacyVerificationResultsPanel: React.FC<CampaignVerificationResultsPanelProps> = ({
  campaignId,
  embedded = false,
  onGoToAwards,
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [orgFilter, setOrgFilter] = useState<string | undefined>(undefined);
  const [conclusionFilter, setConclusionFilter] = useState<string | undefined>(undefined);
  const [handoverFilter, setHandoverFilter] = useState<string | undefined>(undefined);
  const [searchTerm, setSearchTerm] = useState("");

  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [detailRecord, setDetailRecord] = useState<any | null>(null);
  const [selectedBatchItemId, setSelectedBatchItemId] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [revisionForm] = Form.useForm();
  const [reopenForm] = Form.useForm();

  // Load results query
  const { data, isLoading, refetch } = useQuery({
    queryKey: verificationReviewKeys.campaignResults(campaignId || "", {
      page,
      limit,
      organizationId: orgFilter,
      conclusion: conclusionFilter,
      handoverStatus: handoverFilter,
    }),
    queryFn: () =>
      verificationReviewService.getCampaignVerificationResults(campaignId || "", {
        page,
        limit,
        organizationId: orgFilter,
        conclusion: conclusionFilter,
        handoverStatus: handoverFilter,
      }),
    enabled: Boolean(campaignId),
  });

  // Load readiness query
  const { data: readinessData, refetch: refetchReadiness } = useQuery({
    queryKey: verificationReviewKeys.readiness(campaignId || ""),
    queryFn: () => verificationReviewService.getVerificationReadiness(campaignId || ""),
    enabled: Boolean(campaignId),
  });

  // Load batches via Admin endpoint
  const { data: batchesData, refetch: refetchBatches } = useQuery({
    queryKey: verificationReviewKeys.batches({ campaignId, scope: "admin" }),
    queryFn: () => verificationReviewService.getAdminCampaignBatches(campaignId || "", { page: 1, limit: 50 }),
    enabled: Boolean(campaignId),
  });

  const invalidateAdminResultCaches = () => {
    invalidateAllScholarshipWorkflowCaches(queryClient);
    refetch();
    refetchReadiness();
    refetchBatches();
    void queryClient.invalidateQueries({ queryKey: nominationKeys.quotas(campaignId || "") });
  };

  const acceptItemMutation = useMutation({
    mutationFn: (itemId: string) => verificationReviewService.acceptBatchItem(itemId),
    onSuccess: (res) => {
      message.success(
        res?.eligibilityForRanking
          ? "Đã chấp nhận kết quả. Hồ sơ đã tự động chuyển sang danh sách xét chọn."
          : "Đã chấp nhận kết quả xác minh."
      );
      setDetailRecord(null);
      invalidateAdminResultCaches();
    },
    onError: (err: any) => message.error(err.message || "Lỗi khi chấp nhận kết quả"),
  });

  const requestRevisionMutation = useMutation({
    mutationFn: (values: any) =>
      verificationReviewService.requestRevisionItem(selectedBatchItemId || "", values),
    onSuccess: () => {
      message.success("Đã trả hồ sơ về đơn vị xác minh để chỉnh sửa.");
      setIsRevisionModalOpen(false);
      setDetailRecord(null);
      revisionForm.resetFields();
      invalidateAdminResultCaches();
    },
    onError: (err: any) => message.error(err.message || "Lỗi khi yêu cầu chỉnh sửa"),
  });

  const reopenMutation = useMutation({
    mutationFn: (values: any) =>
      verificationReviewService.reopenVerificationResult(selectedReportId || "", values),
    onSuccess: () => {
      message.success("Đã mở lại kết quả xác minh thành công.");
      setIsReopenModalOpen(false);
      reopenForm.resetFields();
      invalidateAdminResultCaches();
    },
    onError: (err: any) => message.error(err.message || "Lỗi khi mở lại kết quả"),
  });

  const bulkAcceptBatchMutation = useMutation({
    mutationFn: (batchId: string) => verificationReviewService.bulkAcceptBatch(batchId),
    onSuccess: (res) => {
      if (res.failedCount > 0) {
        message.warning(`Đã chấp nhận ${res.successCount}/${res.totalRequested} hồ sơ. Vui lòng kiểm tra các hồ sơ còn lại.`);
      } else {
        message.success(res.totalRequested === 0 ? "Đã chấp nhận danh sách 0 học sinh."
          : `Đã chấp nhận ${res.successCount}/${res.totalRequested} hồ sơ trong đợt.`);
      }
      invalidateAdminResultCaches();
    },
    onError: (err: any) => message.error(err.message || "Lỗi khi duyệt hàng loạt"),
  });
  const [confirmationPreview, setConfirmationPreview] = useState<PreviewableFile | null>(null);
  const [emptyRevision, setEmptyRevision] = useState<{ id: string; reason: string } | null>(null);
  const reviewBatch = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      scholarshipNominationService.reviewBatch(id, reason ? "REQUEST_REVISION" : "START", reason),
    onSuccess: () => {
      setEmptyRevision(null);
      invalidateAdminResultCaches();
    },
    onError: (err: Error) => message.error(err.message),
  });

  if (isLoading) {
    return (
      <div className="flex justify-center p-12">
        <Spin size="large" />
      </div>
    );
  }

  const campaign = data?.campaign;
  const stats = data?.stats;
  const organizations = data?.organizations || [];
  const items = data?.items || [];
  const batches = batchesData?.items || [];
  const isReadyForSelection = Boolean(
    (readinessData as any)?.isReadyForSelection ?? readinessData?.isReadyForPrompt05
  );

  const filteredItems = searchTerm
    ? items.filter(
        (it) =>
          it.applicationCode?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          it.studentName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          it.schoolName?.toLowerCase().includes(searchTerm.toLowerCase())
      )
    : items;

  const columns: ColumnsType<any> = [
    {
      title: "Hồ sơ & Học sinh",
      key: "student",
      width: 240,
      render: (_: any, r: any) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-600">{r.applicationCode || "—"}</div>
          <div className="font-semibold text-slate-900 break-words">{r.studentName || "—"}</div>
          <div className="text-xs text-slate-500 break-words">
            {r.schoolName ? `${r.schoolName} · ` : ""}
            {r.gradeLevel ? `${formatGradeLevelVN(r.gradeLevel)} · ` : ""}
            {r.wardName ? `${r.wardName}, ` : ""}
            {r.provinceName || ""}
          </div>
        </div>
      ),
    },
    {
      title: "Đơn vị & Người thực hiện",
      key: "organizationName",
      width: 220,
      render: (_: any, r: any) => (
        <div className="space-y-0.5">
          <div className="text-xs text-slate-800 font-semibold break-words">{r.organizationName || "—"}</div>
          <div className="text-xs text-slate-600 break-words">{r.verifierName || "—"}</div>
          {r.isSelfReviewed && (
            <Tag className="!m-0 !bg-slate-100 !text-slate-700 !border-slate-200 text-[10px]">
              Trưởng nhóm trực tiếp xác minh
            </Tag>
          )}
        </div>
      ),
    },
    {
      title: "Kết luận & Điểm",
      key: "approvedConclusion",
      width: 155,
      render: (_: any, r: any) => {
        const conc = r.approvedConclusion;
        return (
          <Space direction="vertical" size={2}>
            {conc ? (
              <Tag color={conc === "ELIGIBLE" ? "success" : conc === "INELIGIBLE" ? "error" : "warning"}>
                {CONCLUSION_LABELS[conc] || conc}
              </Tag>
            ) : (
              <Tag color="default">Chờ hoàn tất</Tag>
            )}
            <span className="font-bold text-teal-700 text-xs">{r.approvedPriorityScore ?? 0} điểm</span>
          </Space>
        );
      },
    },
    {
      title: "Minh chứng",
      key: "evidence",
      width: 105,
      align: "center",
      render: (_: any, r: any) => (
        <Tooltip title="Bấm Chi tiết để xem và tải minh chứng">
          <Button size="small" icon={<FileTextOutlined />} onClick={() => setDetailRecord(r)}>
            {r.evidenceCount ?? 0}/{r.totalEvidenceCount ?? 0}
          </Button>
        </Tooltip>
      ),
    },
    {
      title: "Ngày gửi & Hạn",
      key: "dates",
      width: 150,
      render: (_: any, r: any) => (
        <div className="text-xs space-y-0.5">
          <div className="text-slate-700 whitespace-nowrap">
            {r.submittedToAdminAt || r.approvedAt
              ? dayjs(r.submittedToAdminAt || r.approvedAt).format("DD/MM/YYYY HH:mm")
              : "Chưa gửi"}
          </div>
          {r.deadlineAt && (
            <div className={r.isOverdue ? "text-rose-600 font-semibold whitespace-nowrap" : "text-slate-400 whitespace-nowrap"}>
              Hạn: {dayjs(r.deadlineAt).format("DD/MM/YYYY")}
              {r.isOverdue ? " (Quá hạn)" : ""}
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Trạng thái đối soát",
      dataIndex: "handoverStatus",
      key: "handoverStatus",
      width: 165,
      render: (st: HandoverStatus, r: any) => {
        const label =
          st === "SUBMITTED_TO_ADMIN"
            ? "Chờ Admin duyệt"
            : HANDOVER_STATUS_LABELS[st] || st;
        return (
          <Space direction="vertical" size={2}>
            <Tag color={HANDOVER_STATUS_COLORS[st] || "default"} className="!whitespace-normal !h-auto !py-0.5 leading-snug">
              {label}
            </Tag>
            {r.eligibilityForRanking && (
              <Tag className="!m-0 !bg-teal-50 !text-teal-700 !border-teal-200">
                Đủ điều kiện xét chọn
              </Tag>
            )}
          </Space>
        );
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 210,
      fixed: "right",
      align: "right",
      render: (_: any, r: any) => (
        <Space wrap size="small">
          <Button size="small" icon={<EyeOutlined />} onClick={() => setDetailRecord(r)}>
            Chi tiết
          </Button>
          {r.handoverStatus === "SUBMITTED_TO_ADMIN" && r.batchItemId && (
            <>
              <Button
                type="primary"
                size="small"
                className="bg-teal-600 hover:bg-teal-700"
                icon={<CheckCircleOutlined />}
                loading={acceptItemMutation.isPending}
                onClick={() => acceptItemMutation.mutate(r.batchItemId)}
              >
                Chấp nhận kết quả
              </Button>
              <Button
                danger
                size="small"
                icon={<CloseCircleOutlined />}
                onClick={() => {
                  setSelectedBatchItemId(r.batchItemId);
                  setIsRevisionModalOpen(true);
                }}
              >
                Yêu cầu chỉnh sửa
              </Button>
            </>
          )}

          {r.handoverStatus === "ADMIN_ACCEPTED" && (
            <Button
              size="small"
              icon={<RedoOutlined />}
              onClick={() => {
                setSelectedReportId(r.reportId);
                setIsReopenModalOpen(true);
              }}
            >
              Mở lại
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="space-y-5 w-full min-w-0">
      {!embedded && (
        <AdminPageHero
          icon={<SafetyCertificateOutlined />}
          title={`Kết quả xác minh: ${campaign?.title || "Chiến dịch"}`}
          crumb="Kết quả xác minh"
          parents={[
            { label: "Chiến dịch", to: "/admin/campaigns" },
            { label: campaign?.title || "Chi tiết chiến dịch", to: `/admin/campaigns/${campaignId}` },
          ]}
          description="Tiếp nhận, kiểm tra và chấp nhận kết quả xác minh từ các đối tác trước khi xét chọn và cấp học bổng."
          extra={
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate(`/admin/campaigns/${campaignId}`)}
              className="rounded-xl"
            >
              Quay lại chiến dịch
            </Button>
          }
        />
      )}

      {/* 4 Unified KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <AdminKpiCard
          title="Hồ sơ đã tiếp nhận"
          value={(stats?.totalAssigned ?? 0).toLocaleString("vi-VN")}
          icon={<AuditOutlined />}
          detail={`Trên tổng ${stats?.totalApplications ?? 0} hồ sơ đăng ký`}
          variant="sky"
        />
        <AdminKpiCard
          title="Đơn vị đã bàn giao"
          value={(stats?.unitsSubmitted ?? 0).toLocaleString("vi-VN")}
          icon={<BankOutlined />}
          detail={`Trên tổng ${stats?.totalUnits ?? 0} đơn vị`}
          variant="teal"
        />
        <AdminKpiCard
          title="Đã chấp nhận"
          value={(stats?.adminAcceptedCount ?? 0).toLocaleString("vi-VN")}
          icon={<CheckCircleOutlined />}
          variant="mint"
        />
        <AdminKpiCard
          title="Ứng viên đủ ĐK xét chọn"
          value={(stats?.eligibilityForRankingCount ?? 0).toLocaleString("vi-VN")}
          icon={<CheckSquareOutlined />}
          variant="teal"
        />
      </div>

      {embedded && isReadyForSelection && onGoToAwards && (
        <Alert
          type="success"
          showIcon
          className="rounded-xl border-teal-200 bg-teal-50/70"
          message={<span className="font-semibold text-teal-900">Kết quả xác minh đã được nghiệm thu đầy đủ</span>}
          description={`Hiện có ${readinessData?.candidatesForRanking?.length || stats?.eligibilityForRankingCount || 0} ứng viên đủ điều kiện xét chọn học bổng.`}
          action={
            <Button
              type="primary"
              size="small"
              icon={<TrophyOutlined />}
              className="bg-teal-600 hover:bg-teal-700 rounded-lg"
              onClick={onGoToAwards}
            >
              Chuyển sang Xét chọn & Cấp học bổng
            </Button>
          }
        />
      )}

      {/* Main Sub-Tabs */}
      <Tabs
        defaultActiveKey="dossiers"
        items={[
          {
            key: "dossiers",
            label: (
              <span>
                <AuditOutlined /> Danh sách kết quả ({filteredItems.length})
              </span>
            ),
            children: (
              <div className="space-y-4 pt-1 min-w-0">
                <AdminTableCard>
                  <AdminFilterBar
                    title="Bộ lọc kết quả xác minh"
                    gridClassName="md:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_220px_190px_200px_auto]"
                    hasFilter={Boolean(searchTerm || orgFilter || conclusionFilter || handoverFilter)}
                    onReset={() => {
                      setSearchTerm("");
                      setOrgFilter(undefined);
                      setConclusionFilter(undefined);
                      setHandoverFilter(undefined);
                      setPage(1);
                    }}
                  >
                    <AdminFilterField label="Tìm kiếm">
                      <Input
                        prefix={<SearchOutlined className="text-slate-400" />}
                        placeholder="Mã hồ sơ, tên, trường..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        allowClear
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Đơn vị xác minh">
                      <Select
                        className="w-full"
                        placeholder="Tất cả đơn vị"
                        value={orgFilter}
                        onChange={(v) => {
                          setOrgFilter(v);
                          setPage(1);
                        }}
                        allowClear
                        options={organizations.map((o) => ({
                          value: o.id,
                          label: `${o.name} (${o.code})`,
                        }))}
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Kết luận">
                      <Select
                        className="w-full"
                        placeholder="Tất cả kết luận"
                        value={conclusionFilter}
                        onChange={(v) => {
                          setConclusionFilter(v);
                          setPage(1);
                        }}
                        allowClear
                        options={[
                          { value: "ELIGIBLE", label: "Đủ điều kiện" },
                          { value: "INELIGIBLE", label: "Không đủ điều kiện" },
                          { value: "UNABLE_TO_VERIFY", label: "Chưa đủ căn cứ" },
                        ]}
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Nghiệm thu bàn giao">
                      <Select
                        className="w-full"
                        placeholder="Tất cả trạng thái"
                        value={handoverFilter}
                        onChange={(v) => {
                          setHandoverFilter(v);
                          setPage(1);
                        }}
                        allowClear
                        options={[
                          { value: "SUBMITTED_TO_ADMIN", label: "Chờ Admin duyệt" },
                          { value: "ADMIN_ACCEPTED", label: "Đã chấp nhận kết quả" },
                          { value: "ADMIN_REVISION_REQUIRED", label: "Yêu cầu đơn vị chỉnh sửa" },
                        ]}
                      />
                    </AdminFilterField>
                  </AdminFilterBar>

                  <div className="w-full min-w-0 overflow-x-auto bg-white">
                    <Table
                      size="middle"
                      scroll={{ x: "max-content" }}
                      columns={columns}
                      dataSource={filteredItems}
                      rowKey="reportId"
                      pagination={{
                        current: page,
                        pageSize: limit,
                        total: data?.total || 0,
                        onChange: (p, l) => {
                          setPage(p);
                          setLimit(l);
                        },
                      }}
                      locale={{
                        emptyText: <Empty description="Chưa có kết quả xác minh nào phù hợp" />,
                      }}
                    />
                  </div>
                </AdminTableCard>
              </div>
            ),
          },
          {
            key: "batches",
            label: (
              <span>
                <BankOutlined /> Đợt bàn giao ({batches.length})
              </span>
            ),
            children: (
              <div className="space-y-4 pt-1 min-w-0">
                <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <Table
                    size="middle"
                    scroll={{ x: "max-content" }}
                    dataSource={batches}
                    rowKey="_id"
                    locale={{ emptyText: <Empty description="Chưa có đợt bàn giao nào" /> }}
                    columns={[
                      {
                        title: "Mã đợt",
                        dataIndex: "batchCode",
                        key: "batchCode",
                        width: 150,
                        render: (c: string) => <span className="font-semibold text-slate-900 whitespace-nowrap">{c}</span>,
                      },
                      {
                        title: "Đơn vị xác minh",
                        dataIndex: ["organizationId", "name"],
                        key: "orgName",
                        width: 220,
                      },
                      {
                        title: "Số hồ sơ",
                        dataIndex: "totalIncludedCount",
                        key: "totalIncludedCount",
                        width: 100,
                        align: "center",
                        render: (cnt: number) => <strong>{cnt} hồ sơ</strong>,
                      },
                      {
                        title: "Kết quả",
                        key: "counts",
                        width: 230,
                        render: (_: any, r: any) => (
                          <Space size="small" wrap>
                            <Tag color="success">Đủ: {r.eligibleCount}</Tag>
                            <Tag color="error">Không đủ: {r.ineligibleCount}</Tag>
                            <Tag color="warning">Chưa rõ: {r.unableToVerifyCount}</Tag>
                          </Space>
                        ),
                      },
                      {
                        title: "Văn bản xác nhận",
                        key: "confirmationDocument",
                        width: 160,
                        render: (_: any, r: any) =>
                          r.confirmationDocument?.storageKey ? (
                            <Button
                              size="small"
                              onClick={async () => {
                                try {
                                  const { url } = await scholarshipNominationService.getFileUrl(r.confirmationDocument.storageKey);
                                  setConfirmationPreview({
                                    url, fileName: r.confirmationDocument.originalFileName || "Công văn xác nhận.pdf",
                                  });
                                } catch (err: any) {
                                  message.error(err?.message || "Không mở được văn bản");
                                }
                              }}
                            >
                              Xem văn bản
                            </Button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          ),
                      },
                      {
                        title: "Trạng thái",
                        dataIndex: "status",
                        key: "status",
                        width: 155,
                        render: (st: VerificationBatchStatus) => (
                          <Tag color={BATCH_STATUS_COLORS[st] || "default"}>
                            {BATCH_STATUS_LABELS[st] || st}
                          </Tag>
                        ),
                      },
                      {
                        title: "Thao tác",
                        key: "actions",
                        width: 300,
                        fixed: "right",
                        align: "right",
                        render: (_: any, r: any) => (
                          <Space size="small" wrap>
                            <Link to={`/admin/verification-batches/${r._id}`}>
                              <Button size="small">Xem chi tiết</Button>
                            </Link>
                            {r.status === "SUBMITTED_TO_ADMIN" && r.confirmationDocument?.storageKey && (
                              <Button size="small" loading={reviewBatch.isPending}
                                onClick={() => reviewBatch.mutate({ id: r._id })}>Bắt đầu kiểm tra</Button>
                            )}
                            {["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING"].includes(r.status) &&
                              r.nominationSubmission?.nomineeCount === 0 && (
                                <Button size="small" onClick={() => setEmptyRevision({ id: r._id, reason: "" })}>
                                  Yêu cầu chỉnh sửa
                                </Button>
                              )}
                            {(["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING"].includes(r.status) ||
                              (r.status === "PARTIALLY_ACCEPTED" &&
                                r.acceptedCount + r.revisionRequiredCount < r.totalIncludedCount)) && (
                              <Button
                                type="primary"
                                size="small"
                                className="bg-teal-600 hover:bg-teal-700"
                                loading={bulkAcceptBatchMutation.isPending}
                                onClick={() => bulkAcceptBatchMutation.mutate(r._id)}
                              >
                                Chấp nhận đợt
                              </Button>
                            )}
                          </Space>
                        ),
                      },
                    ]}
                  />
                </div>
              </div>
            ),
          },
          {
            key: "readiness",
            label: (
              <span>
                <CheckSquareOutlined /> Nghiệm thu ({readinessData?.candidatesForRanking?.length || 0})
              </span>
            ),
            children: (
              <div className="space-y-5 pt-1 min-w-0">
                {isReadyForSelection ? (
                  <Alert
                    type="success"
                    showIcon
                    message="Toàn chiến dịch đã sẵn sàng chuyển sang bước xét chọn học bổng"
                    description={`Đã kiểm tra đầy đủ hồ sơ, không có xung đột, có ${readinessData?.candidatesForRanking?.length || 0} ứng viên đủ điều kiện xét chọn.`}
                    className="rounded-xl"
                  />
                ) : (
                  <Alert
                    type="warning"
                    showIcon
                    message="Chiến dịch chưa hoàn tất toàn bộ điều kiện nghiệm thu xác minh"
                    description="Vui lòng xử lý các điều kiện chưa đạt bên dưới trước khi thực hiện xét chọn và phân bổ học bổng."
                    className="rounded-xl"
                  />
                )}

                <div className="space-y-2.5">
                  <h4 className="font-bold text-slate-800 text-sm m-0">Kiểm tra điều kiện nghiệm thu</h4>
                  {readinessData?.checklist?.map((c: any) => (
                    <div
                      key={c.criterion}
                      className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                        c.passed ? "bg-emerald-50/70 border-emerald-200" : "bg-amber-50/80 border-amber-200"
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-slate-800 text-sm">{c.label}</div>
                        <div className="text-xs text-slate-600 mt-0.5">{c.detail}</div>
                      </div>
                      <Tag color={c.passed ? "success" : "warning"} className="font-semibold !mr-0">
                        {c.passed ? "ĐẠT" : "CHƯA ĐẠT"}
                      </Tag>
                    </div>
                  ))}
                </div>

                <Divider className="my-4" />
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-800 text-sm m-0">
                    Danh sách ứng viên đủ điều kiện xét chọn ({readinessData?.candidatesForRanking?.length || 0})
                  </h4>
                  <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <Table
                      size="small"
                      scroll={{ x: "max-content" }}
                      pagination={{ pageSize: 10 }}
                      dataSource={readinessData?.candidatesForRanking || []}
                      rowKey="applicationId"
                      locale={{ emptyText: <Empty description="Chưa có ứng viên đủ điều kiện" /> }}
                      columns={[
                        { title: "Mã hồ sơ", dataIndex: "applicationCode", key: "applicationCode", width: 150 },
                        { title: "Học sinh", dataIndex: "studentName", key: "studentName", width: 180 },
                        { title: "Đơn vị xác minh", dataIndex: "organizationName", key: "organizationName", width: 220 },
                        {
                          title: "Điểm ưu tiên chính thức",
                          dataIndex: "acceptedPriorityScore",
                          key: "acceptedPriorityScore",
                          width: 170,
                          render: (s: number) => <span className="font-bold text-teal-700">{s} điểm</span>,
                        },
                        {
                          title: "Kết quả kiểm tra",
                          dataIndex: "eligibilityForRanking",
                          key: "eligibilityForRanking",
                          width: 150,
                          render: () => <Tag color="success">Đủ điều kiện</Tag>,
                        },
                      ]}
                    />
                  </div>
                </div>
              </div>
            ),
          },
        ]}
      />

      {/* Modal: Detail & Evidence Viewer */}
      <DocumentPreviewModal file={confirmationPreview} onClose={() => setConfirmationPreview(null)} />
      <Modal
        title="Yêu cầu chỉnh sửa danh sách 0 học sinh"
        open={Boolean(emptyRevision)}
        onCancel={() => setEmptyRevision(null)}
        onOk={() => { if (emptyRevision) reviewBatch.mutate(emptyRevision); }}
        okText="Gửi yêu cầu"
        okButtonProps={{ disabled: (emptyRevision?.reason.trim().length ?? 0) < 5 }}
        confirmLoading={reviewBatch.isPending}
      >
        <Input.TextArea aria-label="Lý do yêu cầu chỉnh sửa" placeholder="Lý do yêu cầu chỉnh sửa"
          rows={3} maxLength={1000} value={emptyRevision?.reason || ""}
          onChange={(event) => setEmptyRevision((current) => current && { ...current, reason: event.target.value })} />
      </Modal>
      <Modal
        title={
          <span className="font-bold text-slate-800">
            Chi tiết kết quả xác minh — {detailRecord?.applicationCode || ""}
          </span>
        }
        open={Boolean(detailRecord)}
        onCancel={() => setDetailRecord(null)}
        width={820}
        footer={
          <Space>
            {detailRecord?.handoverStatus === "SUBMITTED_TO_ADMIN" && detailRecord?.batchItemId && (
              <>
                <Button
                  type="primary"
                  className="bg-teal-600 hover:bg-teal-700"
                  icon={<CheckCircleOutlined />}
                  loading={acceptItemMutation.isPending}
                  onClick={() => acceptItemMutation.mutate(detailRecord.batchItemId)}
                >
                  Chấp nhận kết quả
                </Button>
                <Button
                  danger
                  icon={<CloseCircleOutlined />}
                  onClick={() => {
                    setSelectedBatchItemId(detailRecord.batchItemId);
                    setIsRevisionModalOpen(true);
                  }}
                >
                  Yêu cầu chỉnh sửa
                </Button>
              </>
            )}
            <Button onClick={() => setDetailRecord(null)}>Đóng</Button>
          </Space>
        }
      >
        {detailRecord && (
          <div className="space-y-4">
            <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
              <Descriptions.Item label="Học sinh">{detailRecord.studentName || "—"}</Descriptions.Item>
              <Descriptions.Item label="Mã hồ sơ">{detailRecord.applicationCode || "—"}</Descriptions.Item>
              <Descriptions.Item label="Trường học">
                {detailRecord.schoolName || "—"} ({formatGradeLevelVN(detailRecord.gradeLevel)})
              </Descriptions.Item>
              <Descriptions.Item label="Địa bàn cư trú">
                {detailRecord.wardName ? `${detailRecord.wardName}, ` : ""}
                {detailRecord.provinceName || "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Đơn vị xác minh">{detailRecord.organizationName || "—"}</Descriptions.Item>
              <Descriptions.Item label="Người thực hiện">
                {detailRecord.verifierName || "—"}
                {detailRecord.isSelfReviewed ? " (Trưởng nhóm)" : ""}
              </Descriptions.Item>
              <Descriptions.Item label="Kết luận">
                <Tag
                  color={
                    detailRecord.approvedConclusion === "ELIGIBLE"
                      ? "success"
                      : detailRecord.approvedConclusion === "INELIGIBLE"
                      ? "error"
                      : "warning"
                  }
                >
                  {CONCLUSION_LABELS[detailRecord.approvedConclusion] || detailRecord.approvedConclusion || "Chưa kết luận"}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Điểm ưu tiên">
                <span className="font-bold text-teal-700">{detailRecord.approvedPriorityScore ?? 0} điểm</span>
              </Descriptions.Item>
              <Descriptions.Item label="Ngày gửi Admin">
                {detailRecord.submittedToAdminAt
                  ? dayjs(detailRecord.submittedToAdminAt).format("DD/MM/YYYY HH:mm")
                  : "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Đợt bàn giao">{detailRecord.batchCode || "—"}</Descriptions.Item>
              <Descriptions.Item label="Căn cứ kết luận" span={2}>
                {detailRecord.conclusionReason || "Không có ghi chú thêm."}
              </Descriptions.Item>
            </Descriptions>

            {(detailRecord.verifiedHardshipCategories || []).length > 0 && (
              <div>
                <h4 className="font-semibold text-slate-800 text-xs uppercase mb-1.5">
                  Tiêu chí hoàn cảnh đã xác minh
                </h4>
                <Space wrap>
                  {(detailRecord.verifiedHardshipCategories || []).map((h: any) => (
                    <Tag key={h.categoryKey} color="green">
                      {HARDSHIP_CATEGORY_LABELS[h.categoryKey] || h.categoryKey}
                      {h.notes ? ` — ${h.notes}` : ""}
                    </Tag>
                  ))}
                </Space>
              </div>
            )}

            {(detailRecord.scoreBreakdown || []).length > 0 && (
              <div>
                <h4 className="font-semibold text-slate-800 text-xs uppercase mb-1.5">
                  Chi tiết điểm ưu tiên ({detailRecord.approvedPriorityScore ?? 0} điểm)
                </h4>
                <Table
                  size="small"
                  pagination={false}
                  scroll={{ x: "max-content" }}
                  rowKey="criterionCode"
                  dataSource={detailRecord.scoreBreakdown || []}
                  columns={[
                    {
                      title: "Tiêu chí",
                      dataIndex: "label",
                      key: "label",
                      render: (v: string) => humanizePriorityText(v),
                    },
                    {
                      title: "Điểm cộng",
                      dataIndex: "awardedPoints",
                      key: "awardedPoints",
                      width: 100,
                      align: "center",
                      render: (p: number) => (
                        <span className={p > 0 ? "font-bold text-teal-700" : "text-slate-400"}>
                          +{p} điểm
                        </span>
                      ),
                    },
                    {
                      title: "Trạng thái",
                      dataIndex: "verificationStatus",
                      key: "verificationStatus",
                      width: 120,
                      render: (st: string) => (
                        <Tag color={st === "VERIFIED" ? "green" : st === "EXCLUSIVE_EXCLUDED" ? "orange" : "default"}>
                          {st === "VERIFIED" ? "Đạt" : st === "EXCLUSIVE_EXCLUDED" ? "Không cộng trùng nhóm" : "Không đạt"}
                        </Tag>
                      ),
                    },
                    {
                      title: "Căn cứ",
                      dataIndex: "reason",
                      key: "reason",
                      render: (rs: string) => humanizePriorityText(rs || "") || "—",
                    },
                  ]}
                />
              </div>
            )}

            <div>
              <h4 className="font-semibold text-slate-800 text-xs uppercase mb-1.5">
                Tài liệu minh chứng đính kèm ({(detailRecord.evidenceReferences || []).length})
              </h4>
              <Table
                size="small"
                scroll={{ x: "max-content" }}
                pagination={false}
                rowKey="documentId"
                dataSource={detailRecord.evidenceReferences || []}
                locale={{ emptyText: "Không có tài liệu minh chứng đính kèm" }}
                columns={[
                  { title: "Tên tài liệu", dataIndex: "title", key: "title" },
                  {
                    title: "Trạng thái",
                    dataIndex: "status",
                    key: "status",
                    render: (st: string) => (
                      <Tag color={st === "VERIFIED" ? "green" : st === "REJECTED" ? "red" : "gold"}>
                        {st === "VERIFIED" ? "Hợp lệ" : st === "REJECTED" ? "Không hợp lệ" : "Chờ kiểm tra"}
                      </Tag>
                    ),
                  },
                  {
                    title: "Xem / Tải",
                    key: "view",
                    render: (_: any, doc: any) =>
                      doc.fileUrl ? (
                        <Button
                          size="small"
                          type="link"
                          icon={<EyeOutlined />}
                          onClick={() => window.open(doc.fileUrl, "_blank", "noopener,noreferrer")}
                        >
                          Mở file
                        </Button>
                      ) : (
                        <span className="text-slate-400 text-xs">Không có file</span>
                      ),
                  },
                ]}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Admin Request Revision */}
      <Modal
        title="Yêu cầu đơn vị xác minh chỉnh sửa kết quả"
        open={isRevisionModalOpen}
        onCancel={() => setIsRevisionModalOpen(false)}
        onOk={() => revisionForm.submit()}
        confirmLoading={requestRevisionMutation.isPending}
        okText="Gửi yêu cầu"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
      >
        <Form form={revisionForm} layout="vertical" onFinish={(val) => requestRevisionMutation.mutate(val)}>
          <Form.Item
            name="reason"
            label="Lý do yêu cầu điều chỉnh"
            rules={[{ required: true, message: "Vui lòng nhập lý do cụ thể (tối thiểu 5 ký tự)", min: 5 }]}
          >
            <TextArea rows={4} placeholder="Nêu rõ lý do minh chứng chưa đủ căn cứ hoặc sai lệch thông tin..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Admin Reopen */}
      <Modal
        title="Mở lại kết quả xác minh đã chấp nhận"
        open={isReopenModalOpen}
        onCancel={() => setIsReopenModalOpen(false)}
        onOk={() => reopenForm.submit()}
        confirmLoading={reopenMutation.isPending}
        okText="Xác nhận mở lại"
        cancelText="Hủy"
      >
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message="Lưu ý"
          description="Hồ sơ sẽ bị thu hồi trạng thái Đủ điều kiện xét chọn và trả về cho đơn vị xác minh kiểm tra lại."
        />
        <Form form={reopenForm} layout="vertical" onFinish={(val) => reopenMutation.mutate(val)}>
          <Form.Item
            name="reason"
            label="Lý do mở lại kết quả"
            rules={[{ required: true, message: "Vui lòng nhập lý do cụ thể", min: 5 }]}
          >
            <TextArea rows={3} placeholder="Ghi nhận căn cứ mở lại hồ sơ..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
