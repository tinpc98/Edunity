import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Typography,
  Button,
  Card,
  Row,
  Col,
  Tag,
  Progress,
  Tabs,
  Table,
  Avatar,
  Skeleton,
  Alert,
  Popconfirm,
  App,
  Select,
  Modal,
  Input,
  DatePicker,
  Form,
  Space,
  Checkbox,
  Descriptions,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  RocketOutlined,
  StopOutlined,
  ArrowLeftOutlined,
  ReloadOutlined,
  DeleteOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  RedoOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  DollarCircleOutlined,
  TeamOutlined,
  TrophyOutlined,
  FileDoneOutlined,
  SafetyCertificateOutlined,
  WalletOutlined,
  FundOutlined,
} from "@ant-design/icons";
import { AdminPageHero, AdminTableCard } from "../../../components/admin";
import AdminKpiCard from "../../../components/admin/AdminKpiCard";
import { campaignService, campaignKeys } from "../../../services/campaign.service";
import type {
  SponsorContribution,
  ContributionStatus,
} from "../../../types/campaign";
import {
  CONTRIBUTION_STATUS_LABELS,
  CONTRIBUTION_STATUS_COLORS,
  FUNDING_STATUS_LABELS,
  FUNDING_STATUS_COLORS,
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUS_COLORS,
} from "../../../types/campaign";
import { getCampaignDisplayStatus } from "../../../utils/campaign";
import dayjs from "dayjs";
import { formatVND } from "../../../types/payment";
import { scholarshipApplicationService, scholarshipApplicationKeys } from "../../../services/scholarshipApplication.service";
import type { ScholarshipApplication } from "../../../types/scholarship";
import { SCHOLARSHIP_APP_STATUS_LABELS } from "../../../types/scholarship";
import {
  resolveAdminApplicationStatusDisplay,
  invalidateAllScholarshipWorkflowCaches,
} from "../scholarships/scholarshipStatusDisplay";
import { ROUTES } from "../../../routes/routePaths";
import { CampaignAssignmentsSection } from "./components/CampaignAssignmentsSection";
import { NominationQuotaSection } from "./components/NominationQuotaSection";
import { CampaignVerificationResultsPanel } from "./components/CampaignVerificationResultsPanel";
import { CampaignAwardPanel } from "./components/CampaignAwardPanel";
import { AdminCampaignTransparencyTab } from "./components/AdminCampaignTransparencyTab";
import { toVietnamCampaignBoundary, getVietnamDateKey, validateCampaignDates } from "../../../utils/vietnamCampaignTime";
import { humanizePriorityText } from "../../../utils/priorityDisplay";

const { Paragraph } = Typography;

export default function CampaignDetailPage() {
  const { campaignId } = useParams<{ campaignId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [activeTab, setActiveTab] = useState("overview");
  const [dossierSubTab, setDossierSubTab] = useState("applications");
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconcileDetailOpen, setReconcileDetailOpen] = useState(false);
  const [reconcileReason, setReconcileReason] = useState("");
  const [renderTimeMs] = useState(() => Date.now());
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAndPublish, setScheduleAndPublish] = useState(false);
  const [scheduleForm] = Form.useForm();

  // State cho Modal gia hạn khi mở lại gây quỹ / nhận hồ sơ
  const [reopenFundingOpen, setReopenFundingOpen] = useState(false);
  const [reopenFundingDate, setReopenFundingDate] = useState<any>(null);
  const [reopenApplicationOpen, setReopenApplicationOpen] = useState(false);
  const [reopenApplicationDate, setReopenApplicationDate] = useState<any>(null);
  const [reopenCampaignOpen, setReopenCampaignOpen] = useState(false);
  const [reopenCampaignForm] = Form.useForm();

  const [contribPage, setContribPage] = useState<number>(1);
  const [contribPageSize, setContribPageSize] = useState<number>(10);
  const [applicationStatus, setApplicationStatus] = useState("ALL");
  const [applicationPage, setApplicationPage] = useState(1);
  const applicationPageSize = 10;

  // Fetch campaign details
  const {
    data: campaign,
    isLoading: isLoadingCampaign,
    isError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: campaignKeys.adminDetail(campaignId || ""),
    queryFn: () => (campaignId ? campaignService.adminGetCampaign(campaignId) : null),
    enabled: Boolean(campaignId && campaignId !== "undefined"),
  });

  const { data: applicationsData, isLoading: isLoadingApplications } = useQuery({
    queryKey: scholarshipApplicationKeys.adminList({
      campaignId,
      status: applicationStatus,
      page: applicationPage,
      pageSize: applicationPageSize,
    }),
    queryFn: () => scholarshipApplicationService.adminListApplications({
      campaignId,
      status: applicationStatus,
      page: applicationPage,
      pageSize: applicationPageSize,
    }),
    enabled: Boolean(campaignId && campaignId !== "undefined") && (activeTab === "dossiers" || dossierSubTab === "applications"),
  });

  // Fetch campaign contributions
  const {
    data: contributionsData,
    isLoading: isLoadingContributions,
  } = useQuery({
    queryKey: campaignKeys.adminContributions(campaignId || "", { page: contribPage, pageSize: contribPageSize }),
    queryFn: () =>
      campaignId
        ? campaignService.adminListContributions(campaignId, {
            page: contribPage,
            pageSize: contribPageSize,
          })
        : null,
    enabled: Boolean(campaignId && campaignId !== "undefined"),
  });

  // Publish / Close mutations
  const publishMutation = useMutation({
    mutationFn: (id: string) => campaignService.publishCampaign(id),
    onSuccess: () => {
      message.success("Đã phát hành chiến dịch sang trạng thái Đang gây quỹ.");
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => {
      const missingDates = err.details?.missing as string[] | undefined;
      message.error(
        missingDates?.length
          ? "Cần cấu hình đủ lịch vận động và lịch nhận hồ sơ trước khi phát hành."
          : err.message || "Không thể phát hành chiến dịch."
      );
    },
  });

  const closeMutation = useMutation({
    mutationFn: (id: string) => campaignService.closeCampaign(id),
    onSuccess: () => {
      message.success("Đã đóng chính thức toàn bộ chiến dịch.");
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => {
      message.error(err.message || "Không thể đóng chiến dịch.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => campaignService.deleteCampaign(id),
    onSuccess: () => {
      message.success("Đã xóa chiến dịch nháp thành công.");
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
      navigate(ROUTES.ADMIN.CAMPAIGNS);
    },
    onError: (err: any) => {
      message.error(err.message || "Không thể xóa chiến dịch nháp.");
    },
  });

  const pauseFundingMutation = useMutation({
    mutationFn: () => campaignService.pauseFunding(campaignId || ""),
    onSuccess: () => {
      message.success("Đã tạm dừng nhận tài trợ gây quỹ.");
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => message.error(err.message || "Không thể tạm dừng gây quỹ."),
  });

  const resumeFundingMutation = useMutation({
    mutationFn: (payload?: { newFundingEnd?: string }) => campaignService.resumeFunding(campaignId || "", payload),
    onSuccess: () => {
      message.success("Đã tiếp tục/mở lại nhận tài trợ gây quỹ thành công.");
      setReopenFundingOpen(false);
      setReopenFundingDate(null);
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => message.error(err.message || "Không thể mở lại gây quỹ."),
  });

  const closeFundingMutation = useMutation({
    mutationFn: () => campaignService.closeFunding(campaignId || ""),
    onSuccess: () => {
      message.success("Đã đóng nhận tài trợ gây quỹ chính thức.");
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => message.error(err.message || "Không thể đóng gây quỹ."),
  });

  const pauseApplicationsMutation = useMutation({
    mutationFn: () => campaignService.pauseApplications(campaignId || ""),
    onSuccess: () => {
      message.success("Đã tạm dừng tiếp nhận hồ sơ mới.");
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => message.error(err.message || "Không thể tạm dừng nhận hồ sơ."),
  });

  const resumeApplicationsMutation = useMutation({
    mutationFn: (payload?: { newApplicationEnd?: string }) => campaignService.resumeApplications(campaignId || "", payload),
    onSuccess: () => {
      message.success("Đã tiếp tục/mở lại tiếp nhận hồ sơ thành công.");
      setReopenApplicationOpen(false);
      setReopenApplicationDate(null);
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => message.error(err.message || "Không thể mở lại nhận hồ sơ."),
  });

  const closeApplicationsMutation = useMutation({
    mutationFn: () => campaignService.closeApplications(campaignId || ""),
    onSuccess: () => {
      message.success("Đã đóng tiếp nhận hồ sơ chính thức.");
      invalidateAllScholarshipWorkflowCaches(queryClient);
    },
    onError: (err: any) => message.error(err.message || "Không thể đóng nhận hồ sơ."),
  });

  const reconcileMutation = useMutation({
    mutationFn: () => campaignService.reconcileFunding(campaignId || "", reconcileReason),
    onSuccess: () => {
      message.success("Đã đối soát và lưu số suất học bổng chính thức.");
      setReconcileOpen(false);
      setReconcileReason("");
      invalidateAllScholarshipWorkflowCaches(queryClient);
    },
    onError: (err: any) => message.error(err.message || "Không thể đối soát nguồn tài trợ."),
  });

  const reopenCampaignMutation = useMutation({
    mutationFn: (payload: {
      reason: string;
      newFundingEnd?: string;
      newApplicationEnd?: string;
      reopenFunding?: boolean;
      reopenApplications?: boolean;
      confirmReopenReconciled?: boolean;
    }) => campaignService.reopenCampaign(campaignId || "", payload),
    onSuccess: () => {
      message.success("Đã khôi phục chiến dịch thành công.");
      setReopenCampaignOpen(false);
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
    },
    onError: (err: any) => message.error(err.message || "Không thể khôi phục chiến dịch."),
  });

  const scheduleMutation = useMutation({
    mutationFn: (payload: {
      fundingStart: string;
      fundingEnd: string;
      applicationStart: string;
      applicationEnd: string;
      eligibilityCriteria?: string;
      timelineMode?: "SEQUENTIAL" | "PARALLEL";
    }) =>
      campaignService.updateCampaign(campaignId || "", payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
      message.success("Đã lưu thông tin cấu hình và lịch chiến dịch.");
    },
  });

  const openScheduleModal = (publishAfterSave: boolean) => {
    setScheduleAndPublish(publishAfterSave);
    setScheduleOpen(true);
  };

  const saveSchedule = async () => {
    if (!campaign) return;
    try {
      const values = await scheduleForm.validateFields();
      const dateValidation = validateCampaignDates({
        fundingStart: values.fundingStart,
        fundingEnd: values.fundingEnd,
        applicationStart: values.applicationStart,
        applicationEnd: values.applicationEnd,
        timelineMode: "SEQUENTIAL",
      });
      if (!dateValidation.valid) {
        message.error(dateValidation.errorMessage || "Lịch chiến dịch không hợp lệ.");
        return;
      }
      const payload: any = {
        fundingStart: values.fundingStart ? values.fundingStart.toISOString() : "",
        fundingEnd: values.fundingEnd ? values.fundingEnd.toISOString() : "",
        applicationStart: values.applicationStart ? values.applicationStart.toISOString() : "",
        applicationEnd: values.applicationEnd ? values.applicationEnd.toISOString() : "",
        timelineMode: "SEQUENTIAL",
      };
      if (values.eligibilityCriteria !== undefined) {
        payload.eligibilityCriteria = values.eligibilityCriteria.trim();
      }
      await scheduleMutation.mutateAsync(payload);
      if (scheduleAndPublish) await publishMutation.mutateAsync(campaign.id);
      setScheduleOpen(false);
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err.message || "Không thể lưu lịch hoặc phát hành chiến dịch.");
    }
  };

  const scheduleComplete = Boolean(
    campaign?.fundingStart &&
    campaign?.fundingEnd &&
    campaign?.applicationStart &&
    campaign?.applicationEnd &&
    campaign?.eligibilityCriteria?.trim()
  );

  if (isLoadingCampaign) {
    return (
      <div className="p-8 max-w-6xl mx-auto space-y-6">
        <Skeleton active paragraph={{ rows: 8 }} />
      </div>
    );
  }

  if (isError || !campaign) {
    return (
      <div className="p-8 max-w-4xl mx-auto text-center space-y-4">
        <Alert
          type="error"
          message="Không tìm thấy chiến dịch"
          description="Chiến dịch học bổng không tồn tại trên hệ thống."
          showIcon
        />
        <Link to={ROUTES.ADMIN.CAMPAIGNS}>
          <Button icon={<ArrowLeftOutlined />}>Quay lại danh sách chiến dịch</Button>
        </Link>
      </div>
    );
  }

  const contributions = contributionsData?.items || [];
  const totalContributions = contributionsData?.total || 0;

  const sponsorColumns: ColumnsType<SponsorContribution> = [
    {
      title: "Nhà tài trợ",
      dataIndex: "sponsorEmail",
      key: "sponsorEmail",
      render: (email: string, record) => (
        <div className="flex items-center gap-3">
          <Avatar className="bg-teal-50 text-teal-800 border border-teal-200 font-bold">
            {(email || record.sponsorId || "NT").substring(0, 2).toUpperCase()}
          </Avatar>
          <div>
            <div className="font-semibold text-slate-800 text-sm">
              {email || "Nhà tài trợ"}
            </div>
            <div className="text-[11px] text-slate-400">
              Mã tài trợ: {record.sponsorId.slice(0, 8).toUpperCase()}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: "Số tiền tài trợ",
      dataIndex: "amount",
      key: "amount",
      align: "right",
      render: (val: number) => (
        <span className="font-bold text-emerald-600 text-sm">{formatVND(val)}</span>
      ),
    },
    {
      title: "Mã đối soát",
      dataIndex: "paymentReference",
      key: "paymentReference",
      render: (ref: string) => (
        <span className="font-mono text-xs text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
          {ref || "-"}
        </span>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "contributionStatus",
      key: "contributionStatus",
      align: "center",
      render: (status: ContributionStatus) => (
        <Tag color={CONTRIBUTION_STATUS_COLORS[status] || "default"} className="font-medium">
          {CONTRIBUTION_STATUS_LABELS[status] || status}
        </Tag>
      ),
    },
    {
      title: "Thời gian",
      dataIndex: "contributedAt",
      key: "contributedAt",
      render: (date: string) => (
        <span className="text-xs text-slate-500">
          {new Date(date).toLocaleString("vi-VN")}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10 min-w-0">
      <AdminPageHero
        icon={<SafetyCertificateOutlined />}
        title={campaign.title}
        crumb={campaign.title}
        parents={[{ label: "Chiến dịch", to: ROUTES.ADMIN.CAMPAIGNS }]}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1">
            {(() => {
              const displayStatus = getCampaignDisplayStatus(campaign);
              return (
                <Tag color={displayStatus.color} className="font-semibold text-xs px-2.5 py-0.5 rounded-full m-0">
                  {displayStatus.label}
                </Tag>
              );
            })()}
            {campaign.status !== "DRAFT" && campaign.fundingStatus && (
              <Tag color={FUNDING_STATUS_COLORS[campaign.fundingStatus]} className="text-xs px-2.5 py-0.5 rounded-full m-0">
                Gây quỹ: {FUNDING_STATUS_LABELS[campaign.fundingStatus] || "Chưa bắt đầu"}
              </Tag>
            )}
            {campaign.status !== "DRAFT" && campaign.applicationStatus && (
              <Tag color={APPLICATION_STATUS_COLORS[campaign.applicationStatus]} className="text-xs px-2.5 py-0.5 rounded-full m-0">
                Hồ sơ: {APPLICATION_STATUS_LABELS[campaign.applicationStatus] || "Chưa mở"}
              </Tag>
            )}
          </div>
        }
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={ROUTES.ADMIN.CAMPAIGNS}>
              <Button icon={<ArrowLeftOutlined />} className="rounded-xl">
                Danh sách
              </Button>
            </Link>
            <Button
              icon={<ReloadOutlined spin={isFetching} />}
              onClick={() => refetch()}
              className="rounded-xl"
            >
              Làm mới
            </Button>

            {campaign.status === "DRAFT" && scheduleComplete && (
              <>
                <Button onClick={() => openScheduleModal(false)} className="rounded-xl">Sửa lịch</Button>
                <Popconfirm
                  title="Phát hành chiến dịch?"
                  description="Chiến dịch sẽ được chuyển sang trạng thái Đang gây quỹ và công khai để nhận tài trợ."
                  onConfirm={() => publishMutation.mutate(campaign.id)}
                  okText="Phát hành"
                  cancelText="Hủy"
                >
                  <Button
                    type="primary"
                    icon={<RocketOutlined />}
                    loading={publishMutation.isPending}
                    className="bg-[#0D9488] hover:bg-[#0B746C] rounded-xl font-semibold shadow-xs"
                  >
                    Phát hành chiến dịch
                  </Button>
                </Popconfirm>
                <Popconfirm
                  title="Xóa chiến dịch nháp?"
                  description="Bạn có chắc chắn muốn xóa chiến dịch nháp này không? Hành động này không thể hoàn tác."
                  onConfirm={() => deleteMutation.mutate(campaign.id)}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                >
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    loading={deleteMutation.isPending}
                    className="rounded-xl font-semibold shadow-xs"
                  >
                    Xóa chiến dịch
                  </Button>
                </Popconfirm>
              </>
            )}

            {campaign.status === "DRAFT" && !scheduleComplete && (
              <>
                <Button
                  type="primary"
                  icon={<RocketOutlined />}
                  onClick={() => openScheduleModal(true)}
                  className="bg-[#0D9488] hover:bg-[#0B746C] rounded-xl font-semibold shadow-xs"
                >
                  Cấu hình lịch và phát hành
                </Button>
                <Popconfirm
                  title="Xóa chiến dịch nháp?"
                  description="Bạn có chắc chắn muốn xóa chiến dịch nháp này không? Hành động này không thể hoàn tác."
                  onConfirm={() => deleteMutation.mutate(campaign.id)}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                >
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    loading={deleteMutation.isPending}
                    className="rounded-xl font-semibold shadow-xs"
                  >
                    Xóa chiến dịch
                  </Button>
                </Popconfirm>
              </>
            )}

            {campaign.status === "OPEN_FOR_FUNDING" && (
              <Popconfirm
                title="Đóng chính thức chiến dịch?"
                description="Hành động này sẽ kết thúc hoàn toàn chiến dịch, bao gồm cả đóng cổng gây quỹ và tiếp nhận hồ sơ."
                onConfirm={() => closeMutation.mutate(campaign.id)}
                okText="Đóng chính thức"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
              >
                <Button
                  danger
                  icon={<StopOutlined />}
                  loading={closeMutation.isPending}
                  className="rounded-xl font-semibold shadow-xs"
                >
                  Đóng chiến dịch
                </Button>
              </Popconfirm>
            )}

            {campaign.status === "CLOSED" && (
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                onClick={() => setReopenCampaignOpen(true)}
                className="rounded-xl font-semibold bg-[#0D9488] hover:bg-[#0B746C] shadow-xs"
              >
                Khôi phục chiến dịch
              </Button>
            )}
          </div>
        }
      />

      {/* 4 Unified Admin KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <AdminKpiCard
          title="Mục tiêu ngân sách"
          value={formatVND(campaign.targetBudget)}
          icon={<FundOutlined />}
          detail={`Định mức: ${formatVND(campaign.awardAmountPerStudent)}/học viên`}
          variant="sky"
        />
        <AdminKpiCard
          title="Đã huy động được"
          value={formatVND(campaign.fundedAmount)}
          icon={<DollarCircleOutlined />}
          trend={`Đạt ${campaign.fundingProgress}% mục tiêu`}
          variant="teal"
        />
        <AdminKpiCard
          title="Đã cấp học bổng"
          value={formatVND(campaign.allocatedAmount)}
          icon={<TrophyOutlined />}
          detail={`Đã dùng học phí: ${formatVND(campaign.usedAmount)}`}
          variant="mint"
        />
        <AdminKpiCard
          title="Quỹ còn khả dụng"
          value={formatVND(campaign.availableFund)}
          icon={<WalletOutlined />}
          detail={`Quy mô: ${campaign.expectedSlots} suất học bổng`}
          variant="teal"
        />
      </div>

      {/* Tabbed Campaign Management Center (4 Primary Tabs) */}
      {(() => {
        const eligibleFunding = campaign.officialEligibleFunding ?? campaign.netEligibleFund ?? 0;
        const pendingFund = campaign.pendingFund ?? 0;
        const refundedFund = campaign.refundedFund ?? 0;
        const approvedPendingRefund = campaign.approvedPendingRefund ?? 0;
        const awardPerStudent = campaign.awardAmountPerStudent ?? 0;
        const officialSlots = campaign.officialSlotCount;
        const expectedByEligible = awardPerStudent > 0 ? Math.floor(eligibleFunding / awardPerStudent) : 0;
        const hasReconciliationDiscrepancy = Boolean(
          campaign.fundingReconciledAt &&
            (pendingFund > 0 ||
              approvedPendingRefund > 0 ||
              officialSlots === null ||
              officialSlots === undefined ||
              officialSlots !== expectedByEligible ||
              Math.max(0, (campaign.fundedAmount || 0) - refundedFund) !== eligibleFunding)
        );
        const showReconcileAction = !campaign.fundingReconciledAt || hasReconciliationDiscrepancy;
        const canReconcileNow =
          campaign.status === "CLOSED" ||
          Boolean(campaign.fundingEnd && new Date(campaign.fundingEnd).getTime() <= renderTimeMs);

        return (
          <AdminTableCard>
            <div className="px-4 sm:px-6 pt-3 pb-6">
              <Tabs
                activeKey={activeTab}
                onChange={setActiveTab}
                items={[
                {
                  key: "overview",
                  label: (
                    <span className="font-medium">
                      <DollarCircleOutlined className="mr-1.5" />
                      Tổng quan
                    </span>
                  ),
                  children: (
                    <div className="space-y-6 pt-2">
                      <div className="space-y-2 bg-[#F5FAF9] p-4 rounded-xl border border-[#D6E5E2]">
                        <div className="flex justify-between items-center text-sm font-semibold text-slate-700">
                          <span>Tiến độ huy động quỹ</span>
                          <span className="text-teal-700 font-bold">{campaign.fundingProgress}%</span>
                        </div>
                        <Progress
                          percent={campaign.fundingProgress}
                          showInfo={false}
                          strokeColor={{ "0%": "#0d9488", "100%": "#0f766e" }}
                          size={["100%", 10]}
                        />
                      </div>

                      {campaign.status !== "DRAFT" && (
                        <Card
                          size="small"
                          className="rounded-2xl border-[#D6E5E2] shadow-xs bg-[#F5FAF9]/50"
                          title={
                            <div className="flex flex-wrap items-center justify-between gap-2 py-0.5">
                              <span className="font-bold text-slate-800">
                                Xác nhận nguồn quỹ và số suất học bổng
                              </span>
                              <Tag
                                color={campaign.fundingReconciledAt ? "success" : "warning"}
                                icon={campaign.fundingReconciledAt ? <CheckCircleOutlined /> : undefined}
                                className="font-semibold !mr-0 rounded-full px-3"
                              >
                                {campaign.fundingReconciledAt ? "Đã xác nhận nguồn quỹ" : "Chờ xác nhận nguồn quỹ"}
                              </Tag>
                            </div>
                          }
                          extra={
                            <Space wrap size="small">
                              <Button
                                size="small"
                                icon={<EyeOutlined />}
                                onClick={() => setReconcileDetailOpen(true)}
                                className="rounded-lg"
                              >
                                Xem chi tiết
                              </Button>
                              {showReconcileAction && (
                                <Button
                                  size="small"
                                  type="primary"
                                  className="bg-teal-600 hover:bg-teal-700 rounded-lg"
                                  disabled={!canReconcileNow}
                                  loading={reconcileMutation.isPending}
                                  onClick={() => setReconcileOpen(true)}
                                >
                                  {campaign.fundingReconciledAt ? "Đối soát bổ sung" : "Xác nhận nguồn quỹ"}
                                </Button>
                              )}
                            </Space>
                          }
                        >
                          <Row gutter={[16, 12]}>
                            <Col xs={12} sm={8} lg={pendingFund > 0 ? 4 : 5}>
                              <div className="text-xs text-slate-500">Tổng tiền huy động</div>
                              <div className="text-sm font-bold text-slate-900 mt-0.5">
                                {formatVND(campaign.fundedAmount)}
                              </div>
                            </Col>
                            <Col xs={12} sm={8} lg={pendingFund > 0 ? 4 : 5}>
                              <div className="text-xs text-slate-500">Quỹ đủ điều kiện sử dụng</div>
                              <div className="text-sm font-bold text-teal-700 mt-0.5">
                                {formatVND(eligibleFunding)}
                              </div>
                            </Col>
                            {pendingFund > 0 && (
                              <Col xs={12} sm={8} lg={4}>
                                <div className="text-xs text-slate-500">Chờ đối soát</div>
                                <div className="text-sm font-bold text-amber-600 mt-0.5">
                                  {formatVND(pendingFund)}
                                </div>
                              </Col>
                            )}
                            <Col xs={12} sm={8} lg={4}>
                              <div className="text-xs text-slate-500">Mức học bổng / suất</div>
                              <div className="text-sm font-bold text-slate-800 mt-0.5">
                                {formatVND(awardPerStudent)}
                              </div>
                            </Col>
                            <Col xs={12} sm={8} lg={5}>
                              <div className="text-xs text-slate-500">Số suất chính thức</div>
                              <div className="text-sm font-bold text-emerald-700 mt-0.5">
                                {officialSlots !== null && officialSlots !== undefined
                                  ? `${officialSlots} suất`
                                  : `Dự kiến ${campaign.projectedSlots ?? 0} suất`}
                              </div>
                            </Col>
                            <Col xs={12} sm={8} lg={5}>
                              <div className="text-xs text-slate-500">Trạng thái xác nhận</div>
                              <div className="text-sm font-semibold text-slate-700 mt-0.5">
                                {campaign.fundingReconciledAt
                                  ? `Đã chốt (${new Date(campaign.fundingReconciledAt).toLocaleDateString("vi-VN")})`
                                  : "Chưa xác nhận"}
                              </div>
                            </Col>
                          </Row>
                        </Card>
                      )}

                      {campaign.status !== "DRAFT" && (
                        <Card
                          size="small"
                          className="rounded-2xl border-[#D6E5E2] shadow-xs"
                          title={
                            <div className="flex items-center gap-2 text-slate-900 font-bold">
                              <ClockCircleOutlined className="text-teal-700" />
                              <span>Quản lý Vòng đời Gây quỹ & Tiếp nhận hồ sơ</span>
                            </div>
                          }
                        >
                          <Row gutter={[16, 16]}>
                            <Col xs={24} md={12}>
                              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3 h-full">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-800 text-sm">Cổng Gây quỹ (Nhà tài trợ)</span>
                                  <Tag color={FUNDING_STATUS_COLORS[campaign.fundingStatus || "NOT_STARTED"]} className="font-semibold">
                                    {FUNDING_STATUS_LABELS[campaign.fundingStatus || "NOT_STARTED"]}
                                  </Tag>
                                </div>
                                <div className="text-xs text-slate-500">
                                  Thời hạn: {campaign.fundingStart ? new Date(campaign.fundingStart).toLocaleDateString("vi-VN") : "Chưa đặt"} - {campaign.fundingEnd ? new Date(campaign.fundingEnd).toLocaleDateString("vi-VN") : "Chưa đặt"}
                                </div>
                                {campaign.fundingPauseReason && (
                                  <div className="text-xs text-amber-700 bg-amber-50 p-2 rounded border border-amber-200">
                                    Lý do tạm dừng: {campaign.fundingPauseReason}
                                  </div>
                                )}
                                {campaign.status === "OPEN_FOR_FUNDING" && (
                                  <Space wrap size="small" className="pt-1">
                                    {campaign.fundingStatus === "OPEN" && (
                                      <>
                                        <Button
                                          size="small"
                                          icon={<PauseCircleOutlined />}
                                          onClick={() => pauseFundingMutation.mutate()}
                                          loading={pauseFundingMutation.isPending}
                                          className="text-amber-600 border-amber-300 hover:text-amber-500 hover:border-amber-400"
                                        >
                                          Tạm dừng gây quỹ
                                        </Button>
                                        <Popconfirm
                                          title="Đóng cổng gây quỹ?"
                                          description="Nhà tài trợ sẽ không thể quyên góp thêm cho chiến dịch này."
                                          onConfirm={() => closeFundingMutation.mutate()}
                                          okText="Đóng gây quỹ"
                                          cancelText="Hủy"
                                          okButtonProps={{ danger: true }}
                                        >
                                          <Button
                                            size="small"
                                            danger
                                            icon={<StopOutlined />}
                                            loading={closeFundingMutation.isPending}
                                          >
                                            Đóng gây quỹ
                                          </Button>
                                        </Popconfirm>
                                      </>
                                    )}

                                    {campaign.fundingStatus === "PAUSED" && (
                                      <>
                                        <Button
                                          size="small"
                                          type="primary"
                                          icon={<PlayCircleOutlined />}
                                          onClick={() => {
                                            const now = new Date();
                                            if (campaign.fundingEnd && new Date(campaign.fundingEnd) <= now) {
                                              setReopenFundingOpen(true);
                                            } else {
                                              resumeFundingMutation.mutate();
                                            }
                                          }}
                                          loading={resumeFundingMutation.isPending}
                                          className="bg-teal-600 hover:bg-teal-500"
                                        >
                                          Tiếp tục gây quỹ
                                        </Button>
                                        <Popconfirm
                                          title="Đóng cổng gây quỹ?"
                                          description="Nhà tài trợ sẽ không thể quyên góp thêm cho chiến dịch này."
                                          onConfirm={() => closeFundingMutation.mutate()}
                                          okText="Đóng gây quỹ"
                                          cancelText="Hủy"
                                          okButtonProps={{ danger: true }}
                                        >
                                          <Button
                                            size="small"
                                            danger
                                            icon={<StopOutlined />}
                                            loading={closeFundingMutation.isPending}
                                          >
                                            Đóng gây quỹ
                                          </Button>
                                        </Popconfirm>
                                      </>
                                    )}

                                    {campaign.fundingStatus === "CLOSED" && (
                                      <Button
                                        size="small"
                                        type="primary"
                                        icon={<RedoOutlined />}
                                        onClick={() => setReopenFundingOpen(true)}
                                        loading={resumeFundingMutation.isPending}
                                        className="bg-teal-600 hover:bg-teal-500"
                                      >
                                        Mở lại gây quỹ
                                      </Button>
                                    )}
                                  </Space>
                                )}
                                {campaign.status === "CLOSED" && (
                                  <div className="text-xs text-slate-400 italic">Chiến dịch đã đóng chính thức toàn bộ.</div>
                                )}
                              </div>
                            </Col>

                            <Col xs={24} md={12}>
                              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3 h-full">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-800 text-sm">Cổng Tiếp nhận Hồ sơ (Học sinh)</span>
                                  <Tag color={APPLICATION_STATUS_COLORS[campaign.applicationStatus || "NOT_STARTED"]} className="font-semibold">
                                    {APPLICATION_STATUS_LABELS[campaign.applicationStatus || "NOT_STARTED"]}
                                  </Tag>
                                </div>
                                <div className="text-xs text-slate-500">
                                  Thời hạn: {campaign.applicationStart ? new Date(campaign.applicationStart).toLocaleDateString("vi-VN") : "Chưa đặt"} - {campaign.applicationEnd ? new Date(campaign.applicationEnd).toLocaleDateString("vi-VN") : "Chưa đặt"}
                                </div>
                                {campaign.applicationPauseReason && (
                                  <div className="text-xs text-amber-700 bg-amber-50 p-2 rounded border border-amber-200">
                                    Lý do tạm dừng: {campaign.applicationPauseReason}
                                  </div>
                                )}
                                {campaign.status === "OPEN_FOR_FUNDING" && (
                                  <Space wrap size="small" className="pt-1">
                                    {campaign.applicationStatus === "OPEN" && (
                                      <>
                                        <Button
                                          size="small"
                                          icon={<PauseCircleOutlined />}
                                          onClick={() => pauseApplicationsMutation.mutate()}
                                          loading={pauseApplicationsMutation.isPending}
                                          className="text-amber-600 border-amber-300 hover:text-amber-500 hover:border-amber-400"
                                        >
                                          Tạm dừng nhận hồ sơ
                                        </Button>
                                        <Popconfirm
                                          title="Đóng cổng tiếp nhận hồ sơ?"
                                          description="Học sinh mới sẽ không thể nộp hồ sơ. Các hồ sơ đã nộp vẫn được xét duyệt bình thường."
                                          onConfirm={() => closeApplicationsMutation.mutate()}
                                          okText="Đóng nhận hồ sơ"
                                          cancelText="Hủy"
                                          okButtonProps={{ danger: true }}
                                        >
                                          <Button
                                            size="small"
                                            danger
                                            icon={<StopOutlined />}
                                            loading={closeApplicationsMutation.isPending}
                                          >
                                            Đóng nhận hồ sơ
                                          </Button>
                                        </Popconfirm>
                                      </>
                                    )}

                                    {campaign.applicationStatus === "PAUSED" && (
                                      <>
                                        <Button
                                          size="small"
                                          type="primary"
                                          icon={<PlayCircleOutlined />}
                                          onClick={() => {
                                            const now = new Date();
                                            if (campaign.applicationEnd && new Date(campaign.applicationEnd) <= now) {
                                              setReopenApplicationOpen(true);
                                            } else {
                                              resumeApplicationsMutation.mutate();
                                            }
                                          }}
                                          loading={resumeApplicationsMutation.isPending}
                                          className="bg-teal-600 hover:bg-teal-500"
                                        >
                                          Tiếp tục nhận hồ sơ
                                        </Button>
                                        <Popconfirm
                                          title="Đóng cổng tiếp nhận hồ sơ?"
                                          description="Học sinh mới sẽ không thể nộp hồ sơ. Các hồ sơ đã nộp vẫn được xét duyệt bình thường."
                                          onConfirm={() => closeApplicationsMutation.mutate()}
                                          okText="Đóng nhận hồ sơ"
                                          cancelText="Hủy"
                                          okButtonProps={{ danger: true }}
                                        >
                                          <Button
                                            size="small"
                                            danger
                                            icon={<StopOutlined />}
                                            loading={closeApplicationsMutation.isPending}
                                          >
                                            Đóng nhận hồ sơ
                                          </Button>
                                        </Popconfirm>
                                      </>
                                    )}

                                    {campaign.applicationStatus === "CLOSED" && (
                                      <Button
                                        size="small"
                                        type="primary"
                                        icon={<RedoOutlined />}
                                        onClick={() => setReopenApplicationOpen(true)}
                                        loading={resumeApplicationsMutation.isPending}
                                        className="bg-teal-600 hover:bg-teal-500"
                                      >
                                        Mở lại nhận hồ sơ
                                      </Button>
                                    )}
                                  </Space>
                                )}
                                {campaign.status === "CLOSED" && (
                                  <div className="text-xs text-slate-400 italic">Chiến dịch đã đóng chính thức toàn bộ.</div>
                                )}
                              </div>
                            </Col>
                          </Row>
                        </Card>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-4">
                          <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                              Mô tả chiến dịch
                            </div>
                            <Paragraph className="text-slate-700 text-sm whitespace-pre-line leading-relaxed">
                              {campaign.description || "Chưa có mô tả chi tiết."}
                            </Paragraph>
                          </div>

                          <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                              Tiêu chí xét duyệt (Điều kiện cần)
                            </div>
                            <Paragraph className="text-slate-700 text-sm whitespace-pre-line leading-relaxed">
                              {campaign.eligibilityCriteria || "Không có tiêu chí đặc biệt."}
                            </Paragraph>
                          </div>
                        </div>

                        <div className="space-y-4">
                          <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-3 text-xs">
                            <div className="font-bold text-slate-700 uppercase">Khung thời gian hoạt động</div>
                            <div>
                              <span className="text-slate-500">Thời gian nhận tài trợ (Nhà tài trợ):</span>
                              <div className="font-semibold text-slate-800 mt-0.5">
                                {campaign.fundingStart ? new Date(campaign.fundingStart).toLocaleDateString("vi-VN") : "Chưa đặt"} - {campaign.fundingEnd ? new Date(campaign.fundingEnd).toLocaleDateString("vi-VN") : "Chưa đặt"}
                              </div>
                            </div>
                            <div>
                              <span className="text-slate-500">Thời gian nhận hồ sơ (Học sinh):</span>
                              <div className="font-semibold text-slate-800 mt-0.5">
                                {campaign.applicationStart ? new Date(campaign.applicationStart).toLocaleDateString("vi-VN") : "Chưa đặt"} - {campaign.applicationEnd ? new Date(campaign.applicationEnd).toLocaleDateString("vi-VN") : "Chưa đặt"}
                              </div>
                            </div>
                          </div>

                          {(campaign.priorityCriteria || []).length > 0 && (
                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-2">
                              <div className="font-bold text-slate-700 uppercase text-xs">
                                Chính sách điểm ưu tiên
                              </div>
                              <div className="grid grid-cols-1 gap-1.5">
                                {(campaign.priorityCriteria || []).map((criterion) => (
                                  <div
                                    key={criterion.code}
                                    className="rounded-lg bg-white border border-slate-200/70 px-3 py-2 flex justify-between gap-3 text-xs"
                                  >
                                    <span className="text-slate-700">
                                      {humanizePriorityText(criterion.label)}
                                      {criterion.enabled === false ? " · Tắt" : ""}
                                    </span>
                                    <strong className="text-teal-700 whitespace-nowrap">{criterion.points} điểm</strong>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between">
                          <h3 className="text-base font-bold text-slate-800 m-0">
                            Danh sách đóng góp tài trợ ({campaign.contributionCount || totalContributions})
                          </h3>
                        </div>
                        <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                          <Table<SponsorContribution>
                            size="middle"
                            scroll={{ x: "max-content" }}
                            columns={sponsorColumns}
                            dataSource={contributions}
                            rowKey="id"
                            loading={isLoadingContributions}
                            locale={{ emptyText: "Chưa có lượt đóng góp tài trợ nào." }}
                            pagination={{
                              current: contribPage,
                              pageSize: contribPageSize,
                              total: totalContributions,
                              showSizeChanger: true,
                              pageSizeOptions: ["10", "20", "50"],
                              onChange: (p, ps) => {
                                setContribPage(p);
                                setContribPageSize(ps);
                              },
                              showTotal: (t) => `Tổng cộng ${t} giao dịch tài trợ`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  ),
                },
                {
                  key: "dossiers",
                  label: (
                    <span className="font-medium">
                      <TeamOutlined className="mr-1.5" />
                      Hồ sơ học bổng
                    </span>
                  ),
                  children: (
                    <div className="pt-1">
                      <Tabs
                        size="small"
                        type="card"
                        activeKey={dossierSubTab}
                        onChange={setDossierSubTab}
                        items={[
                          {
                            key: "applications",
                            label: `Danh sách ứng tuyển (${applicationsData?.total ?? 0})`,
                            children: (
                              <div className="pt-3 space-y-4">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                  <div className="text-sm text-slate-500">
                                    Danh sách hồ sơ thuộc chiến dịch này. Chọn một hồ sơ để xem chi tiết.
                                  </div>
                                  <Select
                                    value={applicationStatus}
                                    onChange={(value) => {
                                      setApplicationStatus(value);
                                      setApplicationPage(1);
                                    }}
                                    className="w-full sm:w-56"
                                    options={[
                                      { value: "ALL", label: "Tất cả trạng thái" },
                                      { value: "PENDING_ADMIN_REVIEW", label: "Chờ Admin duyệt" },
                                      { value: "DOSSIER_VERIFIED", label: "Đủ điều kiện xét chọn" },
                                      { value: "APPROVED", label: "Đã cấp học bổng" },
                                      ...Object.entries(SCHOLARSHIP_APP_STATUS_LABELS)
                                        .filter(([k]) => !["DOSSIER_VERIFIED", "APPROVED"].includes(k))
                                        .map(([value, label]) => ({ value, label })),
                                    ]}
                                  />
                                </div>
                                <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                                  <Table<ScholarshipApplication>
                                    size="middle"
                                    scroll={{ x: "max-content" }}
                                    columns={[
                                      {
                                        title: "Học sinh",
                                        key: "student",
                                        width: 210,
                                        render: (_, record) => (
                                          <div>
                                            <div className="font-semibold text-slate-800">{record.studentName || "Học viên"}</div>
                                            <div className="text-xs text-slate-500">{record.studentEmail || "—"}</div>
                                          </div>
                                        ),
                                      },
                                      {
                                        title: "Mã hồ sơ",
                                        dataIndex: "applicationCode",
                                        key: "applicationCode",
                                        width: 150,
                                        render: (code: string | null | undefined) => (
                                          <span className="font-mono text-xs font-semibold">{code || "—"}</span>
                                        ),
                                      },
                                      ...(campaign.verificationWorkflow === "LEGACY_DIRECT"
                                        ? [
                                            {
                                              title: "Hình thức",
                                              dataIndex: "submissionMode",
                                              key: "submissionMode",
                                              width: 115,
                                              render: (mode: string | undefined) =>
                                                mode === "PAPER" ? "Bản giấy" : mode === "HYBRID" ? "Kết hợp" : "Trực tuyến",
                                            },
                                          ]
                                        : []),
                                      {
                                        title: "Ngày nộp",
                                        dataIndex: "submittedAt",
                                        key: "submittedAt",
                                        width: 120,
                                        render: (date: string | null) =>
                                          date ? new Date(date).toLocaleDateString("vi-VN") : "—",
                                      },
                                      {
                                        title: "Trạng thái",
                                        key: "status",
                                        width: 190,
                                        render: (_: unknown, record: ScholarshipApplication) => {
                                          const st = resolveAdminApplicationStatusDisplay(record);
                                          return <Tag color={st.color}>{st.label}</Tag>;
                                        },
                                      },
                                      {
                                        title: "Thao tác",
                                        key: "action",
                                        width: 130,
                                        fixed: "right",
                                        render: (_, record) => (
                                          <Link to={ROUTES.ADMIN.SCHOLARSHIP_APPLICATION_REVIEW.replace(":applicationId", record.id)}>
                                            <Button size="small" type="primary" ghost className="border-teal-600 text-teal-700">
                                              Xem hồ sơ
                                            </Button>
                                          </Link>
                                        ),
                                      },
                                    ]}
                                    dataSource={applicationsData?.items || []}
                                    rowKey="id"
                                    loading={isLoadingApplications}
                                    locale={{ emptyText: "Chiến dịch chưa có hồ sơ ứng tuyển." }}
                                    pagination={{
                                      current: applicationPage,
                                      pageSize: applicationPageSize,
                                      total: applicationsData?.total || 0,
                                      onChange: setApplicationPage,
                                      showSizeChanger: false,
                                      showTotal: (total) => `Tổng ${total} hồ sơ`,
                                    }}
                                  />
                                </div>
                              </div>
                            ),
                          },
                          {
                            key: "nominationQuotas",
                            label: "Hạn mức đề cử",
                            children: <NominationQuotaSection campaignId={campaign.id} />,
                          },
                          {
                            key: "assignments",
                            label: "Phân công hồ sơ",
                            children: <CampaignAssignmentsSection campaignId={campaign.id} />,
                          },
                          {
                            key: "verificationResults",
                            label: "Kết quả xác minh",
                            children: (
                              <div className="pt-3">
                                <CampaignVerificationResultsPanel
                                  campaignId={campaign.id}
                                  embedded
                                  onGoToAwards={() => setActiveTab("awards")}
                                />
                              </div>
                            ),
                          },
                        ]}
                      />
                    </div>
                  ),
                },
                {
                  key: "awards",
                  label: (
                    <span className="font-medium">
                      <TrophyOutlined className="mr-1.5" />
                      Xét chọn & Cấp học bổng
                    </span>
                  ),
                  children: (
                    <div className="pt-2">
                      <CampaignAwardPanel
                        campaignId={campaign.id}
                        embedded
                        onGoToOverview={() => setActiveTab("overview")}
                        onGoToVerification={() => {
                          setActiveTab("dossiers");
                          setDossierSubTab("verificationResults");
                        }}
                        onGoToTransparency={() => setActiveTab("transparency")}
                      />
                    </div>
                  ),
                },
                {
                  key: "transparency",
                  label: (
                    <span className="font-medium">
                      <FileDoneOutlined className="mr-1.5" />
                      Công bố kết quả
                    </span>
                  ),
                  children: (
                    <div className="pt-2">
                      <AdminCampaignTransparencyTab
                        campaignId={campaign.id}
                        onGoToAwards={() => setActiveTab("awards")}
                      />
                    </div>
                  ),
                },
              ]}
            />
            </div>
          </AdminTableCard>
        );
      })()}

      {/* Modal: Chi tiết tài chính & nguồn quỹ */}
      <Modal
        title="Chi tiết nguồn quỹ và phân bổ học bổng"
        open={reconcileDetailOpen}
        onCancel={() => setReconcileDetailOpen(false)}
        footer={[
          <Button key="close" type="primary" className="bg-teal-600 hover:bg-teal-700" onClick={() => setReconcileDetailOpen(false)}>
            Đóng
          </Button>,
        ]}
        width={680}
      >
        <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
          <Descriptions.Item label="Tổng tiền huy động">
            <span className="font-bold text-slate-900">{formatVND(campaign.fundedAmount)}</span>
          </Descriptions.Item>
          <Descriptions.Item label="Quỹ đủ điều kiện sử dụng">
            <span className="font-bold text-teal-700">
              {formatVND(campaign.officialEligibleFunding ?? campaign.netEligibleFund ?? 0)}
            </span>
          </Descriptions.Item>
          <Descriptions.Item label="Số tiền chờ đối soát">
            {formatVND(campaign.pendingFund ?? 0)}
          </Descriptions.Item>
          <Descriptions.Item label="Đã hoàn trả nhà tài trợ">
            {formatVND(campaign.refundedFund ?? 0)}
          </Descriptions.Item>
          <Descriptions.Item label="Chờ chuyển hoàn">
            {formatVND(campaign.approvedPendingRefund ?? 0)}
          </Descriptions.Item>
          <Descriptions.Item label="Mức học bổng mỗi suất">
            {formatVND(campaign.awardAmountPerStudent)}
          </Descriptions.Item>
          <Descriptions.Item label="Chỉ tiêu dự kiến">
            {campaign.projectedSlots ?? campaign.expectedSlots ?? 0} suất
          </Descriptions.Item>
          <Descriptions.Item label="Số suất chính thức">
            {campaign.officialSlotCount !== null && campaign.officialSlotCount !== undefined
              ? `${campaign.officialSlotCount} suất`
              : "Chưa chốt"}
          </Descriptions.Item>
          <Descriptions.Item label="Học bổng đã cấp">
            {campaign.awardedScholarshipCount ?? 0} suất
          </Descriptions.Item>
          <Descriptions.Item label="Còn có thể cấp">
            {campaign.officialSlotCount !== null && campaign.officialSlotCount !== undefined
              ? `${Math.max(0, campaign.officialSlotCount - (campaign.awardedScholarshipCount ?? 0))} suất`
              : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="Số dư chưa phân bổ">
            {formatVND(
              Math.max(
                0,
                (campaign.officialEligibleFunding ?? campaign.netEligibleFund ?? campaign.availableFund ?? 0) -
                  campaign.allocatedAmount
              )
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Thời điểm xác nhận nguồn quỹ">
            {campaign.fundingReconciledAt
              ? new Date(campaign.fundingReconciledAt).toLocaleString("vi-VN")
              : "Chưa xác nhận"}
          </Descriptions.Item>
        </Descriptions>
      </Modal>
      <Modal
        title={campaign?.fundingReconciledAt ? "Đối soát & chốt bổ sung nguồn tài trợ" : "Đối soát & chốt số suất học bổng"}
        open={reconcileOpen}
        okText={campaign?.fundingReconciledAt ? "Chốt bổ sung" : "Chốt số suất"}
        cancelText="Hủy"
        confirmLoading={reconcileMutation.isPending}
        okButtonProps={{ disabled: reconcileReason.trim().length < 8 }}
        onCancel={() => setReconcileOpen(false)}
        onOk={() => reconcileMutation.mutate()}
      >
        <p className="text-sm text-slate-600">Hệ thống tính theo tài trợ đã xác nhận, trừ khoản hoàn trả. Lần chốt mới sẽ lưu lịch sử và không xóa bản đối soát trước.</p>
        <Input.TextArea
          rows={3}
          maxLength={1000}
          value={reconcileReason}
          onChange={(event) => setReconcileReason(event.target.value)}
          placeholder="Ghi căn cứ đối soát và lý do chốt số suất (ít nhất 8 ký tự)"
        />
      </Modal>
      <Modal
        title="Lịch vận hành chiến dịch (Tuần tự: Gây quỹ → Nhận hồ sơ)"
        open={scheduleOpen}
        okText={scheduleAndPublish ? "Lưu lịch và phát hành" : "Lưu cấu hình & lịch"}
        cancelText="Hủy"
        confirmLoading={scheduleMutation.isPending || publishMutation.isPending}
        onCancel={() => setScheduleOpen(false)}
        onOk={() => void saveSchedule()}
        afterOpenChange={(open) => {
          if (open && campaign) {
            scheduleForm.setFieldsValue({
              eligibilityCriteria: campaign.eligibilityCriteria || undefined,
              fundingStart: campaign.fundingStart ? dayjs(campaign.fundingStart) : undefined,
              fundingEnd: campaign.fundingEnd ? dayjs(campaign.fundingEnd) : undefined,
              applicationStart: campaign.applicationStart ? dayjs(campaign.applicationStart) : undefined,
              applicationEnd: campaign.applicationEnd ? dayjs(campaign.applicationEnd) : undefined,
            });
          }
        }}
        width={640}
      >
        <p className="text-xs text-slate-500 mb-3 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
          <strong>Quy tắc tuần tự:</strong> Gây quỹ kết thúc trước khi mở nhận hồ sơ. Thời gian hiển thị theo giờ Việt Nam (dd/MM/yyyy HH:mm).
        </p>
        <Form form={scheduleForm} layout="vertical">
          <Form.Item
            name="eligibilityCriteria"
            label="Tiêu chí xét duyệt học bổng (Điều kiện cần để phát hành)"
            rules={[{ required: true, message: "Vui lòng nhập tiêu chí xét duyệt học bổng" }]}
          >
            <Input.TextArea
              rows={2}
              placeholder="VD: Học sinh có hoàn cảnh khó khăn đạt học lực Khá/Giỏi, tinh thần vượt khó..."
            />
          </Form.Item>
          <div className="font-semibold text-slate-700 text-xs uppercase mb-2 text-teal-700">1. Giai đoạn Gây quỹ</div>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="fundingStart"
                label="Bắt đầu gây quỹ"
                rules={[{ required: true, message: "Chọn ngày giờ bắt đầu gây quỹ" }]}
              >
                <DatePicker
                  showTime={{ format: "HH:mm" }}
                  format="DD/MM/YYYY HH:mm"
                  className="w-full"
                  placeholder="dd/MM/yyyy HH:mm"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="fundingEnd"
                label="Kết thúc gây quỹ"
                dependencies={["fundingStart"]}
                rules={[
                  { required: true, message: "Chọn ngày giờ kết thúc gây quỹ" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const start = getFieldValue("fundingStart");
                      if (!value || !start) {
                        return Promise.resolve();
                      }
                      if (!value.isAfter(start)) {
                        return Promise.reject(new Error("Thời gian kết thúc gây quỹ phải sau thời gian bắt đầu"));
                      }
                      return Promise.resolve();
                    },
                  }),
                ]}
              >
                <DatePicker
                  showTime={{ format: "HH:mm" }}
                  format="DD/MM/YYYY HH:mm"
                  className="w-full"
                  placeholder="dd/MM/yyyy HH:mm"
                />
              </Form.Item>
            </Col>
          </Row>

          <div className="font-semibold text-xs uppercase mb-2 text-[#0F766E]">2. Giai đoạn Nhận hồ sơ</div>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="applicationStart"
                label="Mở nhận hồ sơ"
                dependencies={["fundingEnd"]}
                rules={[
                  { required: true, message: "Chọn ngày giờ mở nhận hồ sơ" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const fEnd = getFieldValue("fundingEnd");
                      if (!value || !fEnd) {
                        return Promise.resolve();
                      }
                      if (!value.isAfter(fEnd)) {
                        return Promise.reject(new Error("Thời gian mở nhận hồ sơ phải sau thời gian kết thúc gây quỹ"));
                      }
                      const vnFEnd = getVietnamDateKey(fEnd);
                      const vnAStart = getVietnamDateKey(value);
                      if (vnFEnd && vnAStart && vnAStart <= vnFEnd) {
                        return Promise.reject(
                          new Error("Ngày mở nhận hồ sơ phải sau ngày kết thúc gây quỹ theo múi giờ Việt Nam (phải từ ngày hôm sau trở đi, không được mở cùng ngày kể cả khác giờ)")
                        );
                      }
                      return Promise.resolve();
                    },
                  }),
                ]}
              >
                <DatePicker
                  showTime={{ format: "HH:mm" }}
                  format="DD/MM/YYYY HH:mm"
                  className="w-full"
                  placeholder="dd/MM/yyyy HH:mm"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="applicationEnd"
                label="Đóng nhận hồ sơ"
                dependencies={["applicationStart"]}
                rules={[
                  { required: true, message: "Chọn ngày giờ đóng nhận hồ sơ" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const aStart = getFieldValue("applicationStart");
                      if (!value || !aStart) {
                        return Promise.resolve();
                      }
                      if (!value.isAfter(aStart)) {
                        return Promise.reject(new Error("Thời gian đóng nhận hồ sơ phải sau thời gian mở nhận hồ sơ"));
                      }
                      return Promise.resolve();
                    },
                  }),
                ]}
              >
                <DatePicker
                  showTime={{ format: "HH:mm" }}
                  format="DD/MM/YYYY HH:mm"
                  className="w-full"
                  placeholder="dd/MM/yyyy HH:mm"
                />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>

      <Modal
        title="Mở lại / Tiếp tục nhận tài trợ gây quỹ"
        open={reopenFundingOpen}
        okText="Xác nhận mở lại gây quỹ"
        cancelText="Hủy"
        confirmLoading={resumeFundingMutation.isPending}
        onCancel={() => {
          setReopenFundingOpen(false);
          setReopenFundingDate(null);
        }}
        onOk={() => {
          if (reopenFundingDate && campaign?.applicationStart && campaign?.timelineMode === "SEQUENTIAL") {
            const vnNewEndDate = getVietnamDateKey(reopenFundingDate);
            const vnAppStartDate = getVietnamDateKey(campaign.applicationStart);
            if (vnNewEndDate && vnAppStartDate && vnNewEndDate >= vnAppStartDate) {
              message.error("Thời hạn gây quỹ mới phải kết thúc trước ngày mở nhận hồ sơ theo múi giờ Việt Nam (ngày mở nhận hồ sơ phải từ ngày hôm sau trở đi)");
              return;
            }
          }
          const payload = reopenFundingDate
            ? { newFundingEnd: toVietnamCampaignBoundary(reopenFundingDate, true) || "" }
            : {};
          resumeFundingMutation.mutate(payload);
        }}
      >
        <p className="text-sm text-slate-600 mb-3">
          Nếu thời hạn gây quỹ cũ đã kết thúc, bạn cần chọn thời hạn kết thúc gây quỹ mới (sau thời điểm hiện tại).
        </p>
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-700">Thời hạn kết thúc gây quỹ mới (tùy chọn hoặc bắt buộc nếu đã hết hạn):</label>
          <DatePicker
            className="w-full"
            format="DD/MM/YYYY"
            value={reopenFundingDate}
            onChange={(date) => setReopenFundingDate(date)}
            placeholder="Chọn ngày kết thúc gây quỹ mới"
          />
        </div>
      </Modal>

      <Modal
        title="Mở lại / Tiếp tục tiếp nhận hồ sơ"
        open={reopenApplicationOpen}
        okText="Xác nhận mở lại nhận hồ sơ"
        cancelText="Hủy"
        confirmLoading={resumeApplicationsMutation.isPending}
        onCancel={() => {
          setReopenApplicationOpen(false);
          setReopenApplicationDate(null);
        }}
        onOk={() => {
          const payload = reopenApplicationDate
            ? { newApplicationEnd: toVietnamCampaignBoundary(reopenApplicationDate, true) || "" }
            : {};
          resumeApplicationsMutation.mutate(payload);
        }}
      >
        <p className="text-sm text-slate-600 mb-3">
          Nếu thời hạn nhận hồ sơ cũ đã kết thúc, bạn cần chọn thời hạn kết thúc mới (sau thời điểm hiện tại).
        </p>
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-700">Thời hạn kết thúc nhận hồ sơ mới (tùy chọn hoặc bắt buộc nếu đã hết hạn):</label>
          <DatePicker
            className="w-full"
            format="DD/MM/YYYY"
            value={reopenApplicationDate}
            onChange={(date) => setReopenApplicationDate(date)}
            placeholder="Chọn ngày kết thúc nhận hồ sơ mới"
          />
        </div>
      </Modal>

      {/* Modal Khôi phục Chiến dịch đã kết thúc */}
      <Modal
        title={
          <span className="flex items-center gap-2 text-teal-800">
            <ReloadOutlined className="text-teal-600" /> Khôi phục chiến dịch đã kết thúc
          </span>
        }
        open={reopenCampaignOpen}
        afterClose={() => {
          reopenCampaignForm.resetFields();
        }}
        onCancel={() => {
          setReopenCampaignOpen(false);
        }}
        onOk={() => reopenCampaignForm.submit()}
        confirmLoading={reopenCampaignMutation.isPending}
        okText="Khôi phục chiến dịch"
        cancelText="Hủy"
        okButtonProps={{ className: "bg-teal-600 hover:bg-teal-500" }}
      >
        <Alert
          type="info"
          showIcon
          className="mb-4 text-xs"
          message="Cơ chế khôi phục có kiểm soát"
          description="Chiến dịch sẽ được khôi phục về trạng thái Đang hoạt động. Bạn có thể chọn mở lại gây quỹ hoặc mở lại nhận hồ sơ kèm thời hạn kết thúc mới."
        />
        {campaign?.fundingReconciledAt && (
          <Alert
            type="warning"
            showIcon
            className="mb-4 text-xs"
            message="Chiến dịch đã hoàn tất đối soát tài chính"
            description="Chiến dịch này đã có biên bản đối soát tài chính. Khôi phục lại chiến dịch có thể ảnh hưởng đến số liệu kế toán đã chốt."
          />
        )}
        <Form
          form={reopenCampaignForm}
          layout="vertical"
          onFinish={(values) => {
            if (values.reopenFunding && values.newFundingEnd) {
              const targetAppStart = campaign?.applicationStart;
              if (campaign?.timelineMode === "SEQUENTIAL" && targetAppStart) {
                const vnNewFundingEnd = getVietnamDateKey(values.newFundingEnd);
                const vnAppStart = getVietnamDateKey(targetAppStart);
                if (vnNewFundingEnd && vnAppStart && vnNewFundingEnd >= vnAppStart) {
                  message.error("Thời hạn gây quỹ mới phải trước ngày mở nhận hồ sơ theo múi giờ Việt Nam (phải từ ngày hôm sau trở đi).");
                  return;
                }
              }
            }
            const payload: any = {
              reason: values.reason,
              reopenFunding: values.reopenFunding,
              reopenApplications: values.reopenApplications,
              confirmReopenReconciled: values.confirmReopenReconciled,
            };
            if (values.newFundingEnd) {
              payload.newFundingEnd = toVietnamCampaignBoundary(values.newFundingEnd, true);
            }
            if (values.newApplicationEnd) {
              payload.newApplicationEnd = toVietnamCampaignBoundary(values.newApplicationEnd, true);
            }
            reopenCampaignMutation.mutate(payload);
          }}
          initialValues={{
            reopenFunding: true,
            reopenApplications: true,
          }}
        >
          <Form.Item
            name="reason"
            label="Lý do khôi phục chiến dịch"
            rules={[
              { required: true, message: "Vui lòng nhập lý do" },
              { min: 8, message: "Lý do phải có ít nhất 8 ký tự" },
            ]}
          >
            <Input.TextArea rows={3} placeholder="Ví dụ: Mở lại tiếp nhận tài trợ bổ sung từ Mạnh Thường Quân..." />
          </Form.Item>
          <Form.Item name="reopenFunding" valuePropName="checked" className="!mb-2">
            <Checkbox>Mở lại cổng gây quỹ</Checkbox>
          </Form.Item>
          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.reopenFunding !== cur.reopenFunding}
          >
            {({ getFieldValue }) =>
              getFieldValue("reopenFunding") ? (
                <Form.Item
                  name="newFundingEnd"
                  label="Thời hạn gây quỹ mới (tùy chọn hoặc nếu đã hết hạn)"
                  className="pl-6"
                >
                  <DatePicker format="DD/MM/YYYY" className="w-full" placeholder="Chọn ngày kết thúc gây quỹ mới" />
                </Form.Item>
              ) : null
            }
          </Form.Item>
          <Form.Item name="reopenApplications" valuePropName="checked" className="!mb-2">
            <Checkbox>Mở lại cổng nhận hồ sơ học sinh</Checkbox>
          </Form.Item>
          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) => prev.reopenApplications !== cur.reopenApplications}
          >
            {({ getFieldValue }) =>
              getFieldValue("reopenApplications") ? (
                <Form.Item
                  name="newApplicationEnd"
                  label="Thời hạn nhận hồ sơ mới (tùy chọn hoặc nếu đã hết hạn)"
                  className="pl-6"
                >
                  <DatePicker format="DD/MM/YYYY" className="w-full" placeholder="Chọn ngày kết thúc nhận hồ sơ mới" />
                </Form.Item>
              ) : null
            }
          </Form.Item>
          {campaign?.fundingReconciledAt && (
            <Form.Item
              name="confirmReopenReconciled"
              valuePropName="checked"
              rules={[
                {
                  validator: (_, value) =>
                    value ? Promise.resolve() : Promise.reject(new Error("Cần xác nhận rủi ro đối soát")),
                },
              ]}
            >
              <Checkbox className="text-amber-700 font-medium">
                Tôi hiểu và đồng ý khôi phục chiến dịch dù đã hoàn tất đối soát tài chính
              </Checkbox>
            </Form.Item>
          )}
        </Form>
      </Modal>
    </div>
  );
}
