import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Empty,
  Input,
  Select,
  Table,
  Tabs,
  Tooltip,
  App as AntdApp,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  AuditOutlined,
  CheckOutlined,
  EditOutlined,
  EyeOutlined,
  ProfileOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SendOutlined,
  UserAddOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  assignmentKeys,
  verificationAssignmentService,
} from "../../services/verificationAssignment.service";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import {
  verificationReviewKeys,
  verificationReviewService,
} from "../../services/verificationReview.service";
import { campaignKeys, campaignService } from "../../services/campaign.service";
import { dossierVerificationKeys } from "../../services/dossierVerification.service";
import {
  AdminFilterBar,
  AdminFilterField,
  AdminStatusBadge,
  AdminTableCard,
} from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";
import VerifierReviewsTab from "./components/VerifierReviewsTab";
import VerifierHandoverTab, { type VerifierCampaignOption } from "./components/VerifierHandoverTab";
import HandoverConfirmModal, { type HandoverTargetItem } from "./components/HandoverConfirmModal";
import { StaffAssignmentModal } from "./components/StaffAssignmentModal";
import { AssignmentDetailModal } from "./components/AssignmentDetailModal";
import { useAllVerifierAssignments } from "./hooks/useAllVerifierAssignments";
import {
  formatGradeLevelVN,
  type VerificationAssignmentItem,
} from "../../types/verificationAssignment";
import { CONCLUSION_LABELS } from "../../types/dossierVerification";
import { ROUTES } from "../../routes/routePaths";
import {
  getAssignmentWorkflowBadge,
  isDossierHandedOver,
  isDossierOverdue,
} from "./utils/verifierLabels";

type ActiveTabKey = "all" | "reviews" | "handover";

const STATUS_FILTER_OPTIONS = [
  { value: "PENDING_PROCESSING", label: "Chờ xử lý (chưa bắt đầu)" },
  { value: "PENDING_RECEIVE", label: "Chờ tiếp nhận" },
  { value: "RECEIVED", label: "Đã tiếp nhận" },
  { value: "IN_REVIEW_FLOW", label: "Đang trong quy trình thẩm định" },
  { value: "IN_PROGRESS", label: "Đang thẩm định" },
  { value: "NEEDS_SUPPLEMENT", label: "Chờ học sinh bổ sung" },
  { value: "READY_FOR_REVIEW", label: "Chờ kiểm duyệt" },
  { value: "REVISION_REQUIRED", label: "Yêu cầu chỉnh sửa" },
  { value: "MANAGER_APPROVED", label: "Đã thẩm định (chờ gửi Edunity)" },
  { value: "HANDED_OVER", label: "Đã gửi Edunity" },
];

const DEADLINE_FILTER_OPTIONS = [
  { value: "OVERDUE", label: "Quá hạn" },
  { value: "DUE_SOON", label: "Sắp đến hạn (trong 3 ngày)" },
  { value: "ON_TIME", label: "Còn hạn" },
  { value: "NO_DEADLINE", label: "Chưa đặt hạn" },
];

export default function VerifierScholarshipApplicationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [campaignFilter, setCampaignFilter] = useState<string | undefined>(
    searchParams.get("campaignId") || undefined
  );
  const [statusFilter, setStatusFilter] = useState<string | undefined>(
    searchParams.get("status") || undefined
  );
  const [deadlineFilter, setDeadlineFilter] = useState<string | undefined>(
    searchParams.get("deadline") || undefined
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailAssignmentId, setDetailAssignmentId] = useState<string | null>(null);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);
  const [handoverTargets, setHandoverTargets] = useState<HandoverTargetItem[]>([]);
  const [handoverSkippedCount, setHandoverSkippedCount] = useState(0);

  const { data: verifierInfo } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });

  const isManager = verifierInfo?.member?.memberRole === "MANAGER";
  const isSuspended = Boolean(
    verifierInfo?.isOrgSuspended || verifierInfo?.organization?.status === "SUSPENDED"
  );

  const rawTab = searchParams.get("tab") as ActiveTabKey | null;
  const activeTab: ActiveTabKey =
    isManager && (rawTab === "reviews" || rawTab === "handover") ? rawTab : "all";

  const assignmentsQuery = useAllVerifierAssignments(Boolean(verifierInfo && !isSuspended));

  // Public campaigns list + extract any campaigns directly present in org assignments
  const publicCampaignsQuery = useQuery({
    queryKey: campaignKeys.list({ pageSize: 100 }),
    queryFn: () => campaignService.listCampaigns({ pageSize: 100 }),
  });

  // For Manager: load full review report map to link STAFF reports cleanly & resolve reportId for selective batch handover
  const reviewsQuery = useQuery({
    queryKey: verificationReviewKeys.reviews({ page: 1, limit: 100, scope: "applications-map" }),
    queryFn: () => verificationReviewService.getReviews({ page: 1, limit: 100 }),
    enabled: Boolean(isManager && !isSuspended),
  });

  const allAssignments = useMemo(() => assignmentsQuery.data || [], [assignmentsQuery.data]);

  const reviewByAppId = useMemo(() => {
    const map = new Map<string, any>();
    for (const r of reviewsQuery.data?.items || []) {
      if (r.applicationId) {
        map.set(String(r.applicationId), r);
      }
    }
    return map;
  }, [reviewsQuery.data]);

  const campaignOptions = useMemo<VerifierCampaignOption[]>(() => {
    const byId = new Map<string, string>();
    for (const a of allAssignments) {
      if (a.campaignId && a.campaignTitle) {
        byId.set(String(a.campaignId), a.campaignTitle);
      }
    }
    for (const c of publicCampaignsQuery.data?.items || []) {
      if (c.id && c.title && !byId.has(String(c.id))) {
        byId.set(String(c.id), c.title);
      }
    }
    return Array.from(byId.entries()).map(([id, title]) => ({ id, title }));
  }, [allAssignments, publicCampaignsQuery.data]);

  const filteredItems = useMemo(() => {
    const kw = searchTerm.trim().toLowerCase();
    const nowStart = dayjs().startOf("day");

    return allAssignments.filter((item) => {
      if (kw) {
        const matchCode = item.applicationCode?.toLowerCase().includes(kw);
        const matchName = item.studentName?.toLowerCase().includes(kw);
        const matchSchool = item.schoolName?.toLowerCase().includes(kw);
        if (!matchCode && !matchName && !matchSchool) return false;
      }

      if (campaignFilter && String(item.campaignId) !== campaignFilter) {
        return false;
      }

      const vStatus = item.verificationStatus || "NOT_STARTED";
      const hStatus = item.handoverStatus || "NOT_SUBMITTED";
      const handedOver = isDossierHandedOver(item);
      const isAdminRev = hStatus === "ADMIN_REVISION_REQUIRED";

      if (statusFilter) {
        if (statusFilter === "PENDING_PROCESSING") {
          if (vStatus !== "NOT_STARTED" || handedOver) return false;
        } else if (statusFilter === "PENDING_RECEIVE") {
          const canRec =
            (isManager && item.status === "ASSIGNED_TO_ORGANIZATION") ||
            (!isManager && item.status === "ASSIGNED_TO_STAFF");
          if (!canRec || handedOver) return false;
        } else if (statusFilter === "RECEIVED") {
          if (
            (item.status !== "RECEIVED_BY_ORGANIZATION" && item.status !== "RECEIVED_BY_STAFF") ||
            vStatus !== "NOT_STARTED"
          ) {
            return false;
          }
        } else if (statusFilter === "IN_REVIEW_FLOW") {
          const inFlow =
            isAdminRev ||
            ["IN_PROGRESS", "NEEDS_SUPPLEMENT", "READY_FOR_REVIEW", "MANAGER_REVIEWING", "REVISION_REQUIRED"].includes(
              vStatus
            );
          if (!inFlow || (handedOver && !isAdminRev)) return false;
        } else if (statusFilter === "IN_PROGRESS") {
          if (vStatus !== "IN_PROGRESS") return false;
        } else if (statusFilter === "NEEDS_SUPPLEMENT") {
          if (vStatus !== "NEEDS_SUPPLEMENT") return false;
        } else if (statusFilter === "READY_FOR_REVIEW") {
          if (vStatus !== "READY_FOR_REVIEW" && vStatus !== "MANAGER_REVIEWING") return false;
        } else if (statusFilter === "REVISION_REQUIRED") {
          if (vStatus !== "REVISION_REQUIRED" && !isAdminRev) return false;
        } else if (statusFilter === "MANAGER_APPROVED") {
          if (vStatus !== "MANAGER_APPROVED" || handedOver || isAdminRev) return false;
        } else if (statusFilter === "HANDED_OVER") {
          if (!handedOver || isAdminRev) return false;
        }
      }

      if (deadlineFilter) {
        const overdue = isDossierOverdue(item);
        if (deadlineFilter === "NO_DEADLINE") {
          if (item.deadlineAt) return false;
        } else if (!item.deadlineAt) {
          return false;
        } else if (deadlineFilter === "OVERDUE") {
          if (!overdue) return false;
        } else {
          const diff = dayjs(item.deadlineAt).startOf("day").diff(nowStart, "day");
          if (deadlineFilter === "DUE_SOON") {
            if (overdue || diff > 3) return false;
          } else if (deadlineFilter === "ON_TIME") {
            if (overdue) return false;
          }
        }
      }

      return true;
    });
  }, [allAssignments, searchTerm, campaignFilter, statusFilter, deadlineFilter, isManager]);

  const readyCountByCampaign = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of allAssignments) {
      if (
        a.campaignId &&
        a.verificationStatus === "MANAGER_APPROVED" &&
        !isDossierHandedOver(a) &&
        a.handoverStatus !== "ADMIN_REVISION_REQUIRED"
      ) {
        const key = String(a.campaignId);
        map.set(key, (map.get(key) || 0) + 1);
      }
    }
    return map;
  }, [allAssignments]);

  const tabCounts = useMemo(() => {
    const pendingReviews = allAssignments.filter(
      (i) => i.verificationStatus === "READY_FOR_REVIEW" || i.verificationStatus === "MANAGER_REVIEWING"
    ).length;
    const readyHandover = allAssignments.filter(
      (i) =>
        i.verificationStatus === "MANAGER_APPROVED" &&
        !isDossierHandedOver(i) &&
        i.handoverStatus !== "ADMIN_REVISION_REQUIRED"
    ).length;
    return {
      all: allAssignments.length,
      reviews: pendingReviews,
      handover: readyHandover,
    };
  }, [allAssignments]);

  // Selection breakdown for contextual bulk toolbar
  const selectedItems = useMemo(
    () => allAssignments.filter((item) => selectedIds.includes(item._id)),
    [allAssignments, selectedIds]
  );

  const receivableSelectedIds = useMemo(
    () =>
      selectedItems
        .filter((r) => {
          const canRec =
            (isManager && r.status === "ASSIGNED_TO_ORGANIZATION") ||
            (!isManager && r.status === "ASSIGNED_TO_STAFF");
          return canRec && !isDossierHandedOver(r);
        })
        .map((r) => r._id),
    [selectedItems, isManager]
  );

  const assignableSelectedIds = useMemo(
    () =>
      selectedItems
        .filter((r) => !isDossierHandedOver(r) && r.verificationStatus !== "MANAGER_APPROVED")
        .map((r) => r._id),
    [selectedItems]
  );

  const handoverReadySelected = useMemo<HandoverTargetItem[]>(() => {
    const targets: HandoverTargetItem[] = [];
    for (const r of selectedItems) {
      if (
        r.verificationStatus === "MANAGER_APPROVED" &&
        !isDossierHandedOver(r) &&
        r.handoverStatus !== "ADMIN_REVISION_REQUIRED"
      ) {
        const rep = r.applicationId ? reviewByAppId.get(String(r.applicationId)) : null;
        if (rep?.reportId || rep?.id) {
          targets.push({ assignment: r, reportId: String(rep.reportId || rep.id) });
        }
      }
    }
    return targets;
  }, [selectedItems, reviewByAppId]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
    queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
    queryClient.invalidateQueries({ queryKey: dossierVerificationKeys.all });
  };

  const bulkReceiveMutation = useMutation({
    mutationFn: (ids: string[]) => verificationAssignmentService.verifierBulkReceive(ids),
    onSuccess: (res) => {
      message.success(`Đã tiếp nhận ${res.updatedCount} hồ sơ thành công!`);
      setSelectedIds([]);
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Tiếp nhận hồ sơ thất bại"),
  });

  const singleReceiveMutation = useMutation({
    mutationFn: (id: string) => verificationAssignmentService.verifierReceiveAssignment(id),
    onSuccess: () => {
      message.success("Đã tiếp nhận hồ sơ thành công!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Tiếp nhận hồ sơ thất bại"),
  });

  const bulkHandoverMutation = useMutation({
    mutationFn: async ({
      targets,
      submissionNote,
    }: {
      targets: HandoverTargetItem[];
      submissionNote?: string;
    }) => {
      // Group selected approved reports by campaignId so each campaign locks & submits cleanly
      const byCampaign = new Map<string, string[]>();
      for (const t of targets) {
        const cId = String(t.assignment.campaignId);
        const list = byCampaign.get(cId) || [];
        list.push(t.reportId);
        byCampaign.set(cId, list);
      }

      const batchCodes: string[] = [];
      for (const [cId, reportIds] of byCampaign.entries()) {
        const batch = await verificationReviewService.createAndLockBatch(cId, {
          reportIds,
          readyOnly: true,
          idempotencyKey: crypto.randomUUID(),
          submissionNote: submissionNote || "Bàn giao kết quả xác minh về Edunity",
        });
        await verificationReviewService.submitBatch(batch._id, {
          isConfirmed: true,
          submissionNote: submissionNote || "Bàn giao kết quả xác minh về Edunity",
        });
        batchCodes.push(batch.batchCode);
      }
      return batchCodes;
    },
    onSuccess: (batchCodes) => {
      message.success(
        `Đã bàn giao ${handoverTargets.length} hồ sơ (${batchCodes.join(", ")}) về Edunity!`
      );
      setHandoverModalOpen(false);
      setHandoverTargets([]);
      setSelectedIds([]);
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Bàn giao kết quả thất bại"),
  });

  const openSingleHandover = (record: VerificationAssignmentItem) => {
    const rep = record.applicationId ? reviewByAppId.get(String(record.applicationId)) : null;
    const reportId = rep?.reportId || rep?.id;
    if (!reportId) {
      handleTabChange("handover");
      return;
    }
    setHandoverTargets([{ assignment: record, reportId: String(reportId) }]);
    setHandoverSkippedCount(0);
    setHandoverModalOpen(true);
  };

  const openBulkHandover = () => {
    if (handoverReadySelected.length === 0) return;
    setHandoverTargets(handoverReadySelected);
    setHandoverSkippedCount(selectedIds.length - handoverReadySelected.length);
    setHandoverModalOpen(true);
  };

  const handleTabChange = (nextKey: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextKey === "all") next.delete("tab");
    else next.set("tab", nextKey);
    setSearchParams(next, { replace: true });
  };

  const hasFilter = Boolean(
    searchTerm.trim() || campaignFilter || statusFilter || deadlineFilter
  );

  const handleResetFilters = () => {
    setSearchTerm("");
    setCampaignFilter(undefined);
    setStatusFilter(undefined);
    setDeadlineFilter(undefined);
    setPage(1);
    const next = new URLSearchParams(searchParams);
    next.delete("campaignId");
    next.delete("status");
    next.delete("deadline");
    setSearchParams(next, { replace: true });
  };

  const columns: ColumnsType<VerificationAssignmentItem> = [
    {
      title: "Học sinh & Hồ sơ",
      key: "student",
      render: (_, r) => (
        <div className="min-w-[140px]">
          <div className="font-bold text-[#163B40] text-sm truncate">{r.studentName}</div>
          <div className="text-xs text-[#64748B] truncate mt-0.5">
            <span className="font-mono font-semibold text-[#0F766E]">
              {r.applicationCode || "—"}
            </span>
            {r.schoolName ? ` • ${r.schoolName}` : ""}
            {r.gradeLevel ? ` (${formatGradeLevelVN(r.gradeLevel)})` : ""}
          </div>
        </div>
      ),
    },
    {
      title: "Chiến dịch & Địa phương",
      key: "campaignLocation",
      render: (_, r) => (
        <div className="min-w-[140px]">
          <div className="text-xs font-semibold text-[#0F766E] line-clamp-1" title={r.campaignTitle}>
            {r.campaignTitle || "—"}
          </div>
          <div className="text-xs text-[#64748B] truncate mt-0.5">
            {[r.residenceWardName, r.residenceProvinceName].filter(Boolean).join(", ") || "—"}
          </div>
        </div>
      ),
    },
    {
      title: "Hạn thẩm định",
      key: "deadlineAt",
      width: 115,
      render: (_, r) => {
        const overdue = isDossierOverdue(r);
        if (!r.deadlineAt) {
          return <span className="text-xs text-[#64748B]">Chưa đặt hạn</span>;
        }
        const diff = dayjs(r.deadlineAt).startOf("day").diff(dayjs().startOf("day"), "day");
        return (
          <div className="flex flex-col gap-0.5 whitespace-nowrap">
            <span className={`text-xs font-semibold ${overdue ? "text-[#DC2626]" : "text-[#163B40]"}`}>
              {dayjs(r.deadlineAt).format("DD/MM/YYYY")}
            </span>
            {overdue ? (
              <span className="text-[11px] font-semibold text-[#DC2626]">Quá hạn</span>
            ) : diff <= 3 ? (
              <span className="text-[11px] font-semibold text-[#D97706]">
                {diff === 0 ? "Hôm nay" : `Còn ${diff} ngày`}
              </span>
            ) : null}
          </div>
        );
      },
    },
    ...(isManager
      ? [
          {
            title: "Phụ trách",
            key: "assignedStaff",
            width: 145,
            render: (_: unknown, r: VerificationAssignmentItem) =>
              r.assignedStaff ? (
                <AdminStatusBadge label={r.assignedStaff.fullName} type="info" />
              ) : (
                <span className="text-xs text-[#64748B] whitespace-nowrap">Quản lý trực tiếp</span>
              ),
          },
        ]
      : []),
    {
      title: "Trạng thái & Kết quả",
      key: "status",
      width: 175,
      render: (_, r) => {
        const badge = getAssignmentWorkflowBadge(r);
        const conclusion = r.approvedConclusion || r.proposedConclusion;
        const showSummary =
          (r.verificationStatus === "MANAGER_APPROVED" ||
            r.verificationStatus === "READY_FOR_REVIEW") &&
          conclusion;

        return (
          <div className="flex flex-col items-start gap-1">
            <AdminStatusBadge label={badge.label} type={badge.type} pulse={badge.pulse} />
            {showSummary && (
              <span className="text-[11px] text-[#64748B] font-medium whitespace-nowrap">
                {CONCLUSION_LABELS[conclusion] || conclusion} · {r.approvedPriorityScore ?? 0}đ
              </span>
            )}
          </div>
        );
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 145,
      align: "right" as const,
      render: (_, r) => {
        const vStatus = r.verificationStatus || "NOT_STARTED";
        const hStatus = r.handoverStatus || "NOT_SUBMITTED";
        const handedOver = isDossierHandedOver(r);
        const isAdminRevision = hStatus === "ADMIN_REVISION_REQUIRED";
        const canReceive =
          (isManager && r.status === "ASSIGNED_TO_ORGANIZATION") ||
          (!isManager && r.status === "ASSIGNED_TO_STAFF");
        const detailPath = `/verifier/applications/${r._id}`;

        // Handed-over dossiers are locked: ONLY allow Chi tiết unless Edunity requests revision
        if (handedOver && !isAdminRevision) {
          return (
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => navigate(detailPath)}
              className="rounded-lg font-semibold"
            >
              Chi tiết
            </Button>
          );
        }

        const reviewItem = r.applicationId ? reviewByAppId.get(String(r.applicationId)) : null;
        const reviewPath =
          reviewItem?.reportId || reviewItem?.id
            ? ROUTES.VERIFIER.REVIEW_DETAIL.replace(
                ":reportId",
                String(reviewItem.reportId || reviewItem.id)
              )
            : null;

        let primaryButton: React.ReactNode = null;
        let showQuickDetailModal = false;

        if (canReceive) {
          showQuickDetailModal = true;
          primaryButton = (
            <Button
              size="small"
              type="primary"
              icon={<CheckOutlined />}
              loading={singleReceiveMutation.isPending}
              onClick={() => singleReceiveMutation.mutate(r._id)}
              className="rounded-lg font-semibold"
            >
              Tiếp nhận
            </Button>
          );
        } else if (
          isManager &&
          (vStatus === "READY_FOR_REVIEW" || vStatus === "MANAGER_REVIEWING")
        ) {
          // Enforce Manager review step for STAFF submissions (never skip straight to send)
          primaryButton = (
            <Button
              size="small"
              type="primary"
              icon={<SafetyCertificateOutlined />}
              onClick={() =>
                reviewPath ? navigate(reviewPath) : handleTabChange("reviews")
              }
              className="rounded-lg font-semibold"
            >
              Kiểm duyệt
            </Button>
          );
        } else if (isManager && vStatus === "MANAGER_APPROVED") {
          primaryButton = (
            <Button
              size="small"
              type="primary"
              icon={<SendOutlined />}
              onClick={() => openSingleHandover(r)}
              className="rounded-lg font-semibold"
            >
              Gửi kết quả
            </Button>
          );
        } else if (vStatus === "REVISION_REQUIRED" || isAdminRevision) {
          const canDirectEdit =
            isAdminRevision || !isManager || !r.assignedStaff;
          if (canDirectEdit) {
            primaryButton = (
              <Button
                size="small"
                type="primary"
                icon={<EditOutlined />}
                onClick={() => navigate(detailPath)}
                className="rounded-lg font-semibold"
              >
                Chỉnh sửa
              </Button>
            );
          }
        } else if (["NOT_STARTED", "IN_PROGRESS", "NEEDS_SUPPLEMENT"].includes(vStatus)) {
          showQuickDetailModal = true;
          primaryButton = (
            <Button
              size="small"
              type="primary"
              icon={<SafetyCertificateOutlined />}
              onClick={() => navigate(detailPath)}
              className="rounded-lg font-semibold"
            >
              Thẩm định
            </Button>
          );
        }

        return (
          <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
            {primaryButton}
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() =>
                showQuickDetailModal ? setDetailAssignmentId(r._id) : navigate(detailPath)
              }
              className="rounded-lg font-semibold"
            >
              Chi tiết
            </Button>
          </div>
        );
      },
    },
  ];

  const mainApplicationsContent = (
    <AdminTableCard>
      <AdminFilterBar
        title="Bộ lọc hồ sơ học bổng"
        gridClassName="md:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_210px_210px_190px_auto]"
        hasFilter={hasFilter}
        onReset={handleResetFilters}
        summary={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Tìm thấy <span className="font-semibold text-[#0F766E]">{filteredItems.length}</span> /{" "}
              <span className="font-semibold text-[#163B40]">{allAssignments.length}</span> hồ sơ
            </span>
          </div>
        }
      >
        <AdminFilterField label="Tìm kiếm">
          <Input
            prefix={<SearchOutlined className="text-[#64748B]" />}
            placeholder="Mã hồ sơ, họ tên học sinh, trường..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            allowClear
          />
        </AdminFilterField>

        <AdminFilterField label="Chiến dịch">
          <Select
            allowClear
            placeholder="Tất cả chiến dịch"
            value={campaignFilter}
            onChange={(val) => {
              setCampaignFilter(val);
              setPage(1);
            }}
            options={campaignOptions.map((c) => ({ value: c.id, label: c.title }))}
          />
        </AdminFilterField>

        <AdminFilterField label="Trạng thái">
          <Select
            allowClear
            placeholder="Tất cả trạng thái"
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              setPage(1);
            }}
            options={STATUS_FILTER_OPTIONS}
          />
        </AdminFilterField>

        <AdminFilterField label="Hạn thẩm định">
          <Select
            allowClear
            placeholder="Tất cả thời hạn"
            value={deadlineFilter}
            onChange={(val) => {
              setDeadlineFilter(val);
              setPage(1);
            }}
            options={DEADLINE_FILTER_OPTIONS}
          />
        </AdminFilterField>
      </AdminFilterBar>

      {/* Contextual Bulk Action Strip */}
      {selectedIds.length > 0 && (
        <div className="px-4 sm:px-5 py-3 bg-[#E5F5F1] border-b border-[#D6E5E2] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-bold text-[#163B40]">
            Đã chọn <span className="text-[#0F766E]">{selectedIds.length}</span> hồ sơ
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {receivableSelectedIds.length > 0 && (
              <Button
                type="primary"
                size="small"
                icon={<CheckOutlined />}
                loading={bulkReceiveMutation.isPending}
                onClick={() => bulkReceiveMutation.mutate(receivableSelectedIds)}
                className="rounded-lg font-semibold"
              >
                Tiếp nhận ({receivableSelectedIds.length})
              </Button>
            )}

            {isManager && (
              <Tooltip
                title={
                  assignableSelectedIds.length === 0
                    ? "Các hồ sơ đã duyệt hoặc đã bàn giao không thể phân công lại"
                    : "Giao nhân sự phụ trách các hồ sơ đã chọn"
                }
              >
                <Button
                  size="small"
                  icon={<UserAddOutlined />}
                  disabled={assignableSelectedIds.length === 0}
                  onClick={() => setStaffModalOpen(true)}
                  className="rounded-lg font-semibold"
                >
                  Phân công nhân sự ({assignableSelectedIds.length})
                </Button>
              </Tooltip>
            )}

            {isManager && (
              <Tooltip
                title={
                  handoverReadySelected.length === 0
                    ? "Chọn các hồ sơ có trạng thái Đã thẩm định (chưa gửi Edunity) để bàn giao hàng loạt"
                    : "Chốt và gửi các hồ sơ đã thẩm định về Edunity"
                }
              >
                <Button
                  type="primary"
                  size="small"
                  icon={<SendOutlined />}
                  disabled={handoverReadySelected.length === 0}
                  onClick={openBulkHandover}
                  className="rounded-lg font-semibold"
                >
                  Bàn giao hàng loạt ({handoverReadySelected.length})
                </Button>
              </Tooltip>
            )}

            <Button
              size="small"
              type="text"
              onClick={() => setSelectedIds([])}
              className="text-xs text-[#64748B]"
            >
              Bỏ chọn
            </Button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <Table<VerificationAssignmentItem>
          loading={assignmentsQuery.isLoading}
          dataSource={filteredItems}
          rowKey="_id"
          columns={columns}
          scroll={{ x: 960 }}
          pagination={{
            current: page,
            pageSize,
            total: filteredItems.length,
            showSizeChanger: true,
            showTotal: (t) => `Tổng số ${t} hồ sơ`,
            onChange: (p, l) => {
              setPage(p);
              setPageSize(l);
            },
          }}
          rowSelection={{
            selectedRowKeys: selectedIds,
            onChange: (keys) => setSelectedIds(keys as string[]),
          }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  hasFilter
                    ? "Không tìm thấy hồ sơ nào phù hợp với bộ lọc hiện tại."
                    : "Chưa có hồ sơ học bổng nào được phân công."
                }
              />
            ),
          }}
        />
      </div>
    </AdminTableCard>
  );

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        icon={<ProfileOutlined />}
        title="Hồ sơ học bổng"
        crumb="Hồ sơ học bổng"
        description={
          isManager
            ? "Quản lý toàn bộ hồ sơ được giao, phân công chuyên viên, kiểm duyệt kết quả và bàn giao về Edunity."
            : "Tiếp nhận, xác minh thực tế, lập biên bản và gửi kết quả cho Trưởng nhóm kiểm duyệt."
        }
        extra={
          <Button
            icon={<ReloadOutlined spin={assignmentsQuery.isFetching} />}
            onClick={invalidateAll}
            className="rounded-xl"
          >
            Làm mới
          </Button>
        }
      />

      {assignmentsQuery.isError && !isSuspended && (
        <Alert
          type="error"
          showIcon
          className="rounded-2xl"
          title="Không thể tải danh sách hồ sơ học bổng"
        />
      )}

      {isManager ? (
        <Tabs
          activeKey={activeTab}
          onChange={handleTabChange}
          size="large"
          items={[
            {
              key: "all",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <ProfileOutlined />
                  <span>Danh sách hồ sơ ({tabCounts.all})</span>
                </span>
              ),
              children: mainApplicationsContent,
            },
            {
              key: "reviews",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <SafetyCertificateOutlined />
                  <span>Kiểm duyệt (Chuyên viên)</span>
                  {tabCounts.reviews > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#FEF3C7] text-[#B45309]">
                      {tabCounts.reviews}
                    </span>
                  )}
                </span>
              ),
              children: <VerifierReviewsTab campaignId={campaignFilter} />,
            },
            {
              key: "handover",
              label: (
                <span className="inline-flex items-center gap-2 font-semibold">
                  <AuditOutlined />
                  <span>Bàn giao Edunity</span>
                  {tabCounts.handover > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#CCFBF1] text-[#0F766E]">
                      {tabCounts.handover}
                    </span>
                  )}
                </span>
              ),
              children: (
                <VerifierHandoverTab
                  campaigns={campaignOptions}
                  initialCampaignId={campaignFilter}
                  readyCountByCampaign={readyCountByCampaign}
                />
              ),
            },
          ]}
        />
      ) : (
        mainApplicationsContent
      )}

      <StaffAssignmentModal
        open={staffModalOpen}
        onClose={() => setStaffModalOpen(false)}
        selectedAssignmentIds={assignableSelectedIds}
        onSuccess={() => {
          setSelectedIds([]);
          invalidateAll();
        }}
      />

      <AssignmentDetailModal
        open={Boolean(detailAssignmentId)}
        onClose={() => setDetailAssignmentId(null)}
        assignmentId={detailAssignmentId}
        onSuccess={invalidateAll}
      />

      <HandoverConfirmModal
        open={handoverModalOpen}
        onCancel={() => setHandoverModalOpen(false)}
        targets={handoverTargets}
        skippedCount={handoverSkippedCount}
        loading={bulkHandoverMutation.isPending}
        onConfirm={(submissionNote) =>
          bulkHandoverMutation.mutate({ targets: handoverTargets, submissionNote })
        }
      />
    </div>
  );
}
