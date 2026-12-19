import { formatSubjectLabel } from "../../utils/subjectLabel";
import { useEffect, useMemo, useState, useRef } from "react";
import dayjs from "dayjs";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Typography,
  Card,
  Row,
  Col,
  Tag,
  Progress,
  Button,
  Input,
  InputNumber,
  Breadcrumb,
  Alert,
  Skeleton,
  Modal,
  Checkbox,
  message,
  Divider,
  Space,
  Tabs,
} from "antd";
import {
  CalendarOutlined,
  CheckCircleOutlined,
  CheckCircleFilled,
  HeartOutlined,
  ArrowLeftOutlined,
  WalletOutlined,
  CloseCircleOutlined,
  ExperimentOutlined,
  ShareAltOutlined,
  CopyOutlined,
  FacebookOutlined,
  SmileOutlined,
} from "@ant-design/icons";
import { campaignService, campaignKeys } from "../../services/campaign.service";
import {
  sponsorContributionService,
  contributionKeys,
} from "../../services/sponsorContribution.service";
import { paymentKeys } from "../../services/gatewayPayment.service";
import {
  campaignTransparencyService,
  campaignTransparencyKeys,
} from "../../services/campaignTransparency.service";
import { CampaignProgressTimeline } from "./components/CampaignProgressTimeline";
import { FinancialTransparencyCard } from "./components/FinancialTransparencyCard";
import { PublicScholarshipResultsTable } from "./components/PublicScholarshipResultsTable";
import { ImpactReportView } from "./components/ImpactReportView";
import { financeKeys } from "../../services/finance.service";
import { useAuthStore } from "../../stores/auth.store";
import { derivePaymentUiState } from "../../hooks/usePaymentPolling";
import {
  PaymentQrPanel,
  PaymentInstructions,
  PaymentResult,
} from "../../components/payment";
import type { CreateContributionResponse } from "../../types/campaign";
import { MIN_DONATION_AMOUNT } from "../../types/campaign";
import { getCampaignDisplayStatus } from "../../utils/campaign";
import PublicDonationFeed from "./components/PublicDonationFeed";
import ThankYouModal from "./components/ThankYouModal";
import PublicReceiptModal from "./components/PublicReceiptModal";
import { formatVND } from "../../types/payment";
import { ROUTES } from "../../routes/routePaths";

const { Title, Text, Paragraph } = Typography;

const PRESET_AMOUNTS = [
  10_000,
  20_000,
  50_000,
  100_000,
  200_000,
  500_000,
  1_000_000,
];

const IS_DEV_OR_TEST =
  typeof import.meta !== "undefined" &&
  Boolean(import.meta.env?.DEV || import.meta.env?.MODE === "test");

export default function PublicCampaignDetailPage() {
  const { campaignId } = useParams<{ campaignId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();

  const [contributionAmount, setContributionAmount] = useState<number>(100_000);
  const [isAnonymous, setIsAnonymous] = useState<boolean>(false);
  const [donorDisplayName, setDonorDisplayName] = useState<string>("");
  const [donorMessage, setDonorMessage] = useState<string>("");
  const [allowBankNameDisplay, setAllowBankNameDisplay] = useState<boolean>(false);
  const [pendingContribution, setPendingContribution] =
    useState<CreateContributionResponse | null>(null);
  const [completedDonation, setCompletedDonation] =
    useState<CreateContributionResponse | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isThankYouModalOpen, setIsThankYouModalOpen] = useState<boolean>(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState<boolean>(false);
  const [isClientTimerZero, setIsClientTimerZero] = useState<boolean>(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isCopyingShareLink, setIsCopyingShareLink] = useState(false);

  // Fetch campaign detail
  const {
    data: campaign,
    isLoading,
    isError,
    refetch: refetchCampaign,
  } = useQuery({
    queryKey: campaignKeys.detail(campaignId || ""),
    queryFn: () => (campaignId ? campaignService.getCampaign(campaignId) : null),
    enabled: Boolean(campaignId && campaignId !== "undefined"),
  });

  // Fetch full campaign transparency report (Prompt 06)
  const { data: transparencyData } = useQuery({
    queryKey: campaignTransparencyKeys.publicTransparency(campaignId || ""),
    queryFn: () => (campaignId ? campaignTransparencyService.getPublicTransparency(campaignId) : null),
    enabled: Boolean(campaignId && campaignId !== "undefined"),
  });

  // Poll public donation status every 3s via secure receipt token (works for Guests without login)
  const canPollPublicStatus = Boolean(
    isModalOpen &&
    pendingContribution?.publicReceiptId &&
    pendingContribution?.receiptToken &&
    !isClientTimerZero
  );

  const {
    data: polledStatus,
    isFetching: isPollingFetching,
    refetch: refetchDonationPayment,
  } = useQuery({
    queryKey: ["publicDonationStatus", pendingContribution?.publicReceiptId],
    queryFn: async () => {
      if (!pendingContribution?.publicReceiptId || !pendingContribution?.receiptToken) return null;
      return sponsorContributionService.getPublicContributionStatus({
        publicReceiptId: pendingContribution.publicReceiptId,
        receiptToken: pendingContribution.receiptToken,
      });
    },
    enabled: canPollPublicStatus,
    refetchInterval: (q) => {
      const data = q.state.data;
      if (data && data.isCompleted) return false;
      if (isClientTimerZero) return false;
      return 3000;
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const effectiveUiState = useMemo(() => {
    if (polledStatus?.isCompleted || polledStatus?.contributionStatus === "COMPLETED") {
      return "COMPLETED";
    }
    if (isClientTimerZero) {
      return "EXPIRED";
    }
    if (pendingContribution) {
      return derivePaymentUiState(pendingContribution as any, isClientTimerZero);
    }
    return "PENDING";
  }, [polledStatus, pendingContribution, isClientTimerZero]);

  const activeDonation = useMemo(() => {
    if (polledStatus && pendingContribution) {
      return {
        ...pendingContribution,
        contributionStatus: polledStatus.contributionStatus,
        donorDisplayName: polledStatus.donorDisplayName,
        amount: polledStatus.amount,
      };
    }
    return pendingContribution;
  }, [pendingContribution, polledStatus]);

  const isPolling = Boolean(canPollPublicStatus && !isClientTimerZero && effectiveUiState === "PENDING");

  const hasNotifiedSuccessRef = useRef(false);
  const donationIdempotencyRef = useRef<{ fingerprint: string; key: string; storageKey: string } | null>(null);

  // Only refresh campaign fundedAmount from Backend AFTER webhook confirms COMPLETED
  useEffect(() => {
    if (
      effectiveUiState === "COMPLETED" ||
      effectiveUiState === "RECONCILIATION_REQUIRED"
    ) {
      if (effectiveUiState === "COMPLETED" && !hasNotifiedSuccessRef.current) {
        hasNotifiedSuccessRef.current = true;
        if (donationIdempotencyRef.current) {
          try {
            sessionStorage.removeItem(donationIdempotencyRef.current.storageKey);
          } catch {
            // Storage can be unavailable in private browser contexts.
          }
        }
        donationIdempotencyRef.current = null;
        setCompletedDonation(activeDonation as any);
        setIsModalOpen(false);
        setIsThankYouModalOpen(true);
      }
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
      queryClient.invalidateQueries({ queryKey: contributionKeys.all });
      queryClient.invalidateQueries({ queryKey: paymentKeys.all });
      queryClient.invalidateQueries({ queryKey: financeKeys.all });
      refetchCampaign();
    }
  }, [effectiveUiState, queryClient, refetchCampaign, activeDonation]);

  // Mutation to create contribution intent via Unified Payment Engine (DONATION channel)
  const createContributionMutation = useMutation({
    mutationFn: () => {
      if (!campaignId) throw new Error("Mã chiến dịch không hợp lệ.");
      if (!Number.isFinite(contributionAmount) || contributionAmount < MIN_DONATION_AMOUNT) {
        throw new Error(`Vui lòng nhập số tiền tài trợ hợp lệ (tối thiểu ${MIN_DONATION_AMOUNT.toLocaleString("vi-VN")} VNĐ).`);
      }
      const fingerprint = JSON.stringify({
        campaignId,
        userId: user?.userId || null,
        amount: Math.round(contributionAmount),
        isAnonymous,
      });
      const existingKey = donationIdempotencyRef.current;
      const storageKey = `edunity:donation-intent:${fingerprint}`;
      let idempotencyKey = existingKey?.fingerprint === fingerprint ? existingKey.key : null;
      if (!idempotencyKey) {
        try {
          idempotencyKey = sessionStorage.getItem(storageKey);
        } catch {
          idempotencyKey = null;
        }
        if (!idempotencyKey) {
          idempotencyKey = crypto.randomUUID();
          try {
            sessionStorage.setItem(storageKey, idempotencyKey);
          } catch {
            // The in-memory key still coalesces retries for this mounted page.
          }
        }
      }
      donationIdempotencyRef.current = { fingerprint, key: idempotencyKey, storageKey };
      return sponsorContributionService.createContribution(campaignId, {
        amount: Math.round(contributionAmount),
        isAnonymous,
        displayName: isAnonymous ? null : donorDisplayName.trim() || null,
        message: donorMessage.trim() || null,
        allowBankNameDisplay: !isAnonymous && allowBankNameDisplay,
        idempotencyKey,
      });
    },
    onSuccess: (data) => {
      hasNotifiedSuccessRef.current = false;
      setPendingContribution(data);
      setIsClientTimerZero(false);
      setIsModalOpen(true);
    },
    onError: (err: any) => {
      const errMsg =
        err?.code === "PAYMENT_PROVIDER_DISABLED" || err?.status === 503
          ? "Cổng thanh toán chưa được kích hoạt."
          : err?.message || "Không thể khởi tạo mã VietQR tài trợ. Vui lòng thử lại.";
      message.error(errMsg);
    },
  });

  // Mutation to confirm sandbox webhook (DEV/TEST + SANDBOX only)
  const confirmWebhookMutation = useMutation({
    mutationFn: (status: "SUCCESS" | "FAILED") => {
      if (!activeDonation?.gatewayReference) {
        throw new Error("Không tìm thấy mã đối soát thanh toán.");
      }
      return sponsorContributionService.triggerSandboxWebhook(
        activeDonation.gatewayReference,
        status
      );
    },
    onSuccess: async () => {
      await refetchDonationPayment();
      await refetchCampaign();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi xử lý xác nhận tài trợ.");
    },
  });

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto py-12 px-4 sm:px-6 lg:px-8 space-y-6">
        <Skeleton active paragraph={{ rows: 8 }} />
      </div>
    );
  }

  if (isError || !campaign) {
    return (
      <div className="max-w-4xl mx-auto py-16 px-4 text-center space-y-4">
        <Alert
          type="error"
          title="Không tìm thấy chiến dịch"
          description="Chiến dịch học bổng không tồn tại hoặc chưa được công khai."
          showIcon
        />
        <Link to="/campaigns">
          <Button icon={<ArrowLeftOutlined />}>Quay lại danh sách chiến dịch</Button>
        </Link>
      </div>
    );
  }

  const displayStatus = getCampaignDisplayStatus({
    ...campaign,
    isReportPublished: Boolean(campaign.isReportPublished || transparencyData?.isReportPublished),
  });
  const isAcceptingFunding = displayStatus.isFundingOpen;
  const isApplicationsOpen = displayStatus.isApplicationsOpen;

  const awardedStudentsCount =
    transparencyData?.progress?.disbursedStudents ?? campaign.awardedScholarshipCount ?? 0;
  const totalScholarshipGrantedValue =
    transparencyData?.financial?.totalScholarshipValueGranted ?? campaign.allocatedAmount ?? 0;
  const unallocatedFundValue =
    transparencyData?.financial?.remainingAvailableFund ?? campaign.availableFund ?? 0;
  const officialTargetSlots = campaign.officialSlotCount ?? campaign.expectedSlots ?? 0;

  const enabledPriorityCriteria = (campaign.priorityCriteria || []).filter(
    (criterion) => criterion.enabled !== false
  );
  const scopeCategories = campaign.scopeDetail?.categories || [];
  const scopeSubjects = campaign.scopeDetail?.subjects || [];
  const scopeCourses = campaign.scopeDetail?.courses || [];
  const hasScopeDetail =
    scopeCategories.length > 0 || scopeSubjects.length > 0 || scopeCourses.length > 0;

  const canShowSandboxControls =
    IS_DEV_OR_TEST &&
    import.meta.env.VITE_ENABLE_PAYMENT_SANDBOX === "true" &&
    Boolean(activeDonation?.gatewayReference) &&
    (activeDonation?.provider === "SANDBOX" ||
      activeDonation?.gateway === "SANDBOX" ||
      activeDonation?.gatewayReference?.startsWith("SBX-"));
  const campaignShareUrl = `${window.location.origin}${ROUTES.CAMPAIGN_DETAIL.replace(
    ":campaignId",
    encodeURIComponent(campaign.id),
  )}`;
  const campaignShareText = [campaign.title, campaign.description?.trim()]
    .filter(Boolean)
    .join("\n\n");

  const handleCopyCampaignLink = async () => {
    setIsCopyingShareLink(true);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Trình duyệt không hỗ trợ sao chép tự động.");
      }
      await navigator.clipboard.writeText(campaignShareUrl);
      message.success("Đã sao chép liên kết chiến dịch.");
    } catch {
      message.error("Không thể sao chép tự động. Hãy chọn và sao chép liên kết bên dưới.");
    } finally {
      setIsCopyingShareLink(false);
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      await handleCopyCampaignLink();
      return;
    }
    try {
      await navigator.share({
        title: campaign.title,
        text: campaignShareText,
        url: campaignShareUrl,
      });
      message.success("Đã mở bảng chia sẻ.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      message.error("Không thể mở bảng chia sẻ. Bạn có thể sao chép liên kết thay thế.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F5FAF9] py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Breadcrumb */}
        <Breadcrumb
          items={[
            { title: <Link to="/" className="text-[#64748B] hover:text-[#0D9488]">Trang chủ</Link> },
            { title: <Link to="/campaigns" className="text-[#64748B] hover:text-[#0D9488]">Chiến dịch học bổng</Link> },
            { title: <span className="text-[#163B40] font-semibold">{campaign.title}</span> },
          ]}
        />

        {/* Top Header Card */}
        <Card className="rounded-3xl border-[#D6E5E2] shadow-xs p-2 md:p-5">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-5">
            <div className="space-y-3 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Tag
                  color={displayStatus.color}
                  className="rounded-full px-3 py-1 font-semibold text-xs m-0"
                >
                  {displayStatus.label}
                </Tag>
                {displayStatus.isFundingOpen && (
                  <Tag className="rounded-full px-3 py-1 font-semibold text-xs border-0 bg-[#CCFBF1] text-[#0F766E] m-0">
                    Đang mở quyên góp
                  </Tag>
                )}
                {!displayStatus.isFundingOpen && displayStatus.isApplicationsOpen && (
                  <Tag className="rounded-full px-3 py-1 font-semibold text-xs border-0 bg-slate-100 text-slate-600 m-0">
                    Đã đóng gây quỹ
                  </Tag>
                )}
              </div>

              <Title
                level={2}
                className="!mb-2 !text-[#163B40] font-bold tracking-tight text-2xl md:text-3xl"
              >
                {campaign.title}
              </Title>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-slate-500">
                {campaign.fundingStart && campaign.fundingEnd && (
                  <span className="flex items-center gap-1.5">
                    <CalendarOutlined className="text-[#0D9488]" />
                    Gây quỹ: {dayjs(campaign.fundingStart).format("DD/MM/YYYY")} –{" "}
                    {dayjs(campaign.fundingEnd).format("DD/MM/YYYY")}
                  </span>
                )}
                {campaign.applicationStart && campaign.applicationEnd && (
                  <span className="flex items-center gap-1.5">
                    <CalendarOutlined className="text-[#0D9488]" />
                    Nhận hồ sơ: {dayjs(campaign.applicationStart).format("DD/MM/YYYY")} –{" "}
                    {dayjs(campaign.applicationEnd).format("DD/MM/YYYY")}
                  </span>
                )}
                {campaign.contributionCount > 0 && (
                  <span className="flex items-center gap-1.5 text-[#0F766E] font-semibold">
                    <HeartOutlined /> {campaign.contributionCount} lượt đóng góp
                  </span>
                )}
              </div>
            </div>

            <Space wrap>
              <Button
                icon={<ShareAltOutlined />}
                onClick={() => setIsShareModalOpen(true)}
                className="rounded-xl border-[#D6E5E2] text-[#334155] hover:text-[#0D9488] hover:border-[#0D9488]"
              >
                Chia sẻ
              </Button>
              <Link to="/campaigns">
                <Button
                  icon={<ArrowLeftOutlined />}
                  className="rounded-xl border-[#D6E5E2] text-[#334155] hover:text-[#0D9488] hover:border-[#0D9488]"
                >
                  Tất cả chiến dịch
                </Button>
              </Link>
            </Space>
          </div>

          <Divider className="my-5 border-[#D6E5E2]/60" />

          {/* Simplified Top Financial & Scholarship Progress Summary (6 Core Metrics) */}
          <div className="space-y-4 bg-gradient-to-r from-[#F0FDFA] to-[#CCFBF1]/35 p-5 rounded-2xl border border-[#99F6E4]">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
                  Tổng tiền đã huy động
                </div>
                <div
                  className="text-2xl sm:text-3xl font-bold text-[#163B40] mt-1"
                  data-testid="campaign-funded-amount"
                >
                  {formatVND(campaign.fundedAmount)}
                  <span className="text-sm font-normal text-slate-500 ml-2">
                    / mục tiêu {formatVND(campaign.targetBudget)}
                  </span>
                </div>
              </div>
              <div className="sm:text-right">
                <div className="text-xs text-slate-500">Hoàn thành mục tiêu</div>
                <span className="text-2xl sm:text-3xl font-bold text-[#0D9488]">
                  {campaign.fundingProgress}%
                </span>
              </div>
            </div>

            <Progress
              percent={campaign.fundingProgress}
              showInfo={false}
              strokeColor={{ "0%": "#0D9488", "100%": "#14B8A6" }}
              size={["100%", 10]}
            />

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t border-[#99F6E4]/60 text-xs">
              <div className="bg-white/90 p-3 rounded-xl border border-[#D6E5E2]">
                <div className="text-slate-500 text-[11px] font-medium">Tổng tiền đã huy động</div>
                <div className="font-bold text-[#163B40] text-sm mt-1">
                  {formatVND(campaign.fundedAmount)}
                </div>
              </div>
              <div className="bg-white/90 p-3 rounded-xl border border-[#D6E5E2]">
                <div className="text-slate-500 text-[11px] font-medium">Mục tiêu & Tiến độ</div>
                <div className="font-bold text-[#0F766E] text-sm mt-1">
                  {formatVND(campaign.targetBudget)} ({campaign.fundingProgress}%)
                </div>
              </div>
              <div className="bg-white/90 p-3 rounded-xl border border-[#D6E5E2]">
                <div className="text-slate-500 text-[11px] font-medium">Học sinh nhận học bổng</div>
                <div className="font-bold text-[#0D9488] text-sm mt-1">
                  {awardedStudentsCount} / {officialTargetSlots} học sinh
                </div>
              </div>
              <div className="bg-white/90 p-3 rounded-xl border border-[#D6E5E2]">
                <div className="text-slate-500 text-[11px] font-medium">Mức học bổng / suất</div>
                <div className="font-bold text-[#163B40] text-sm mt-1">
                  {formatVND(campaign.awardAmountPerStudent)}
                </div>
              </div>
              <div className="bg-white/90 p-3 rounded-xl border border-[#D6E5E2]">
                <div className="text-slate-500 text-[11px] font-medium">Tổng học bổng đã cấp</div>
                <div className="font-bold text-[#0F766E] text-sm mt-1">
                  {formatVND(totalScholarshipGrantedValue)}
                </div>
              </div>
              <div className="bg-white/90 p-3 rounded-xl border border-[#D6E5E2]">
                <div className="text-slate-500 text-[11px] font-medium">Quỹ chưa phân bổ</div>
                <div className="font-bold text-slate-700 text-sm mt-1">
                  {formatVND(unallocatedFundValue)}
                </div>
              </div>
            </div>
          </div>
        </Card>

        {/* Student Application Banner (Full width when logged in as STUDENT & accepting apps) */}
        {user?.role === "STUDENT" && (isApplicationsOpen || campaign.isAcceptingApplications) && (
          <Card className="rounded-2xl border-[#99F6E4] bg-[#F0FDFA] shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Tag className="font-semibold border-none bg-[#CCFBF1] text-[#0F766E] rounded-full m-0">
                    Dành cho học sinh
                  </Tag>
                  <span className="text-xs sm:text-sm font-semibold text-[#163B40]">
                    Mức hỗ trợ {formatVND(campaign.awardAmountPerStudent)} / suất học bổng
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 mb-0">
                  Học sinh không tự nộp hồ sơ. Nhà trường / cơ quan địa phương sẽ lập danh sách học sinh đủ điều kiện và đề cử với Edunity.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Link
                  to={ROUTES.STUDENT.HOME + "/scholarships/applications"}
                  className="text-xs sm:text-sm font-semibold text-[#0F766E] hover:underline"
                >
                  Hồ sơ của tôi
                </Link>
              </div>
            </div>
          </Card>
        )}

        {/* Content & Conditional Contribution Grid */}
        <Row gutter={[24, 24]}>
          <Col xs={24} lg={isAcceptingFunding ? 16 : 24}>
            <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
              <Tabs
                defaultActiveKey="overview"
                className="campaign-public-tabs"
                items={[
                  {
                    key: "overview",
                    label: <span className="font-semibold text-xs sm:text-sm">Tổng quan</span>,
                    children: (
                      <div className="space-y-6 pt-2">
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                          <div className="p-5 rounded-2xl border border-[#D6E5E2] bg-[#F8FCFB]">
                            <h3 className="text-base font-bold text-[#163B40] mb-2">
                              Ý nghĩa & Mục tiêu chương trình
                            </h3>
                            <Paragraph className="text-slate-700 leading-relaxed whitespace-pre-line text-sm !mb-0">
                              {campaign.description || "Chưa có mô tả chi tiết cho chiến dịch này."}
                            </Paragraph>
                          </div>

                          <div className="p-5 rounded-2xl border border-[#D6E5E2] bg-[#F8FCFB]">
                            <h3 className="text-base font-bold text-[#163B40] mb-2">
                              Tiêu chí xét duyệt học bổng
                            </h3>
                            <Paragraph className="text-slate-700 leading-relaxed whitespace-pre-line text-sm !mb-0">
                              {campaign.eligibilityCriteria ||
                                "Áp dụng theo quy chế xét duyệt học bổng của Edunity."}
                            </Paragraph>
                          </div>
                        </div>

                        {enabledPriorityCriteria.length > 0 && (
                          <div className="p-5 rounded-2xl border border-[#D6E5E2] bg-white">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                              <h3 className="text-base font-bold text-[#163B40] m-0">
                                Tiêu chí ưu tiên xét chọn
                              </h3>
                              <span className="text-xs text-slate-500">
                                Điểm ưu tiên dùng làm căn cứ xếp hạng sau khi thẩm định hoàn cảnh
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {enabledPriorityCriteria.map((criterion) => (
                                <div
                                  key={criterion.code}
                                  className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#F5FAF9] border border-[#D6E5E2]/70 text-sm"
                                >
                                  <span className="text-slate-700">{criterion.label}</span>
                                  <strong className="text-[#0F766E] shrink-0">
                                    +{criterion.points} điểm
                                  </strong>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {hasScopeDetail && (
                          <div className="p-5 rounded-2xl border border-[#D6E5E2] bg-white space-y-3">
                            <h3 className="text-base font-bold text-[#163B40] m-0">
                              Phạm vi môn học & Khóa học hỗ trợ
                            </h3>
                            <div className="flex flex-wrap gap-2">
                              {scopeCategories.map((c) => (
                                <Tag key={c._id} color="cyan" className="rounded-full">
                                  {c.name}
                                </Tag>
                              ))}
                              {scopeSubjects.map((s) => (
                                <Tag key={s._id} color="teal" className="rounded-full">
                                  {formatSubjectLabel(s.name, s.slug)}
                                </Tag>
                              ))}
                              {scopeCourses.map((cr) => (
                                <Tag key={cr._id} className="rounded-full">
                                  {cr.title}
                                </Tag>
                              ))}
                            </div>
                          </div>
                        )}

                        <CampaignProgressTimeline progress={transparencyData?.progress} />
                      </div>
                    ),
                  },
                  {
                    key: "donations",
                    label: (
                      <span className="font-semibold text-xs sm:text-sm">Danh sách đóng góp</span>
                    ),
                    children: (
                      <div className="pt-2">
                        <PublicDonationFeed campaignId={campaign.id} />
                      </div>
                    ),
                  },
                  {
                    key: "results",
                    label: (
                      <span className="font-semibold text-xs sm:text-sm">Kết quả học bổng</span>
                    ),
                    children: (
                      <div className="pt-2">
                        <PublicScholarshipResultsTable
                          campaignId={campaign.id}
                          onShareCampaign={() => setIsShareModalOpen(true)}
                        />
                      </div>
                    ),
                  },
                  {
                    key: "transparency",
                    label: (
                      <span className="font-semibold text-xs sm:text-sm">Báo cáo & Minh bạch</span>
                    ),
                    children: (
                      <div className="space-y-6 pt-2">
                        <FinancialTransparencyCard
                          financial={transparencyData?.financial}
                          progress={transparencyData?.progress}
                        />
                        <ImpactReportView
                          data={transparencyData}
                          onShareCampaign={() => setIsShareModalOpen(true)}
                        />
                      </div>
                    ),
                  },
                ]}
              />
            </Card>
          </Col>

          {/* Right Column: ONLY render when campaign is eligible & open for funding */}
          {isAcceptingFunding && (
            <Col xs={24} lg={8}>
              <Card className="rounded-3xl border-[#D6E5E2] shadow-sm sticky top-6">
                <div className="space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#CCFBF1] flex items-center justify-center text-[#0D9488] text-lg shrink-0">
                      <HeartOutlined />
                    </div>
                    <div>
                      <Title level={4} className="!mb-0 !text-[#163B40] font-bold">
                        Đóng góp tài trợ (VietQR)
                      </Title>
                      <Text type="secondary" className="text-xs">
                        Tài trợ trực tiếp cho Quỹ Học Bổng
                      </Text>
                    </div>
                  </div>

                  <Divider className="my-2 border-[#D6E5E2]/60" />

                  <div className="space-y-4" data-testid="public-donation-form">
                    <div className="bg-[#F0FDFA] p-3 rounded-xl border border-[#99F6E4] flex items-center gap-2 text-xs text-[#0F766E]">
                      <SmileOutlined className="text-base shrink-0" />
                      <span>
                        <strong>Không cần đăng nhập</strong> để quyên góp ủng hộ chiến dịch.
                      </span>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-2 uppercase">
                        Chọn nhanh mức tài trợ:
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
                        {PRESET_AMOUNTS.map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setContributionAmount(amt)}
                            className={`py-2 px-1 text-xs font-semibold rounded-xl border transition-all text-center cursor-pointer ${
                              contributionAmount === amt
                                ? "bg-[#0D9488] text-white border-[#0D9488] shadow-xs"
                                : "bg-white text-slate-700 border-slate-200 hover:border-[#0D9488]"
                            }`}
                          >
                            {formatVND(amt)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5 uppercase">
                        Số tiền tài trợ (VNĐ):
                      </label>
                      <InputNumber
                        value={contributionAmount}
                        onChange={(val) => setContributionAmount(Number(val) || 0)}
                        min={10_000}
                        step={50_000}
                        className="w-full rounded-xl text-base font-bold text-slate-900"
                        formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
                        parser={(value) =>
                          (value ? Number(value.replace(/\$\s?|(,*)/g, "")) : 0) as any
                        }
                        data-testid="donation-amount-input"
                      />
                      <span className="text-[11px] text-slate-400 mt-1 block">
                        Tối thiểu 10.000 đ
                      </span>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Tên hoặc biệt danh (không bắt buộc):
                      </label>
                      <Input
                        placeholder="Ví dụ: Một người bạn đồng hành"
                        value={donorDisplayName}
                        maxLength={80}
                        disabled={isAnonymous}
                        onChange={(e) => setDonorDisplayName(e.target.value)}
                        className="rounded-xl text-xs h-10"
                        data-testid="donation-display-name-input"
                      />
                    </div>

                    {!isAnonymous && !donorDisplayName.trim() && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                        <Checkbox
                          checked={allowBankNameDisplay}
                          onChange={(e) => setAllowBankNameDisplay(e.target.checked)}
                          className="text-xs"
                        >
                          <span className="font-medium text-slate-700">
                            Cho phép hiển thị tên tài khoản chuyển tiền nếu có.
                          </span>
                        </Checkbox>
                      </div>
                    )}

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Lời nhắn gửi đến chiến dịch:
                      </label>
                      <Input.TextArea
                        placeholder="Chúc các em học tập thật tốt!"
                        value={donorMessage}
                        maxLength={300}
                        rows={2}
                        onChange={(e) => setDonorMessage(e.target.value)}
                        className="rounded-xl text-xs"
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                      <Checkbox
                        checked={isAnonymous}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setIsAnonymous(val);
                          if (val) setAllowBankNameDisplay(false);
                        }}
                        className="text-xs"
                      >
                        <span className="font-semibold text-slate-800">
                          Tôi muốn ủng hộ ẩn danh
                        </span>
                      </Checkbox>
                    </div>

                    <Button
                      type="primary"
                      block
                      size="large"
                      loading={createContributionMutation.isPending}
                      onClick={() => createContributionMutation.mutate()}
                      disabled={!contributionAmount || contributionAmount < MIN_DONATION_AMOUNT}
                      className="h-12 rounded-xl bg-[#0D9488] hover:bg-[#0B746C] font-bold text-sm shadow-sm border-none"
                      data-testid="donation-create-qr-btn"
                    >
                      Tạo mã QR thanh toán (VietQR)
                    </Button>

                    {createContributionMutation.isError && (
                      <Alert
                        type="warning"
                        showIcon
                        title="Không thể tạo mã thanh toán"
                        description={
                          (createContributionMutation.error as any)?.message ||
                          "Vui lòng thử lại sau ít phút."
                        }
                        className="rounded-xl text-xs"
                        closable={{
                          onClose: () => createContributionMutation.reset(),
                        }}
                      />
                    )}
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-500 space-y-1">
                    <div className="font-semibold text-slate-700">Cam kết minh bạch:</div>
                    <div>• Tài khoản Quỹ Học Bổng hạch toán độc lập 100%.</div>
                    <div>• Toàn bộ khoản đóng góp được công khai trên hệ thống.</div>
                  </div>
                </div>
              </Card>
            </Col>
          )}
        </Row>

        {/* Unified VietQR Donation Modal */}
        <Modal
          title={
            <div className="flex items-center gap-2 text-base font-bold text-[#163B40]">
              <WalletOutlined className="text-[#0D9488]" />
              <span>Thanh toán Tài trợ Quỹ Học Bổng (VietQR)</span>
            </div>
          }
          open={isModalOpen}
          onCancel={() => setIsModalOpen(false)}
          footer={null}
          width={620}
          destroyOnHidden
        >
          {activeDonation && (
            <div className="py-3 space-y-4" data-testid="donation-qr-modal">
              {effectiveUiState === "COMPLETED" ? (
                <div className="text-center py-6 px-4 space-y-5" data-testid="donation-thank-you-popup">
                  <div className="w-20 h-20 mx-auto rounded-full bg-teal-50 border-2 border-teal-200 flex items-center justify-center">
                    <CheckCircleFilled className="text-5xl text-teal-600" />
                  </div>
                  <div className="space-y-2">
                    <Tag color="cyan" className="font-bold text-xs uppercase px-3 py-1 rounded-full border-teal-200 bg-teal-50 text-teal-700">
                      Quyên góp thành công
                    </Tag>
                    <Title level={2} className="!mb-1 !text-2xl font-black text-[#163B40]">
                      Cảm ơn bạn đã góp sức!
                    </Title>
                    <Paragraph className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                      Sự đóng góp của bạn đang giúp các em học sinh tiến gần hơn đến ước mơ học tập.
                    </Paragraph>
                  </div>

                  <div className="bg-[#F5FAF9] border border-[#D6E5E2] rounded-2xl p-4 text-xs space-y-2.5 text-left max-w-md mx-auto">
                    <div className="flex justify-between items-center py-1 border-b border-[#D6E5E2]">
                      <span className="text-slate-500 font-medium">Số tiền quyên góp:</span>
                      <span className="font-extrabold text-base text-teal-700">
                        {formatVND(activeDonation.amount)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-1 border-b border-[#D6E5E2]">
                      <span className="text-slate-500 font-medium">Chiến dịch học bổng:</span>
                      <span className="font-bold text-slate-800 text-right truncate max-w-[220px]" title={campaign.title}>
                        {campaign.title}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-1 border-b border-[#D6E5E2]">
                      <span className="text-slate-500 font-medium">Mã giao dịch:</span>
                      <span className="font-mono font-bold text-slate-700">
                        {activeDonation.orderCode ? `CONTRIB-${activeDonation.orderCode}` : activeDonation.gatewayReference || "—"}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-1">
                      <span className="text-slate-500 font-medium">Thời gian thanh toán:</span>
                      <span className="text-slate-700 font-medium">
                        {new Date().toLocaleString("vi-VN")}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row items-center gap-3 max-w-md mx-auto">
                    <Button
                      type="primary"
                      size="large"
                      onClick={() => {
                        setIsModalOpen(false);
                        refetchCampaign();
                      }}
                      className="flex-1 w-full rounded-xl font-bold bg-[#0D9488] hover:bg-[#0B746C] h-11 text-sm shadow-sm"
                    >
                      Hoàn tất
                    </Button>
                    <Button
                      size="large"
                      onClick={() => {
                        setIsModalOpen(false);
                        navigate("/campaigns");
                      }}
                      className="flex-1 w-full rounded-xl font-semibold border-[#D6E5E2] text-slate-700 hover:text-teal-700 h-11 text-sm"
                    >
                      Khám phá chiến dịch khác
                    </Button>
                  </div>
                </div>
              ) : effectiveUiState === "RECONCILIATION_REQUIRED" ? (
                <PaymentResult
                  payment={{
                    ...(activeDonation as any),
                    purpose: "DONATION",
                    campaignTitle: campaign.title,
                  }}
                  uiState={effectiveUiState}
                  purpose="DONATION"
                  campaignTitle={campaign.title}
                  onPrimaryAction={() => {
                    setIsModalOpen(false);
                    navigate("/campaigns");
                  }}
                  primaryActionLabel="Khám phá chiến dịch khác"
                  onSecondaryAction={() => setIsModalOpen(false)}
                  secondaryActionLabel="Đóng cửa sổ"
                />
              ) : (
                <>
                  <PaymentQrPanel
                    purpose="DONATION"
                    uiState={effectiveUiState}
                    amount={activeDonation.amount}
                    qrCode={activeDonation.qrCode}
                    checkoutUrl={activeDonation.checkoutUrl}
                    orderCode={activeDonation.orderCode}
                    gatewayReference={activeDonation.gatewayReference}
                    provider={activeDonation.provider}
                    gateway={activeDonation.gateway}
                    expiredAt={activeDonation.expiredAt}
                    isAnonymous={activeDonation.isAnonymous}
                    donorDisplayName={activeDonation.donorDisplayName}
                    title={campaign.title}
                    subtitle="Quỹ chỉ ghi nhận tăng sau khi cổng thanh toán xác thực giao dịch thành công"
                    isPolling={isPolling}
                    isRefreshing={isPollingFetching}
                    onExpire={() => {
                      setIsClientTimerZero(true);
                      refetchDonationPayment();
                    }}
                    onManualRefresh={() => refetchDonationPayment()}
                    onRecreateIntent={() => createContributionMutation.mutate()}
                    recreateLoading={createContributionMutation.isPending}
                  />

                  <PaymentInstructions purpose="DONATION" />

                  {/* Developer Sandbox Controls (Strictly DEV/TEST + SANDBOX only) */}
                  {canShowSandboxControls && effectiveUiState === "PENDING" && (
                    <Card
                      size="small"
                      className="rounded-2xl border-dashed border-amber-300 bg-amber-50/40"
                      data-testid="donation-sandbox-simulator"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                            <ExperimentOutlined />
                            Mô phỏng Webhook Tài trợ (Chỉ hiển thị ở SANDBOX / DEV)
                          </div>
                          <div className="text-[11px] text-amber-700">
                            Giả lập callback từ cổng thanh toán cho kênh DONATION.
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            size="small"
                            type="primary"
                            icon={<CheckCircleOutlined />}
                            loading={confirmWebhookMutation.isPending}
                            onClick={() => confirmWebhookMutation.mutate("SUCCESS")}
                            className="bg-emerald-600 hover:bg-emerald-500 border-none font-semibold text-xs rounded-lg"
                            data-testid="donation-sandbox-success-btn"
                          >
                            Giả lập Thành công
                          </Button>
                          <Button
                            size="small"
                            danger
                            icon={<CloseCircleOutlined />}
                            loading={confirmWebhookMutation.isPending}
                            onClick={() => confirmWebhookMutation.mutate("FAILED")}
                            className="font-semibold text-xs rounded-lg"
                            data-testid="donation-sandbox-failed-btn"
                          >
                            Giả lập Thất bại
                          </Button>
                        </div>
                      </div>
                    </Card>
                  )}
                </>
              )}
            </div>
          )}
        </Modal>


        <Modal
          title={
            <span>
              <ShareAltOutlined className="mr-2 text-[#0D9488]" />
              Chia sẻ chiến dịch
            </span>
          }
          open={isShareModalOpen}
          onCancel={() => setIsShareModalOpen(false)}
          footer={null}
          width={560}
          destroyOnHidden
        >
          <div className="space-y-4">
            <Card className="overflow-hidden rounded-xl border-[#D6E5E2]" styles={{ body: { padding: 0 } }}>
              <div className="h-24 bg-gradient-to-r from-[#163B40] via-[#0F766E] to-[#0D9488] flex items-center justify-center">
                <HeartOutlined className="text-4xl text-white/90" />
              </div>
              <div className="space-y-2 p-4">
                <div className="text-xs font-medium text-slate-500">{window.location.host}</div>
                <div className="text-lg font-bold text-[#163B40]">{campaign.title}</div>
                <Paragraph
                  ellipsis={{ rows: 3, expandable: true, symbol: "Xem thêm" }}
                  className="!mb-0 whitespace-pre-line text-sm text-slate-600"
                >
                  {campaign.description || "Khám phá và đồng hành cùng chiến dịch học bổng này."}
                </Paragraph>
              </div>
            </Card>

            <div className="space-y-2">
              <Text strong className="text-xs">
                Liên kết công khai của chiến dịch
              </Text>
              <Input value={campaignShareUrl} readOnly onFocus={(event) => event.currentTarget.select()} />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="primary"
                icon={<ShareAltOutlined />}
                onClick={() => void handleNativeShare()}
                className="flex-1 bg-[#0D9488] hover:bg-[#0F766E] border-none"
              >
                Chia sẻ...
              </Button>
              <Button
                icon={<FacebookOutlined />}
                onClick={() => {
                  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(campaignShareUrl)}`;
                  const shareWindow = window.open(facebookUrl, "_blank");
                  if (shareWindow) {
                    shareWindow.opener = null;
                    message.success("Đã mở Facebook để chia sẻ chiến dịch.");
                  } else {
                    message.error("Trình duyệt đã chặn cửa sổ Facebook. Hãy sao chép liên kết để chia sẻ.");
                  }
                }}
                className="flex-1"
              >
                Facebook
              </Button>
              <Button
                icon={<CopyOutlined />}
                loading={isCopyingShareLink}
                onClick={() => void handleCopyCampaignLink()}
                className="flex-1"
              >
                Sao chép liên kết
              </Button>
            </div>
            <Alert
              type="info"
              showIcon
              title="Chỉ chia sẻ thông tin công khai của chiến dịch"
              description="Không bao gồm thông tin cá nhân của nhà tài trợ hoặc học sinh nhận học bổng."
            />
          </div>
        </Modal>

        {/* Thank You Popup upon successful verified payment */}
        <ThankYouModal
          open={isThankYouModalOpen}
          onClose={() => setIsThankYouModalOpen(false)}
          campaignTitle={campaign.title}
          amount={completedDonation?.amount || pendingContribution?.amount || contributionAmount}
          publicReceiptId={completedDonation?.publicReceiptId || pendingContribution?.publicReceiptId}
          onViewReceipt={() => {
            setIsThankYouModalOpen(false);
            setIsReceiptModalOpen(true);
          }}
          onShare={() => {
            setIsThankYouModalOpen(false);
            setIsShareModalOpen(true);
          }}
        />

        {/* Public Printable Receipt Modal */}
        <PublicReceiptModal
          open={isReceiptModalOpen}
          onClose={() => setIsReceiptModalOpen(false)}
          publicReceiptId={completedDonation?.publicReceiptId || pendingContribution?.publicReceiptId}
          receiptToken={completedDonation?.receiptToken || pendingContribution?.receiptToken}
          initialData={completedDonation ? {
            publicReceiptId: completedDonation.publicReceiptId,
            campaignTitle: campaign.title,
            amount: completedDonation.amount,
            donorDisplayName: completedDonation.donorDisplayName || "Nhà tài trợ ẩn danh",
            donorMessage: completedDonation.donorMessage || donorMessage || null,
            contributedAt: new Date().toISOString(),
          } : null}
        />
      </div>
    </div>
  );
}
