import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Empty, Skeleton, Table, App as AntdApp } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  FolderOpenOutlined,
  ProfileOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import {
  assignmentKeys,
  verificationAssignmentService,
} from "../../services/verificationAssignment.service";
import {
  verificationReviewKeys,
  verificationReviewService,
} from "../../services/verificationReview.service";
import { AdminKpiCard, AdminStatusBadge, AdminTableCard } from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";
import { useAllVerifierAssignments } from "./hooks/useAllVerifierAssignments";
import {
  formatGradeLevelVN,
  type VerificationAssignmentItem,
} from "../../types/verificationAssignment";
import { ROUTES } from "../../routes/routePaths";
import {
  getAssignmentWorkflowBadge,
  isDossierHandedOver,
  isDossierOverdue,
} from "./utils/verifierLabels";

export default function VerifierDashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  const { data: verifierInfo, isLoading: isInfoLoading } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });

  const org = verifierInfo?.organization;
  const member = verifierInfo?.member;
  const user = verifierInfo?.user;
  const isManager = member?.memberRole === "MANAGER";
  const isSuspended = Boolean(verifierInfo?.isOrgSuspended || org?.status === "SUSPENDED");

  const assignmentsQuery = useAllVerifierAssignments(Boolean(verifierInfo && !isSuspended));

  // Fetch Manager review records so "Kiểm duyệt" links directly to report review screen
  const reviewsQuery = useQuery({
    queryKey: verificationReviewKeys.reviews({ page: 1, limit: 100, scope: "dashboard" }),
    queryFn: () => verificationReviewService.getReviews({ page: 1, limit: 100 }),
    enabled: Boolean(isManager && !isSuspended),
  });

  const receiveMutation = useMutation({
    mutationFn: (id: string) => verificationAssignmentService.verifierReceiveAssignment(id),
    onSuccess: () => {
      message.success("Đã tiếp nhận hồ sơ thành công!");
      queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
    },
    onError: (err: any) => {
      message.error(err?.message || "Tiếp nhận hồ sơ thất bại");
    },
  });

  const reviewByAppId = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of reviewsQuery.data?.items || []) {
      if (item.applicationId && (item.reportId || item.id)) {
        map.set(String(item.applicationId), String(item.reportId || item.id));
      }
    }
    return map;
  }, [reviewsQuery.data]);

  const stats = useMemo(() => {
    const items = assignmentsQuery.data || [];
    let pendingCount = 0;
    let unreceivedCount = 0;
    let inVerificationCount = 0;
    let readyForReviewCount = 0;
    let needsSupplementCount = 0;
    let approvedCount = 0;
    let approvedWaitingHandover = 0;
    let handedOverCount = 0;
    let acceptedCount = 0;
    let overdueCount = 0;

    for (const item of items) {
      const vStatus = item.verificationStatus || "NOT_STARTED";
      const hStatus = item.handoverStatus || "NOT_SUBMITTED";
      const handedOver = isDossierHandedOver(item);
      const adminRevReq = hStatus === "ADMIN_REVISION_REQUIRED";

      if (handedOver && !adminRevReq) {
        handedOverCount += 1;
        if (hStatus === "ADMIN_ACCEPTED") acceptedCount += 1;
      }

      if (vStatus === "MANAGER_APPROVED" && !adminRevReq) {
        approvedCount += 1;
        if (!handedOver) approvedWaitingHandover += 1;
      } else if (
        adminRevReq ||
        ["IN_PROGRESS", "NEEDS_SUPPLEMENT", "READY_FOR_REVIEW", "MANAGER_REVIEWING", "REVISION_REQUIRED"].includes(
          vStatus
        )
      ) {
        inVerificationCount += 1;
        if (vStatus === "READY_FOR_REVIEW" || vStatus === "MANAGER_REVIEWING") {
          readyForReviewCount += 1;
        } else if (vStatus === "NEEDS_SUPPLEMENT") {
          needsSupplementCount += 1;
        }
      } else {
        pendingCount += 1;
        if (
          (isManager && item.status === "ASSIGNED_TO_ORGANIZATION") ||
          (!isManager && item.status === "ASSIGNED_TO_STAFF")
        ) {
          unreceivedCount += 1;
        }
      }

      if (isDossierOverdue(item)) {
        overdueCount += 1;
      }
    }

    return {
      total: items.length,
      pendingCount,
      unreceivedCount,
      inVerificationCount,
      readyForReviewCount,
      needsSupplementCount,
      approvedCount,
      approvedWaitingHandover,
      handedOverCount,
      acceptedCount,
      overdueCount,
    };
  }, [assignmentsQuery.data, isManager]);

  // Actionable dossiers sorted by urgency: overdue first, then nearest deadline ascending
  const urgentDossiers = useMemo(() => {
    const items = assignmentsQuery.data || [];
    return items
      .filter((item) => !isDossierHandedOver(item) || item.handoverStatus === "ADMIN_REVISION_REQUIRED")
      .sort((a, b) => {
        const overdueA = isDossierOverdue(a) ? 0 : 1;
        const overdueB = isDossierOverdue(b) ? 0 : 1;
        if (overdueA !== overdueB) return overdueA - overdueB;

        const timeA = a.deadlineAt ? new Date(a.deadlineAt).getTime() : Number.MAX_SAFE_INTEGER;
        const timeB = b.deadlineAt ? new Date(b.deadlineAt).getTime() : Number.MAX_SAFE_INTEGER;
        if (timeA !== timeB) return timeA - timeB;

        return new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime();
      })
      .slice(0, 10);
  }, [assignmentsQuery.data]);

  const handleRefresh = () => {
    assignmentsQuery.refetch();
    if (isManager) reviewsQuery.refetch();
  };

  if (isInfoLoading) {
    return (
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-6">
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    );
  }

  const displayName = user?.verifierProfile?.fullName || user?.email || "Cán bộ xác minh";

  const columns: ColumnsType<VerificationAssignmentItem> = [
    {
      title: "Học sinh & Hồ sơ",
      key: "student",
      render: (_, r) => (
        <div className="min-w-[175px]">
          <div className="font-bold text-[#163B40] text-sm truncate">{r.studentName}</div>
          <div className="text-xs text-[#64748B] truncate mt-0.5">
            <span className="font-mono text-[#0F766E] font-semibold">{r.applicationCode || "—"}</span>
            {r.schoolName ? ` • ${r.schoolName}` : ""}
            {r.gradeLevel ? ` (${formatGradeLevelVN(r.gradeLevel)})` : ""}
          </div>
        </div>
      ),
    },
    {
      title: "Chiến dịch",
      dataIndex: "campaignTitle",
      key: "campaignTitle",
      render: (title: string) => (
        <span className="text-xs font-semibold text-[#163B40] line-clamp-2 min-w-[140px]" title={title}>
          {title || "—"}
        </span>
      ),
    },
    ...(isManager
      ? [
          {
            title: "Phụ trách",
            key: "assignedStaff",
            width: 150,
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
      title: "Hạn thẩm định",
      key: "deadlineAt",
      width: 120,
      render: (_, r) => {
        const overdue = isDossierOverdue(r);
        if (!r.deadlineAt) {
          return <span className="text-xs text-[#64748B]">Chưa đặt hạn</span>;
        }
        const daysLeft = dayjs(r.deadlineAt).startOf("day").diff(dayjs().startOf("day"), "day");
        return (
          <div className="flex flex-col gap-0.5 whitespace-nowrap">
            <span className={`text-xs font-semibold ${overdue ? "text-[#DC2626]" : "text-[#163B40]"}`}>
              {dayjs(r.deadlineAt).format("DD/MM/YYYY")}
            </span>
            {overdue ? (
              <span className="text-[11px] font-semibold text-[#DC2626]">Quá hạn xử lý</span>
            ) : daysLeft <= 3 ? (
              <span className="text-[11px] font-semibold text-[#D97706]">
                {daysLeft === 0 ? "Hết hạn hôm nay" : `Còn ${daysLeft} ngày`}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "Trạng thái",
      key: "status",
      width: 165,
      render: (_, r) => {
        const badge = getAssignmentWorkflowBadge(r);
        return <AdminStatusBadge label={badge.label} type={badge.type} pulse={badge.pulse} />;
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 135,
      align: "right" as const,
      render: (_, r) => {
        const vStatus = r.verificationStatus || "NOT_STARTED";
        const hStatus = r.handoverStatus || "NOT_SUBMITTED";
        const canReceive =
          (isManager && r.status === "ASSIGNED_TO_ORGANIZATION") ||
          (!isManager && r.status === "ASSIGNED_TO_STAFF");
        const isStaffPendingReview =
          isManager && (vStatus === "READY_FOR_REVIEW" || vStatus === "MANAGER_REVIEWING");
        const reportId = r.applicationId ? reviewByAppId.get(String(r.applicationId)) : undefined;

        if (canReceive) {
          return (
            <Button
              size="small"
              type="primary"
              icon={<CheckOutlined />}
              loading={receiveMutation.isPending}
              onClick={() => receiveMutation.mutate(r._id)}
              className="rounded-lg font-semibold"
            >
              Tiếp nhận
            </Button>
          );
        }

        if (isStaffPendingReview) {
          return (
            <Button
              size="small"
              type="primary"
              icon={<SafetyCertificateOutlined />}
              onClick={() =>
                navigate(
                  reportId
                    ? ROUTES.VERIFIER.REVIEW_DETAIL.replace(":reportId", reportId)
                    : `${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?tab=reviews`
                )
              }
              className="rounded-lg font-semibold"
            >
              Kiểm duyệt
            </Button>
          );
        }

        if (vStatus === "MANAGER_APPROVED" && hStatus !== "ADMIN_REVISION_REQUIRED") {
          return (
            <Button
              size="small"
              type="primary"
              icon={<SendOutlined />}
              onClick={() =>
                navigate(
                  isManager
                    ? `${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?tab=handover`
                    : `/verifier/applications/${r._id}`
                )
              }
              className="rounded-lg font-semibold"
            >
              {isManager ? "Gửi kết quả" : "Chi tiết"}
            </Button>
          );
        }

        if (
          vStatus === "REVISION_REQUIRED" ||
          hStatus === "ADMIN_REVISION_REQUIRED"
        ) {
          return (
            <Button
              size="small"
              type="primary"
              icon={<SafetyCertificateOutlined />}
              onClick={() => navigate(`/verifier/applications/${r._id}`)}
              className="rounded-lg font-semibold"
            >
              Chỉnh sửa
            </Button>
          );
        }

        if (["NOT_STARTED", "IN_PROGRESS", "NEEDS_SUPPLEMENT"].includes(vStatus)) {
          return (
            <Button
              size="small"
              type="primary"
              icon={<SafetyCertificateOutlined />}
              onClick={() => navigate(`/verifier/applications/${r._id}`)}
              className="rounded-lg font-semibold"
            >
              Thẩm định
            </Button>
          );
        }

        return (
          <Button
            size="small"
            icon={<EyeOutlined />}
            onClick={() => navigate(`/verifier/applications/${r._id}`)}
            className="rounded-lg font-semibold"
          >
            Chi tiết
          </Button>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        isHome
        icon={<DashboardOutlined />}
        title="Tổng quan xác minh"
        description={
          <>
            Xin chào <span className="font-semibold text-[#163B40]">{displayName}</span> — Theo dõi
            tiến độ tiếp nhận, thẩm định và bàn giao hồ sơ của{" "}
            <span className="font-semibold text-[#0F766E]">{org?.name || "đơn vị"}</span>.
          </>
        }
        extra={
          <>
            <Button
              icon={<ReloadOutlined spin={assignmentsQuery.isFetching} />}
              onClick={handleRefresh}
              className="rounded-xl"
            >
              Làm mới
            </Button>
            <Button
              type="primary"
              icon={<ProfileOutlined />}
              onClick={() => navigate(ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS)}
              className="rounded-xl font-semibold"
            >
              Hồ sơ học bổng
            </Button>
          </>
        }
      />

      {assignmentsQuery.isError && !isSuspended && (
        <Alert
          type="error"
          showIcon
          className="rounded-2xl"
          title="Không thể tải dữ liệu hồ sơ xác minh"
          action={
            <Button size="small" onClick={() => assignmentsQuery.refetch()}>
              Thử lại
            </Button>
          }
        />
      )}

      {/* 6 Core KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <AdminKpiCard
          title="Tổng hồ sơ được giao"
          value={stats.total.toLocaleString("vi-VN")}
          icon={<FolderOpenOutlined />}
          variant="teal"
          detail={isManager ? "Toàn bộ hồ sơ phân công cho đơn vị" : "Hồ sơ bạn trực tiếp phụ trách"}
          onClick={() => navigate(ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS)}
        />
        <AdminKpiCard
          title="Chờ xử lý"
          value={stats.pendingCount.toLocaleString("vi-VN")}
          icon={<ClockCircleOutlined />}
          variant="amber"
          detail={
            stats.unreceivedCount > 0
              ? `${stats.unreceivedCount} hồ sơ chưa tiếp nhận`
              : "Chờ bắt đầu thẩm định"
          }
          onClick={() =>
            navigate(`${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?status=PENDING_PROCESSING`)
          }
        />
        <AdminKpiCard
          title="Đang thẩm định"
          value={stats.inVerificationCount.toLocaleString("vi-VN")}
          icon={<SafetyCertificateOutlined />}
          variant="sky"
          detail={
            isManager && stats.readyForReviewCount > 0
              ? `${stats.readyForReviewCount} hồ sơ chờ kiểm duyệt`
              : stats.needsSupplementCount > 0
              ? `${stats.needsSupplementCount} chờ học sinh bổ sung`
              : "Đang kiểm tra và đối chiếu"
          }
          onClick={() =>
            navigate(`${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?status=IN_REVIEW_FLOW`)
          }
        />
        <AdminKpiCard
          title="Đã thẩm định"
          value={stats.approvedCount.toLocaleString("vi-VN")}
          icon={<CheckCircleOutlined />}
          variant="mint"
          detail={
            stats.approvedWaitingHandover > 0
              ? `${stats.approvedWaitingHandover} hồ sơ sẵn sàng gửi Edunity`
              : "Đã chốt kết quả cấp đơn vị"
          }
          onClick={() =>
            navigate(`${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?status=MANAGER_APPROVED`)
          }
        />
        <AdminKpiCard
          title="Đã gửi Edunity"
          value={stats.handedOverCount.toLocaleString("vi-VN")}
          icon={<SendOutlined />}
          variant="sky"
          detail={
            stats.acceptedCount > 0
              ? `${stats.acceptedCount} hồ sơ Edunity đã nghiệm thu`
              : "Đã bàn giao về Edunity"
          }
          onClick={() =>
            navigate(`${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?status=HANDED_OVER`)
          }
        />
        <AdminKpiCard
          title="Hồ sơ quá hạn"
          value={stats.overdueCount.toLocaleString("vi-VN")}
          icon={<ExclamationCircleOutlined />}
          variant="rose"
          detail={stats.overdueCount > 0 ? "Cần ưu tiên xử lý gấp" : "Không có hồ sơ trễ hạn"}
          onClick={() =>
            navigate(`${ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}?deadline=OVERDUE`)
          }
        />
      </div>

      {/* Urgent / Actionable Dossiers Table */}
      <AdminTableCard>
        <div className="p-4 sm:p-5 bg-[#F0F8F6] border-b border-[#D6E5E2] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="font-bold text-[#163B40] text-sm sm:text-base">
              Hồ sơ cần xử lý & Hạn thẩm định gần nhất
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#0F766E] border border-[#99F6E4] text-xs font-bold">
              {urgentDossiers.length} hồ sơ
            </span>
          </div>
          <Link
            to={ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] hover:text-[#0B746C]"
          >
            <span>Xem tất cả hồ sơ</span>
            <ArrowRightOutlined className="text-[10px]" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <Table<VerificationAssignmentItem>
            rowKey="_id"
            columns={columns}
            dataSource={urgentDossiers}
            loading={assignmentsQuery.isLoading}
            pagination={false}
            scroll={{ x: 880 }}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    stats.total > 0
                      ? "Tất cả hồ sơ hiện tại đã hoàn tất thẩm định và bàn giao về Edunity."
                      : "Hiện chưa có hồ sơ nào được phân công cần xử lý."
                  }
                >
                  {stats.total > 0 && (
                    <Button
                      size="small"
                      onClick={() => navigate(ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS)}
                      className="rounded-lg"
                    >
                      Xem tất cả hồ sơ ({stats.total})
                    </Button>
                  )}
                </Empty>
              ),
            }}
          />
        </div>
      </AdminTableCard>
    </div>
  );
}
