import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdminPageHero } from "../../../../components/admin";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Card,
  Row,
  Col,
  Table,
  Tag,
  Button,
  Tabs,
  Alert,
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
  Space,
  Typography,
  Statistic,
  message,
  Tooltip,
  Skeleton,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  SafetyCertificateOutlined,
  DollarCircleOutlined,
  TrophyOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  LockOutlined,
  CalendarOutlined,
  SendOutlined,
  ReloadOutlined,
  ArrowLeftOutlined,
  ArrowRightOutlined,
  DownOutlined,
  UpOutlined,
  EyeOutlined,
  HistoryOutlined,
  SwapOutlined,
  StopOutlined,
  UndoOutlined,
  UserAddOutlined,
} from "@ant-design/icons";
import {
  scholarshipAwardService,
  scholarshipAwardKeys,
} from "../../../../services/scholarshipAward.service";
import { invalidateAllScholarshipWorkflowCaches } from "../../scholarships/scholarshipStatusDisplay";
import {
  AWARD_BATCH_STATUS_LABELS,
  AWARD_BATCH_STATUS_COLORS,
  SELECTION_STATUS_LABELS,
  SELECTION_STATUS_COLORS,
  SELECTION_ADJUSTMENT_ACTION_LABELS,
  TIE_BREAK_RULE_LABELS,
  type TieBreakRuleCode,
  type RankedCandidate,
  type AwardBatchStatus,
  type SelectionStatus,
  type SelectionAdjustmentAction,
  type RecommendedReplacementCandidate,
  type StudentScholarshipHistorySummary,
  type IneligibleCandidate,
} from "../../../../types/scholarshipAward";
import { formatGradeLevelVN } from "../../../../types/verificationAssignment";
import { humanizePriorityText } from "../../../../utils/priorityDisplay";
import {
  CandidateDossierModal,
  CandidateScholarshipHistoryModal,
  AdjustSelectionReasonModal,
  ConfirmReplacementModal,
} from "./CandidateModals";

const { Title, Paragraph, Text } = Typography;

export interface CampaignAwardPanelProps {
  campaignId: string;
  embedded?: boolean;
  onGoToOverview?: () => void;
  onGoToVerification?: () => void;
  onGoToTransparency?: () => void;
}

const OVERVIEW_CODES = new Set(["APPLICATION_CLOSED", "FUNDING_AVAILABLE"]);

const AUDIT_ACTION_LABELS: Record<string, string> = {
  SCHOLARSHIP_SELECTION_MOVED_TO_WAITLIST: "Chuyển sang dự phòng",
  SCHOLARSHIP_SELECTION_EXCLUDED: "Không chọn đợt này",
  SCHOLARSHIP_SELECTION_WAITLIST_PROMOTED: "Bổ sung thay thế suất trống",
  SCHOLARSHIP_SELECTION_RESTORED: "Khôi phục danh sách được chọn",
};

export const CampaignAwardPanel: React.FC<CampaignAwardPanelProps> = ({
  campaignId,
  embedded = false,
  onGoToOverview,
  onGoToVerification,
  onGoToTransparency,
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [selectedRuleCode, setSelectedRuleCode] = useState<TieBreakRuleCode | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<string>("SELECTED");
  const [showAllConditions, setShowAllConditions] = useState(false);

  // Batch workflow modals
  const [isLockModalOpen, setIsLockModalOpen] = useState(false);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isExecuteModalOpen, setIsExecuteModalOpen] = useState(false);
  const [isUnlockModalOpen, setIsUnlockModalOpen] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);

  // FIX 10 inspection & adjustment modals
  const [dossierCandidate, setDossierCandidate] = useState<RankedCandidate | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{
    studentName: string;
    applicationCode?: string;
    history: StudentScholarshipHistorySummary;
  } | null>(null);
  const [reasonModalState, setReasonModalState] = useState<{
    open: boolean;
    candidate: RankedCandidate | null;
    action: "MOVE_TO_WAITLIST" | "EXCLUDE_THIS_ROUND";
  }>({ open: false, candidate: null, action: "MOVE_TO_WAITLIST" });
  const [replacementModalState, setReplacementModalState] = useState<{
    open: boolean;
    candidate: RankedCandidate | RecommendedReplacementCandidate | null;
    action: Extract<SelectionAdjustmentAction, "PROMOTE_FROM_WAITLIST" | "RESTORE_TO_SELECTED">;
  }>({ open: false, candidate: null, action: "PROMOTE_FROM_WAITLIST" });

  const [lockForm] = Form.useForm();
  const [scheduleForm] = Form.useForm();
  const [unlockForm] = Form.useForm();

  // Queries
  const { data: readinessData, isLoading: isReadinessLoading } = useQuery({
    queryKey: scholarshipAwardKeys.readiness(campaignId || ""),
    queryFn: () => scholarshipAwardService.getSelectionReadiness(campaignId),
    enabled: Boolean(campaignId),
  });

  const {
    data: rankingData,
    isLoading: isRankingLoading,
    refetch: refetchRanking,
  } = useQuery({
    queryKey: scholarshipAwardKeys.candidates(campaignId || "", { tieBreakRuleCode: selectedRuleCode }),
    queryFn: () =>
      scholarshipAwardService.getCandidatesAndRanking(campaignId, {
        tieBreakRuleCode: selectedRuleCode,
      }),
    enabled: Boolean(campaignId),
  });

  const { data: batchesData } = useQuery({
    queryKey: scholarshipAwardKeys.batches(campaignId || ""),
    queryFn: () => scholarshipAwardService.listCampaignAwardBatches(campaignId),
    enabled: Boolean(campaignId),
  });

  const invalidateAwardAndCampaignCaches = () => {
    invalidateAllScholarshipWorkflowCaches(queryClient);
  };

  // Selection adjustment mutation (FIX 10)
  const adjustSelectionMutation = useMutation({
    mutationFn: (payload: {
      applicationId: string;
      action: SelectionAdjustmentAction;
      reasonCode?: string | null;
      reasonText?: string;
    }) =>
      scholarshipAwardService.adjustCandidateSelection(campaignId, {
        ...payload,
        tieBreakRuleCode: selectedRuleCode,
      }),
    onSuccess: (res, variables) => {
      message.success(res.message || "Đã cập nhật danh sách xét chọn.");
      setReasonModalState({ open: false, candidate: null, action: "MOVE_TO_WAITLIST" });
      setReplacementModalState({ open: false, candidate: null, action: "PROMOTE_FROM_WAITLIST" });
      invalidateAwardAndCampaignCaches();

      if (
        (variables.action === "MOVE_TO_WAITLIST" || variables.action === "EXCLUDE_THIS_ROUND") &&
        res.recommendedReplacement
      ) {
        setReplacementModalState({
          open: true,
          candidate: res.recommendedReplacement,
          action: "PROMOTE_FROM_WAITLIST",
        });
      }
    },
    onError: (err: any) => {
      message.error(err.message || "Không thể điều chỉnh danh sách xét chọn");
    },
  });

  // Lock & Disbursement mutations
  const lockMutation = useMutation({
    mutationFn: (values: any) =>
      scholarshipAwardService.createAndLockAwardBatch(campaignId, {
        ...values,
        tieBreakRuleCode: selectedRuleCode,
      }),
    onSuccess: () => {
      message.success("Đã chốt danh sách xét chọn và khóa ngân sách học bổng thành công.");
      setIsLockModalOpen(false);
      lockForm.resetFields();
      invalidateAwardAndCampaignCaches();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi chốt danh sách");
    },
  });

  const scheduleMutation = useMutation({
    mutationFn: ({ batchId, values }: { batchId: string; values: any }) =>
      scholarshipAwardService.scheduleDisbursement(batchId, values),
    onSuccess: () => {
      message.success("Đã lên lịch ngày trao học bổng.");
      setIsScheduleModalOpen(false);
      scheduleForm.resetFields();
      invalidateAwardAndCampaignCaches();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi lên lịch trao học bổng");
    },
  });

  const executeMutation = useMutation({
    mutationFn: (batchId: string) =>
      scholarshipAwardService.executeBulkDisbursement(batchId, { isConfirmed: true }),
    onSuccess: (data) => {
      message.success(
        `Đã hoàn tất cấp học bổng: Thành công ${data.successCount}/${data.totalTarget} suất.`
      );
      setIsExecuteModalOpen(false);
      invalidateAwardAndCampaignCaches();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi thực hiện cấp học bổng đồng loạt");
    },
  });

  const unlockMutation = useMutation({
    mutationFn: ({ batchId, values }: { batchId: string; values: any }) =>
      scholarshipAwardService.unlockOrCancelAwardBatch(batchId, values),
    onSuccess: () => {
      message.success("Đã mở khóa và hoàn lại ngân sách đợt xét chọn.");
      setIsUnlockModalOpen(false);
      unlockForm.resetFields();
      invalidateAwardAndCampaignCaches();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi mở khóa đợt");
    },
  });

  const retryMutation = useMutation({
    mutationFn: (batchId: string) => scholarshipAwardService.retryFailedDisbursement(batchId),
    onSuccess: () => {
      message.success("Đã thực hiện lại cho các hồ sơ chưa thành công.");
      invalidateAwardAndCampaignCaches();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi chạy lại cấp học bổng");
    },
  });

  const funds = rankingData?.funds || readinessData?.funds;
  const activeBatch = batchesData?.find(
    (b) =>
      b.status === "LOCKED" ||
      b.status === "READY_FOR_DISBURSEMENT" ||
      b.status === "PROCESSING" ||
      b.status === "PARTIALLY_COMPLETED"
  );
  const completedBatch = batchesData?.find((b) => b.status === "COMPLETED");
  const isSelectionLocked = Boolean(activeBatch || rankingData?.campaign?.isSelectionLocked);

  const candidates = rankingData?.candidates || [];
  const filteredCandidates = candidates.filter((c) => {
    if (activeTab === "ALL") return true;
    return c.selectionStatus === activeTab;
  });

  const selectedCount = rankingData?.allocation?.selectedCount || 0;
  const maxSelectableSlots =
    rankingData?.allocation?.maxSelectableSlots ??
    funds?.maxSlotsByBudget ??
    0;
  const vacantSlots =
    rankingData?.allocation?.vacantSlots ??
    Math.max(0, maxSelectableSlots - selectedCount);
  const waitlistCount = rankingData?.allocation?.waitlistCount || 0;
  const eligibleNotSelectedCount =
    rankingData?.allocation?.eligibleNotSelectedCount ??
    candidates.filter((c) => c.selectionStatus === "ELIGIBLE_NOT_SELECTED").length;
  const recommendedReplacement = rankingData?.allocation?.recommendedReplacement || null;

  const checklist = readinessData?.checklist || [];
  const failedChecklist = checklist.filter((item) => !item.passed);

  const handleQuickAction = (code: string) => {
    if (OVERVIEW_CODES.has(code)) {
      if (onGoToOverview) {
        onGoToOverview();
      } else {
        navigate(`/admin/campaigns/${campaignId}`);
      }
      return;
    }
    if (onGoToVerification) {
      onGoToVerification();
    } else {
      navigate(`/admin/campaigns/${campaignId}/verification-results`);
    }
  };

  const getQuickActionLabel = (code: string) => {
    if (code === "APPLICATION_CLOSED") return "Đóng nhận hồ sơ";
    if (code === "FUNDING_AVAILABLE") return "Kiểm tra nguồn quỹ";
    return "Kiểm tra xác minh";
  };

  const openStudentHistory = (
    studentName: string,
    applicationCode: string | undefined,
    history?: StudentScholarshipHistorySummary
  ) => {
    setHistoryTarget({
      studentName,
      applicationCode,
      history: history || {
        totalReceivedCount: 0,
        totalReceivedAmount: 0,
        latestReceivedAt: null,
        latestCampaignTitle: null,
        totalRemainingBalance: 0,
        records: [],
      },
    });
  };

  const renderScholarshipHistoryCell = (
    studentName: string,
    applicationCode?: string,
    history?: StudentScholarshipHistorySummary
  ) => {
    const count = history?.totalReceivedCount || 0;
    if (count === 0) {
      return (
        <div className="space-y-0.5 text-xs">
          <div className="text-slate-400">Chưa từng nhận (0 lần)</div>
          <Button
            type="link"
            size="small"
            className="px-0 h-auto text-[11px] text-slate-500"
            onClick={() => openStudentHistory(studentName, applicationCode, history)}
          >
            Xem chi tiết
          </Button>
        </div>
      );
    }

    return (
      <div className="space-y-0.5 text-xs">
        <div className="font-semibold text-slate-800">
          {count} lần · {Number(history?.totalReceivedAmount || 0).toLocaleString("vi-VN")} đ
        </div>
        <div className="text-[11px] text-slate-500">
          Gần nhất:{" "}
          {history?.latestReceivedAt
            ? new Date(history.latestReceivedAt).toLocaleDateString("vi-VN")
            : "—"}
        </div>
        <div className="text-[11px] text-teal-700 font-medium">
          Còn lại: {Number(history?.totalRemainingBalance || 0).toLocaleString("vi-VN")} đ
        </div>
        <Button
          type="link"
          size="small"
          className="px-0 h-auto text-[11px] text-teal-700 font-medium"
          onClick={() => openStudentHistory(studentName, applicationCode, history)}
        >
          Xem lịch sử chi tiết →
        </Button>
      </div>
    );
  };

  const candidateColumns: ColumnsType<RankedCandidate> = [
    {
      title: "Hạng",
      dataIndex: "rank",
      key: "rank",
      width: 72,
      fixed: "left",
      align: "center",
      render: (rank: number, record: RankedCandidate) => (
        <Tag
          color={record.selectionStatus === "SELECTED" ? "gold" : "default"}
          className="font-bold !mr-0"
        >
          #{rank}
        </Tag>
      ),
    },
    {
      title: "Họ tên & Hồ sơ",
      dataIndex: "studentFullName",
      key: "studentFullName",
      width: 230,
      fixed: "left",
      render: (name: string, record: RankedCandidate) => (
        <div className="space-y-0.5">
          <div className="font-semibold text-slate-900 break-words leading-snug">{name}</div>
          <div className="font-mono text-[11px] text-slate-500">{record.applicationCode}</div>
          <div className="text-[11px] text-slate-500 break-words">
            {record.schoolName || "—"} ({formatGradeLevelVN(record.gradeLevel)})
          </div>
          <div>
            {record.isAdminAdjusted ? (
              <Tooltip title={record.adjustment?.reasonText || "Admin đã điều chỉnh"}>
                <Tag className="!m-0 !bg-amber-50 !text-amber-700 !border-amber-200 text-[10px]">
                  {record.adjustment?.action
                    ? `Admin: ${SELECTION_ADJUSTMENT_ACTION_LABELS[record.adjustment.action]}`
                    : "Admin điều chỉnh"}
                </Tag>
              </Tooltip>
            ) : (
              <Tag className="!m-0 !bg-teal-50 !text-teal-700 !border-teal-200 text-[10px]">
                Hệ thống đề xuất
              </Tag>
            )}
          </div>
        </div>
      ),
    },
    {
      title: "Địa bàn cư trú",
      key: "location",
      width: 165,
      render: (_: any, record: RankedCandidate) => (
        <span className="text-xs text-slate-600 break-words">
          {record.wardName ? `${record.wardName}, ` : ""}
          {record.provinceName || "—"}
        </span>
      ),
    },
    {
      title: "Đơn vị xác minh",
      dataIndex: "organizationName",
      key: "organizationName",
      width: 175,
      render: (name: string) => (
        <Tag className="!m-0 !bg-slate-50 !text-slate-700 !border-slate-200 !whitespace-normal !h-auto !py-0.5 leading-snug text-xs">
          {name || "Đơn vị cơ sở"}
        </Tag>
      ),
    },
    {
      title: "Điểm ưu tiên",
      dataIndex: "primaryScore",
      key: "primaryScore",
      width: 112,
      align: "center",
      sorter: (a: RankedCandidate, b: RankedCandidate) => b.primaryScore - a.primaryScore,
      render: (score: number, record: RankedCandidate) => (
        <div className="space-y-1">
          <Tag
            className={
              score > 0
                ? "!m-0 !bg-teal-50 !text-teal-700 !border-teal-200 font-bold text-xs"
                : "!m-0 !bg-slate-100 !text-slate-500 !border-slate-200 font-semibold text-xs"
            }
          >
            {score} điểm
          </Tag>
          {record.tieBreakScore > 0 && (
            <div className="text-[11px] text-slate-500 font-medium">
              +{record.tieBreakScore} phụ
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Lịch sử học bổng",
      key: "scholarshipHistory",
      width: 215,
      render: (_: any, record: RankedCandidate) =>
        renderScholarshipHistoryCell(
          record.studentFullName,
          record.applicationCode,
          record.scholarshipHistory
        ),
    },
    {
      title: "Trạng thái xét chọn",
      dataIndex: "selectionStatus",
      key: "selectionStatus",
      width: 180,
      render: (status: SelectionStatus, record: RankedCandidate) => {
        const isCampaignAwarded =
          status === "SELECTED" &&
          Boolean(completedBatch) &&
          readinessData?.campaign?.awardStatus === "DISBURSED";
        return (
          <div className="space-y-1">
            <Tag
              color={isCampaignAwarded ? "green" : SELECTION_STATUS_COLORS[status]}
              className="!m-0 !whitespace-normal !h-auto !py-0.5 leading-snug"
            >
              {isCampaignAwarded ? "Đã cấp học bổng" : SELECTION_STATUS_LABELS[status]}
            </Tag>
            {record.adjustment?.reasonText && (
              <div className="text-[11px] text-slate-500 break-words leading-snug">
                Lý do: {record.adjustment.reasonText}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Mức học bổng",
      dataIndex: "awardAmount",
      key: "awardAmount",
      width: 120,
      align: "right",
      render: (amt: number) =>
        amt > 0 ? (
          <Text strong className="text-teal-700 whitespace-nowrap">
            {amt.toLocaleString("vi-VN")} đ
          </Text>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 225,
      fixed: "right",
      align: "right",
      render: (_: any, record: RankedCandidate) => {
        const isRecommendedTop =
          recommendedReplacement &&
          String(recommendedReplacement.applicationId) === String(record.applicationId);

        return (
          <div className="flex flex-col items-end gap-1.5">
            <Space size={4} wrap className="justify-end">
              <Button
                size="small"
                icon={<EyeOutlined />}
                onClick={() => setDossierCandidate(record)}
              >
                Hồ sơ
              </Button>
              <Button
                size="small"
                icon={<HistoryOutlined />}
                onClick={() =>
                  openStudentHistory(
                    record.studentFullName,
                    record.applicationCode,
                    record.scholarshipHistory
                  )
                }
              >
                Lịch sử
              </Button>
            </Space>

            {record.selectionStatus === "SELECTED" && (
              <Space size={4} wrap className="justify-end">
                <Tooltip
                  title={
                    isSelectionLocked
                      ? "Đã khóa danh sách — cần mở khóa đợt để điều chỉnh"
                      : "Chuyển học sinh này sang danh sách dự phòng"
                  }
                >
                  <Button
                    size="small"
                    icon={<SwapOutlined />}
                    disabled={isSelectionLocked}
                    onClick={() =>
                      setReasonModalState({
                        open: true,
                        candidate: record,
                        action: "MOVE_TO_WAITLIST",
                      })
                    }
                  >
                    Chuyển dự phòng
                  </Button>
                </Tooltip>
                <Tooltip
                  title={
                    isSelectionLocked
                      ? "Đã khóa danh sách — cần mở khóa đợt để điều chỉnh"
                      : "Không lựa chọn học sinh này trong đợt này"
                  }
                >
                  <Button
                    size="small"
                    danger
                    ghost
                    icon={<StopOutlined />}
                    disabled={isSelectionLocked}
                    onClick={() =>
                      setReasonModalState({
                        open: true,
                        candidate: record,
                        action: "EXCLUDE_THIS_ROUND",
                      })
                    }
                  >
                    Không chọn
                  </Button>
                </Tooltip>
              </Space>
            )}

            {record.selectionStatus === "WAITLISTED" && (
              <Space size={4} wrap className="justify-end">
                <Tooltip
                  title={
                    isSelectionLocked
                      ? "Đã khóa danh sách — cần mở khóa đợt để điều chỉnh"
                      : vacantSlots <= 0
                        ? "Chưa có suất trống — hãy chuyển bớt 1 học sinh khỏi danh sách được chọn trước"
                        : "Đưa ứng viên dự phòng này vào thay thế suất học bổng còn trống"
                  }
                >
                  <Button
                    size="small"
                    type={isRecommendedTop && vacantSlots > 0 ? "primary" : "default"}
                    className={
                      isRecommendedTop && vacantSlots > 0
                        ? "bg-teal-600 hover:bg-teal-700"
                        : undefined
                    }
                    icon={<UserAddOutlined />}
                    disabled={isSelectionLocked || vacantSlots <= 0}
                    onClick={() =>
                      setReplacementModalState({
                        open: true,
                        candidate: record,
                        action: "PROMOTE_FROM_WAITLIST",
                      })
                    }
                  >
                    {isRecommendedTop && vacantSlots > 0 ? "Đề xuất thay thế" : "Thay thế suất trống"}
                  </Button>
                </Tooltip>
                <Tooltip
                  title={
                    isSelectionLocked
                      ? "Đã khóa danh sách — cần mở khóa đợt để điều chỉnh"
                      : vacantSlots <= 0
                        ? "Đã đủ số suất tối đa theo ngân sách"
                        : "Khôi phục ứng viên vào danh sách được chọn"
                  }
                >
                  <Button
                    size="small"
                    icon={<UndoOutlined />}
                    disabled={isSelectionLocked || vacantSlots <= 0}
                    onClick={() =>
                      setReplacementModalState({
                        open: true,
                        candidate: record,
                        action: "RESTORE_TO_SELECTED",
                      })
                    }
                  >
                    Khôi phục
                  </Button>
                </Tooltip>
              </Space>
            )}

            {record.selectionStatus === "ELIGIBLE_NOT_SELECTED" && (
              <Tooltip
                title={
                  isSelectionLocked
                    ? "Đã khóa danh sách — cần mở khóa đợt để điều chỉnh"
                    : vacantSlots <= 0
                      ? "Đã đủ số suất tối đa theo ngân sách"
                      : "Khôi phục ứng viên vào danh sách được chọn"
                }
              >
                <Button
                  size="small"
                  type="primary"
                  ghost
                  className="border-teal-600 text-teal-700"
                  icon={<UndoOutlined />}
                  disabled={isSelectionLocked || vacantSlots <= 0}
                  onClick={() =>
                    setReplacementModalState({
                      open: true,
                      candidate: record,
                      action: "RESTORE_TO_SELECTED",
                    })
                  }
                >
                  Khôi phục lựa chọn
                </Button>
              </Tooltip>
            )}
          </div>
        );
      },
    },
  ];

  const secondaryColumns: ColumnsType<IneligibleCandidate> = [
    { title: "Mã hồ sơ", dataIndex: "applicationCode", key: "applicationCode", width: 145 },
    { title: "Học sinh", dataIndex: "studentFullName", key: "studentFullName", width: 185 },
    { title: "Đơn vị xác minh", dataIndex: "organizationName", key: "organizationName", width: 205 },
    {
      title: "Lịch sử học bổng",
      key: "scholarshipHistory",
      width: 210,
      render: (_: any, r: IneligibleCandidate) =>
        renderScholarshipHistoryCell(r.studentFullName, r.applicationCode, r.scholarshipHistory),
    },
    { title: "Lý do đánh giá", dataIndex: "conclusionReason", key: "conclusionReason" },
  ];

  return (
    <div
      className={
        embedded ? "space-y-5 w-full min-w-0" : "space-y-5 w-full min-w-0 pb-10"
      }
    >
      {/* Header (standalone route only) */}
      {!embedded && (
        <AdminPageHero
          icon={<TrophyOutlined />}
          title="Xét chọn & Cấp Học bổng"
          crumb="Xét chọn & Cấp học bổng"
          parents={[
            { label: "Chiến dịch", to: "/admin/campaigns" },
            { label: "Chi tiết chiến dịch", to: `/admin/campaigns/${campaignId}` },
          ]}
          description="Xếp hạng ứng viên đủ điều kiện theo điểm ưu tiên, rà soát lịch sử học bổng, điều chỉnh danh sách trước khi chốt và cấp học bổng đồng loạt."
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

      {/* Simplified Selection Readiness Checklist */}
      <Card
        size="small"
        className="rounded-2xl border-[#D6E5E2] shadow-sm"
        title={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Space>
              <SafetyCertificateOutlined className="text-teal-600" />
              <span className="font-bold text-slate-800">Điều kiện xét chọn học bổng</span>
            </Space>
            {checklist.length > 0 && (
              <Button
                type="link"
                size="small"
                className="text-teal-700 px-0"
                icon={showAllConditions ? <UpOutlined /> : <DownOutlined />}
                onClick={() => setShowAllConditions((v) => !v)}
              >
                {showAllConditions ? "Thu gọn" : `Xem chi tiết (${checklist.length})`}
              </Button>
            )}
          </div>
        }
      >
        {isReadinessLoading ? (
          <Skeleton active paragraph={{ rows: 2 }} title={false} />
        ) : readinessData?.canBeginSelection ? (
          <Alert
            type="success"
            showIcon
            className="rounded-xl border-teal-200 bg-teal-50/60"
            message={
              <span className="font-semibold text-teal-900">
                Đủ điều kiện bắt đầu xét chọn & cấp học bổng
              </span>
            }
            description={`Đã đáp ứng ${checklist.length}/${checklist.length} điều kiện về nguồn quỹ, tiếp nhận hồ sơ và nghiệm thu xác minh.`}
          />
        ) : (
          <Alert
            type="warning"
            showIcon
            className="rounded-xl"
            message={
              <span className="font-semibold text-amber-900">
                Chưa đủ điều kiện bắt đầu xét chọn ({failedChecklist.length} điều kiện chưa đạt)
              </span>
            }
            description={
              <div className="space-y-2 mt-2">
                {failedChecklist.map((item) => (
                  <div
                    key={item.code}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white px-3 py-2"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-800">{item.label}</div>
                      <div className="text-xs text-slate-600">{item.detail}</div>
                    </div>
                    <Button
                      size="small"
                      type="primary"
                      ghost
                      className="border-teal-600 text-teal-700 hover:bg-teal-50 rounded-lg"
                      icon={<ArrowRightOutlined />}
                      onClick={() => handleQuickAction(item.code)}
                    >
                      {getQuickActionLabel(item.code)}
                    </Button>
                  </div>
                ))}
              </div>
            }
          />
        )}

        {showAllConditions && checklist.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 mt-3">
            {checklist.map((item) => (
              <div
                key={item.code}
                className={`p-3 rounded-xl border flex items-start justify-between gap-2 ${
                  item.passed
                    ? "border-emerald-200 bg-emerald-50/50"
                    : "border-amber-200 bg-amber-50/60"
                }`}
              >
                <Space align="start">
                  {item.passed ? (
                    <CheckCircleOutlined className="text-emerald-600 mt-0.5" />
                  ) : (
                    <CloseCircleOutlined className="text-amber-600 mt-0.5" />
                  )}
                  <div>
                    <div className="text-xs font-semibold text-slate-800">{item.label}</div>
                    <div className="text-xs text-slate-600">{item.detail}</div>
                  </div>
                </Space>
                {!item.passed && (
                  <Button
                    size="small"
                    type="link"
                    className="text-teal-700 px-1 shrink-0"
                    onClick={() => handleQuickAction(item.code)}
                  >
                    Xử lý
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Financial KPIs */}
      <Card
        size="small"
        className="rounded-2xl border-[#D6E5E2] shadow-sm"
        title={
          <Space>
            <DollarCircleOutlined className="text-teal-600" />
            <span className="font-bold text-slate-800">Nguồn quỹ & Dự toán Học bổng</span>
          </Space>
        }
      >
        <Row gutter={[12, 12]}>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Quỹ đủ điều kiện</span>}
              value={funds?.netEligibleFund || 0}
              formatter={(val) => Number(val || 0).toLocaleString("vi-VN")}
              suffix="đ"
              valueStyle={{ color: "#0f766e", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Ngân sách khả dụng</span>}
              value={funds?.availableFund || 0}
              formatter={(val) => Number(val || 0).toLocaleString("vi-VN")}
              suffix="đ"
              valueStyle={{ color: "#0d9488", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Mức học bổng / suất</span>}
              value={funds?.awardAmountPerStudent || 0}
              formatter={(val) => Number(val || 0).toLocaleString("vi-VN")}
              suffix="đ"
              valueStyle={{ color: "#0f172a", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Số suất tối đa cho phép</span>}
              value={maxSelectableSlots}
              suffix="suất"
              valueStyle={{ color: "#059669", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Số suất được chọn</span>}
              value={selectedCount}
              suffix={
                vacantSlots > 0
                  ? `suất (trống ${vacantSlots})`
                  : "suất"
              }
              valueStyle={{ color: "#0d9488", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Tổng ngân sách phân bổ</span>}
              value={rankingData?.allocation?.totalAllocatedAmount || 0}
              formatter={(val) => Number(val || 0).toLocaleString("vi-VN")}
              suffix="đ"
              valueStyle={{ color: "#0f172a", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Danh sách dự phòng</span>}
              value={waitlistCount}
              suffix="ứng viên"
              valueStyle={{ color: "#475569", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
          <Col xs={12} sm={6} lg={3}>
            <Statistic
              title={<span className="text-xs text-slate-500">Quỹ còn dư</span>}
              value={rankingData?.allocation?.remainingUnallocatedFund || 0}
              formatter={(val) => Number(val || 0).toLocaleString("vi-VN")}
              suffix="đ"
              valueStyle={{ color: "#64748b", fontSize: 17, fontWeight: 700 }}
            />
          </Col>
        </Row>
      </Card>

      {/* Active Batch Operations Banner */}
      {activeBatch && (
        <Alert
          type="info"
          showIcon={false}
          className="rounded-2xl border-teal-200 bg-teal-50/70"
          message={
            <div className="flex flex-wrap justify-between items-center gap-3">
              <div>
                <Space wrap>
                  <LockOutlined className="text-teal-700 text-base" />
                  <Text strong className="text-slate-800 text-sm">
                    Đợt xét chọn hiện hành: {activeBatch.batchCode}
                  </Text>
                  <Tag color={AWARD_BATCH_STATUS_COLORS[activeBatch.status as AwardBatchStatus]}>
                    {AWARD_BATCH_STATUS_LABELS[activeBatch.status as AwardBatchStatus]}
                  </Tag>
                </Space>
                <div className="text-xs text-slate-600 mt-1">
                  Đã chốt {activeBatch.selectedCount} suất học bổng (Tổng ngân sách:{" "}
                  {Number(activeBatch.totalAllocatedAmount).toLocaleString("vi-VN")} đ)
                  {activeBatch.lockedAt
                    ? ` lúc ${new Date(activeBatch.lockedAt).toLocaleString("vi-VN")}`
                    : ""}
                  . Danh sách đã khóa điều chỉnh trực tiếp.
                  {activeBatch.disbursementScheduledAt && (
                    <span className="ml-3 text-teal-700 font-semibold">
                      Lịch trao: {new Date(activeBatch.disbursementScheduledAt).toLocaleString("vi-VN")}
                    </span>
                  )}
                </div>
              </div>
              <Space wrap>
                {activeBatch.status === "LOCKED" && (
                  <Button
                    icon={<CalendarOutlined />}
                    onClick={() => {
                      setSelectedBatchId(activeBatch._id);
                      setIsScheduleModalOpen(true);
                    }}
                  >
                    Lên lịch trao
                  </Button>
                )}
                {(activeBatch.status === "LOCKED" ||
                  activeBatch.status === "READY_FOR_DISBURSEMENT") && (
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    className="bg-teal-600 hover:bg-teal-700 rounded-lg"
                    onClick={() => {
                      setSelectedBatchId(activeBatch._id);
                      setIsExecuteModalOpen(true);
                    }}
                  >
                    Cấp học bổng đồng loạt
                  </Button>
                )}
                {activeBatch.status === "PARTIALLY_COMPLETED" && (
                  <Button
                    type="primary"
                    danger
                    icon={<ReloadOutlined />}
                    loading={retryMutation.isPending}
                    onClick={() => retryMutation.mutate(activeBatch._id)}
                  >
                    Thực hiện lại hồ sơ lỗi
                  </Button>
                )}
                {(activeBatch.status === "LOCKED" ||
                  activeBatch.status === "READY_FOR_DISBURSEMENT") && (
                  <Button
                    danger
                    onClick={() => {
                      setSelectedBatchId(activeBatch._id);
                      setIsUnlockModalOpen(true);
                    }}
                  >
                    Mở khóa / Hủy đợt
                  </Button>
                )}
              </Space>
            </div>
          }
        />
      )}

      {/* Completed Banner with Shortcut to Transparency Tab */}
      {!activeBatch && completedBatch && onGoToTransparency && (
        <Alert
          type="success"
          showIcon
          className="rounded-2xl border-emerald-200 bg-emerald-50/60"
          message={
            <span className="font-semibold text-emerald-900">
              Đã hoàn tất cấp học bổng cho đợt {completedBatch.batchCode}
            </span>
          }
          description={`Đã cấp ${completedBatch.selectedCount} suất học bổng (${Number(completedBatch.totalAllocatedAmount || 0).toLocaleString("vi-VN")} đ). Bạn có thể chuyển sang mục Công bố kết quả để hoàn thiện báo cáo minh bạch.`}
          action={
            <Button
              type="primary"
              size="small"
              className="bg-teal-600 hover:bg-teal-700 rounded-lg"
              icon={<ArrowRightOutlined />}
              onClick={onGoToTransparency}
            >
              Đi tới Công bố kết quả
            </Button>
          }
        />
      )}

      {/* Vacant Slot Replacement Suggestion Banner */}
      {!isSelectionLocked && vacantSlots > 0 && recommendedReplacement && (
        <Alert
          type="info"
          showIcon
          className="rounded-2xl border-teal-200 bg-teal-50/60"
          message={
            <span className="font-semibold text-teal-900">
              Còn {vacantSlots} suất học bổng trống — Đề xuất ứng viên dự phòng thay thế
            </span>
          }
          description={`Hệ thống đề xuất ứng viên dự phòng có thứ hạng cao nhất đủ điều kiện: #${recommendedReplacement.rank} ${recommendedReplacement.studentFullName} (${recommendedReplacement.primaryScore} điểm, ${recommendedReplacement.applicationCode}).`}
          action={
            <Button
              type="primary"
              size="small"
              icon={<UserAddOutlined />}
              className="bg-teal-600 hover:bg-teal-700 rounded-lg"
              onClick={() =>
                setReplacementModalState({
                  open: true,
                  candidate: recommendedReplacement,
                  action: "PROMOTE_FROM_WAITLIST",
                })
              }
            >
              Xác nhận thay thế ngay
            </Button>
          }
        />
      )}

      {/* Cutoff Boundary Tie Warning */}
      {rankingData?.allocation?.cutoffTieDetected && !activeBatch && (
        <Alert
          message="Phát hiện hồ sơ đồng điểm tại ranh giới suất cuối cùng"
          description={
            <div>
              <p className="my-1">{rankingData.allocation.cutoffTieDetail?.message}</p>
              <Text type="secondary">
                Vui lòng chọn tiêu chí phụ đồng điểm bên dưới để phân định công bằng.
              </Text>
            </div>
          }
          type="warning"
          showIcon
          className="rounded-xl"
        />
      )}

      {/* Candidate Ranking & Classification Table */}
      <Card
        className="rounded-2xl border-slate-200/80 shadow-xs w-full min-w-0"
        title={
          <div className="flex flex-wrap justify-between items-center gap-3 py-1">
            <Space wrap>
              <TrophyOutlined className="text-teal-600" />
              <span className="font-bold text-slate-800">
                Bảng Xếp hạng & Danh sách Xét chọn
              </span>
              {(rankingData?.allocation?.adjustedCount || 0) > 0 && (
                <Tag className="!bg-amber-50 !text-amber-700 !border-amber-200 font-medium">
                  Đã điều chỉnh: {rankingData?.allocation?.adjustedCount} hồ sơ
                </Tag>
              )}
            </Space>
            <Space wrap>
              <Text className="text-xs text-slate-500">Tiêu chí phụ đồng điểm:</Text>
              <Select
                placeholder="Chọn tiêu chí phụ"
                style={{ width: 230 }}
                allowClear
                value={selectedRuleCode}
                onChange={(val) => {
                  setSelectedRuleCode(val);
                  refetchRanking();
                }}
                options={Object.entries(TIE_BREAK_RULE_LABELS).map(([code, label]) => ({
                  value: code,
                  label,
                }))}
              />
              {!activeBatch &&
                (() => {
                  const isLockDisabled =
                    !readinessData?.canBeginSelection ||
                    Boolean(rankingData?.allocation?.cutoffTieDetected) ||
                    selectedCount === 0;
                  return (
                    <Button
                      type="primary"
                      icon={<LockOutlined />}
                      className={
                        isLockDisabled
                          ? "bg-slate-200 border-slate-300 text-slate-500 rounded-lg"
                          : "bg-teal-600 hover:bg-teal-700 border-teal-600 text-white rounded-lg"
                      }
                      disabled={isLockDisabled}
                      onClick={() => setIsLockModalOpen(true)}
                    >
                      Chốt danh sách & Khóa quỹ
                    </Button>
                  );
                })()}
            </Space>
          </div>
        }
      >
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: "SELECTED",
              label: <span>Được chọn ({selectedCount})</span>,
            },
            {
              key: "WAITLISTED",
              label: <span>Dự phòng ({waitlistCount})</span>,
            },
            {
              key: "ELIGIBLE_NOT_SELECTED",
              label: <span>Không chọn đợt này ({eligibleNotSelectedCount})</span>,
            },
            {
              key: "INELIGIBLE",
              label: <span>Không đủ ĐK ({rankingData?.ineligibleCandidates?.length || 0})</span>,
            },
            {
              key: "UNABLE_TO_VERIFY",
              label: (
                <span>Chưa đủ căn cứ ({rankingData?.unableToVerifyCandidates?.length || 0})</span>
              ),
            },
            {
              key: "ALL",
              label: <span>Tất cả ứng viên ({candidates.length})</span>,
            },
          ]}
        />

        <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {activeTab === "INELIGIBLE" ? (
            <Table
              size="middle"
              scroll={{ x: "max-content" }}
              dataSource={rankingData?.ineligibleCandidates || []}
              rowKey="reportId"
              locale={{ emptyText: "Chưa có dữ liệu" }}
              pagination={{ pageSize: 10 }}
              columns={secondaryColumns}
            />
          ) : activeTab === "UNABLE_TO_VERIFY" ? (
            <Table
              size="middle"
              scroll={{ x: "max-content" }}
              dataSource={rankingData?.unableToVerifyCandidates || []}
              rowKey="reportId"
              locale={{ emptyText: "Chưa có dữ liệu" }}
              pagination={{ pageSize: 10 }}
              columns={secondaryColumns}
            />
          ) : (
            <Table
              size="middle"
              scroll={{ x: 1495 }}
              dataSource={filteredCandidates}
              rowKey="reportId"
              locale={{ emptyText: "Chưa có dữ liệu" }}
              columns={candidateColumns}
              loading={isRankingLoading}
              pagination={{ pageSize: 20 }}
              expandable={{
                expandedRowRender: (record: RankedCandidate) => (
                  <div className="p-3 bg-slate-50 rounded-lg space-y-1.5">
                    <Text strong>Cơ cấu điểm ưu tiên đã xác minh:</Text>
                    <ul className="my-1.5 pl-5 space-y-1">
                      {(record.scoreBreakdown || []).map((b, idx) => (
                        <li key={idx}>
                          <Text strong>{humanizePriorityText(b.label)}</Text>: +{b.awardedPoints} điểm (Trạng thái:{" "}
                          <Tag
                            color={
                              b.verificationStatus === "VERIFIED"
                                ? "green"
                                : b.verificationStatus === "EXCLUSIVE_EXCLUDED"
                                  ? "orange"
                                  : "default"
                            }
                          >
                            {b.verificationStatus === "VERIFIED"
                              ? "Đạt"
                              : b.verificationStatus === "EXCLUSIVE_EXCLUDED"
                                ? "Không cộng trùng nhóm"
                                : "Không đạt"}
                          </Tag>
                          {b.reason ? ` — ${humanizePriorityText(b.reason)}` : ""}
                          )
                        </li>
                      ))}
                    </ul>
                    {record.adjustment && (
                      <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                        <strong>Lịch sử điều chỉnh:</strong>{" "}
                        {SELECTION_ADJUSTMENT_ACTION_LABELS[record.adjustment.action]} —{" "}
                        {record.adjustment.reasonText} ({record.adjustment.adjustedByName})
                      </div>
                    )}
                  </div>
                ),
              }}
            />
          )}
        </div>
      </Card>

      {/* Selection Adjustment Audit History */}
      {(rankingData?.adjustmentHistory || []).length > 0 && (
        <Card
          size="small"
          className="rounded-2xl border-slate-200/80 shadow-xs"
          title={
            <Space>
              <HistoryOutlined className="text-teal-600" />
              <span className="font-bold text-slate-800">
                Nhật ký điều chỉnh danh sách xét chọn
              </span>
            </Space>
          }
        >
          <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <Table
              size="small"
              scroll={{ x: "max-content" }}
              dataSource={rankingData?.adjustmentHistory || []}
              rowKey="id"
              pagination={{ pageSize: 5 }}
              columns={[
                {
                  title: "Thời gian",
                  dataIndex: "createdAt",
                  key: "createdAt",
                  width: 155,
                  render: (d: string) => new Date(d).toLocaleString("vi-VN"),
                },
                {
                  title: "Học sinh",
                  key: "student",
                  width: 210,
                  render: (_: any, r) => (
                    <div>
                      <div className="font-semibold text-slate-800">{r.studentFullName || "—"}</div>
                      <div className="font-mono text-[11px] text-slate-500">{r.applicationCode}</div>
                    </div>
                  ),
                },
                {
                  title: "Thao tác",
                  dataIndex: "action",
                  key: "action",
                  width: 195,
                  render: (a: string) => (
                    <Tag className="!bg-teal-50 !text-teal-700 !border-teal-200">
                      {AUDIT_ACTION_LABELS[a] || a}
                    </Tag>
                  ),
                },
                {
                  title: "Lý do điều chỉnh",
                  dataIndex: "reasonText",
                  key: "reasonText",
                },
                {
                  title: "Người thực hiện",
                  dataIndex: "actorName",
                  key: "actorName",
                  width: 165,
                },
              ]}
            />
          </div>
        </Card>
      )}

      {/* Batches History Table */}
      {(batchesData || []).length > 0 && (
        <Card
          size="small"
          className="rounded-2xl border-slate-200/80 shadow-xs"
          title={<span className="font-bold text-slate-800">Lịch sử các đợt xét chọn & cấp học bổng</span>}
        >
          <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <Table
              size="middle"
              scroll={{ x: "max-content" }}
              dataSource={batchesData}
              rowKey="_id"
              pagination={false}
              columns={[
                {
                  title: "Mã đợt",
                  dataIndex: "batchCode",
                  key: "batchCode",
                  width: 150,
                  render: (code: string) => <Text strong className="whitespace-nowrap">{code}</Text>,
                },
                {
                  title: "Tên đợt",
                  dataIndex: "batchName",
                  key: "batchName",
                  width: 240,
                },
                {
                  title: "Số suất",
                  dataIndex: "selectedCount",
                  key: "selectedCount",
                  width: 100,
                  align: "center",
                  render: (cnt: number) => (
                    <Tag className="!bg-teal-50 !text-teal-700 !border-teal-200 font-semibold">
                      {cnt} suất
                    </Tag>
                  ),
                },
                {
                  title: "Tổng phân bổ",
                  dataIndex: "totalAllocatedAmount",
                  key: "totalAllocatedAmount",
                  width: 145,
                  render: (amt: any) => (
                    <span className="font-semibold whitespace-nowrap">
                      {Number(amt).toLocaleString("vi-VN")} đ
                    </span>
                  ),
                },
                {
                  title: "Trạng thái",
                  dataIndex: "status",
                  key: "status",
                  width: 160,
                  render: (status: AwardBatchStatus) => (
                    <Tag color={AWARD_BATCH_STATUS_COLORS[status]}>
                      {AWARD_BATCH_STATUS_LABELS[status]}
                    </Tag>
                  ),
                },
                {
                  title: "Lịch trao học bổng",
                  dataIndex: "disbursementScheduledAt",
                  key: "disbursementScheduledAt",
                  width: 165,
                  render: (d: string) => (d ? new Date(d).toLocaleString("vi-VN") : "-"),
                },
                {
                  title: "Người khóa",
                  dataIndex: ["lockedBy", "fullName"],
                  key: "lockedBy",
                  width: 160,
                  render: (name: string) => name || "-",
                },
              ]}
            />
          </div>
        </Card>
      )}

      {/* FIX 10 Modals */}
      <CandidateDossierModal
        candidate={dossierCandidate}
        onClose={() => setDossierCandidate(null)}
        onOpenHistory={(c) =>
          openStudentHistory(c.studentFullName, c.applicationCode, c.scholarshipHistory)
        }
      />

      <CandidateScholarshipHistoryModal
        target={historyTarget}
        onClose={() => setHistoryTarget(null)}
      />

      <AdjustSelectionReasonModal
        open={reasonModalState.open}
        candidate={reasonModalState.candidate}
        action={reasonModalState.action}
        reasonOptions={rankingData?.reasonOptions}
        suggestedReplacement={
          recommendedReplacement &&
          String(recommendedReplacement.applicationId) !==
            String(reasonModalState.candidate?.applicationId)
            ? recommendedReplacement
            : (candidates.find(
                (c) =>
                  c.selectionStatus === "WAITLISTED" &&
                  String(c.applicationId) !== String(reasonModalState.candidate?.applicationId)
              ) as any) || null
        }
        loading={adjustSelectionMutation.isPending}
        onCancel={() =>
          setReasonModalState({ open: false, candidate: null, action: "MOVE_TO_WAITLIST" })
        }
        onSubmit={({ reasonCode, reasonText }) => {
          if (!reasonModalState.candidate) return;
          adjustSelectionMutation.mutate({
            applicationId: reasonModalState.candidate.applicationId,
            action: reasonModalState.action,
            reasonCode,
            reasonText,
          });
        }}
      />

      <ConfirmReplacementModal
        open={replacementModalState.open}
        candidate={replacementModalState.candidate}
        action={replacementModalState.action}
        awardAmountPerStudent={funds?.awardAmountPerStudent || 0}
        selectedCount={selectedCount}
        maxSelectableSlots={maxSelectableSlots}
        loading={adjustSelectionMutation.isPending}
        onCancel={() =>
          setReplacementModalState({
            open: false,
            candidate: null,
            action: "PROMOTE_FROM_WAITLIST",
          })
        }
        onConfirm={(note) => {
          if (!replacementModalState.candidate) return;
          adjustSelectionMutation.mutate({
            applicationId: replacementModalState.candidate.applicationId,
            action: replacementModalState.action,
            reasonText: note,
          });
        }}
      />

      {/* Modal: Lock Selection Batch */}
      <Modal
        title="Chốt danh sách xét chọn & Khóa ngân sách học bổng"
        open={isLockModalOpen}
        onCancel={() => setIsLockModalOpen(false)}
        onOk={() => lockForm.submit()}
        confirmLoading={lockMutation.isPending}
        okText="Xác nhận chốt danh sách"
        cancelText="Hủy bỏ"
        okButtonProps={{ className: "bg-teal-600 hover:bg-teal-700" }}
      >
        <Form form={lockForm} layout="vertical" onFinish={(vals) => lockMutation.mutate(vals)}>
          <Paragraph>Khi chốt danh sách, hệ thống sẽ:</Paragraph>
          <ul className="pl-5 text-xs text-slate-600 space-y-1 mb-4">
            <li>
              Khóa toàn bộ danh sách <strong>{selectedCount} suất học bổng</strong> đã xét chọn (bao gồm các điều chỉnh đã xác nhận của Admin).
            </li>
            <li>Niêm phong danh sách bằng mã kiểm chứng toàn vẹn để chống thay đổi sau khi chốt.</li>
            <li>
              Khóa giữ chỗ số tiền{" "}
              <strong>{(rankingData?.allocation?.totalAllocatedAmount || 0).toLocaleString("vi-VN")} đ</strong> từ quỹ khả dụng.
            </li>
          </ul>

          <Form.Item
            name="batchName"
            label="Tên đợt cấp học bổng"
            initialValue="Đợt xét chọn & cấp học bổng Đợt 1"
            rules={[{ required: true, message: "Vui lòng nhập tên đợt" }]}
          >
            <Input />
          </Form.Item>

          <Form.Item name="notes" label="Ghi chú thẩm định của Hội đồng (tùy chọn)">
            <Input.TextArea rows={3} placeholder="Ghi chú về quyết định phê duyệt danh sách..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Schedule Disbursement Date */}
      <Modal
        title="Lên lịch tổ chức trao học bổng"
        open={isScheduleModalOpen}
        onCancel={() => setIsScheduleModalOpen(false)}
        onOk={() => scheduleForm.submit()}
        confirmLoading={scheduleMutation.isPending}
        okText="Lưu lịch trao học bổng"
        cancelText="Hủy bỏ"
        okButtonProps={{ className: "bg-teal-600 hover:bg-teal-700" }}
      >
        <Form
          form={scheduleForm}
          layout="vertical"
          onFinish={(vals) =>
            scheduleMutation.mutate({
              batchId: selectedBatchId!,
              values: {
                disbursementScheduledAt: vals.scheduledDate.toISOString(),
                notes: vals.notes,
              },
            })
          }
        >
          <Form.Item
            name="scheduledDate"
            label="Ngày giờ dự kiến tổ chức trao học bổng (Giờ Việt Nam)"
            rules={[{ required: true, message: "Vui lòng chọn ngày giờ" }]}
          >
            <DatePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
          </Form.Item>

          <Form.Item name="notes" label="Ghi chú chương trình trao học bổng">
            <Input.TextArea rows={2} placeholder="Địa điểm hoặc hướng dẫn tham dự buổi trao..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Confirm Bulk Disbursement */}
      <Modal
        title="Xác nhận Cấp Học bổng Đồng loạt"
        open={isExecuteModalOpen}
        onCancel={() => setIsExecuteModalOpen(false)}
        onOk={() => executeMutation.mutate(selectedBatchId!)}
        confirmLoading={executeMutation.isPending}
        okText="Xác nhận cấp học bổng ngay"
        cancelText="Hủy bỏ"
        okButtonProps={{ className: "bg-teal-600 hover:bg-teal-700" }}
      >
        <div className="text-center py-4">
          <ExclamationCircleOutlined className="text-5xl text-amber-500 mb-4" />
          <Title level={4} className="!mt-0 !mb-2">
            Thực hiện cấp học bổng cho {activeBatch?.selectedCount} học sinh?
          </Title>
          <Paragraph type="secondary" className="max-w-md mx-auto">
            Hệ thống sẽ đồng loạt tạo mã học bổng chính thức, cấp quyền lợi học tập vào tài khoản học sinh và gửi thông báo chúc mừng. Thao tác này có hiệu lực ngay lập tức.
          </Paragraph>
        </div>
      </Modal>

      {/* Modal: Unlock / Cancel Batch */}
      <Modal
        title="Mở khóa / Hủy đợt xét chọn"
        open={isUnlockModalOpen}
        onCancel={() => setIsUnlockModalOpen(false)}
        onOk={() => unlockForm.submit()}
        confirmLoading={unlockMutation.isPending}
        okText="Xác nhận mở khóa"
        cancelText="Quay lại"
        okButtonProps={{ danger: true }}
      >
        <Form
          form={unlockForm}
          layout="vertical"
          onFinish={(vals) =>
            unlockMutation.mutate({
              batchId: selectedBatchId!,
              values: vals,
            })
          }
        >
          <Paragraph type="danger">
            Khi mở khóa, số tiền giữ chỗ{" "}
            <strong>{Number(activeBatch?.totalAllocatedAmount || 0).toLocaleString("vi-VN")} đ</strong> sẽ được hoàn lại vào quỹ khả dụng của chiến dịch.
          </Paragraph>
          <Form.Item
            name="reason"
            label="Lý do mở khóa / hủy đợt (tối thiểu 5 ký tự)"
            rules={[{ required: true, min: 5, message: "Vui lòng nhập lý do tối thiểu 5 ký tự" }]}
          >
            <Input.TextArea rows={3} placeholder="Lý do cần điều chỉnh danh sách hoặc hủy đợt..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
