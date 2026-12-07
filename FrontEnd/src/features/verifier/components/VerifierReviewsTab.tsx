import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button, Empty, Input, Select, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import {
  verificationReviewService,
  verificationReviewKeys,
} from "../../../services/verificationReview.service";
import {
  AdminFilterBar,
  AdminFilterField,
  AdminKpiCard,
  AdminStatusBadge,
  AdminTableCard,
} from "../../../components/admin";
import { ROUTES } from "../../../routes/routePaths";
import type { VerificationStatus } from "../../../types/dossierVerification";
import {
  CONCLUSION_BADGE_MAP,
  VERIFICATION_STATUS_BADGE_MAP,
} from "../utils/verifierLabels";

interface VerifierReviewsTabProps {
  campaignId?: string;
}

export default function VerifierReviewsTab({ campaignId }: VerifierReviewsTabProps) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [statusFilter, setStatusFilter] = useState<string | undefined>("READY_FOR_REVIEW");
  const [conclusionFilter, setConclusionFilter] = useState<string | undefined>(undefined);
  const [searchTerm, setSearchTerm] = useState("");

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: verificationReviewKeys.reviews({
      page,
      limit,
      campaignId: campaignId || undefined,
      status: statusFilter || undefined,
      conclusion: conclusionFilter || undefined,
    }),
    queryFn: () =>
      verificationReviewService.getReviews({
        page,
        limit,
        campaignId: campaignId || undefined,
        status: statusFilter || undefined,
        conclusion: conclusionFilter || undefined,
      }),
  });

  // Unfiltered summary query so the 3 review queue KPIs always reflect actual org totals
  const summaryListQuery = useQuery({
    queryKey: verificationReviewKeys.reviews({ scope: "tab-counts", campaignId: campaignId || undefined }),
    queryFn: () =>
      verificationReviewService.getReviews({
        page: 1,
        limit: 100,
        campaignId: campaignId || undefined,
      }),
  });

  const counts = useMemo(() => {
    const list = summaryListQuery.data?.items || [];
    return {
      ready: list.filter(
        (i) => i.verificationStatus === "READY_FOR_REVIEW" || i.verificationStatus === "MANAGER_REVIEWING"
      ).length,
      revision: list.filter((i) => i.verificationStatus === "REVISION_REQUIRED").length,
      approved: list.filter((i) => i.verificationStatus === "MANAGER_APPROVED").length,
    };
  }, [summaryListQuery.data]);

  const items = useMemo(() => data?.items || [], [data?.items]);
  const filteredItems = useMemo(() => {
    if (!searchTerm.trim()) return items;
    const kw = searchTerm.trim().toLowerCase();
    return items.filter(
      (it) =>
        it.applicationCode?.toLowerCase().includes(kw) ||
        it.studentName?.toLowerCase().includes(kw) ||
        it.schoolName?.toLowerCase().includes(kw)
    );
  }, [items, searchTerm]);

  const hasFilter = Boolean(
    searchTerm.trim() || statusFilter !== "READY_FOR_REVIEW" || conclusionFilter
  );

  const handleReset = () => {
    setSearchTerm("");
    setStatusFilter("READY_FOR_REVIEW");
    setConclusionFilter(undefined);
    setPage(1);
  };

  const columns: ColumnsType<any> = [
    {
      title: "Học sinh & Hồ sơ",
      key: "student",
      width: 245,
      render: (_, record) => (
        <div className="min-w-0">
          <div className="font-bold text-[#163B40] text-sm truncate">
            {record.studentName || "Chưa cập nhật"}
          </div>
          <div className="text-xs text-[#64748B] truncate mt-0.5">
            <span className="font-mono text-[#0F766E] font-semibold">
              {record.applicationCode || "—"}
            </span>
            {record.schoolName ? ` • ${record.schoolName}` : ""}
          </div>
        </div>
      ),
    },
    {
      title: "Địa phương",
      key: "location",
      width: 180,
      render: (_, record) => (
        <span className="text-xs text-[#64748B]">
          {[record.wardName, record.provinceName].filter(Boolean).join(", ") || "—"}
        </span>
      ),
    },
    {
      title: "Cán bộ thực hiện",
      dataIndex: "assignedStaffName",
      key: "assignedStaffName",
      width: 190,
      render: (staff: string, record: any) => (
        <div className="flex flex-col items-start gap-1">
          <span className="text-sm font-medium text-[#163B40]">{staff || "Chưa giao"}</span>
          {record.isSelfReviewed && (
            <AdminStatusBadge label="Trưởng nhóm tự xác minh" type="teal" />
          )}
        </div>
      ),
    },
    {
      title: "Kết luận đề xuất",
      key: "proposedConclusion",
      width: 190,
      render: (_, record) => {
        const cBadge = record.proposedConclusion
          ? CONCLUSION_BADGE_MAP[record.proposedConclusion]
          : null;
        return (
          <div className="flex flex-col items-start gap-1">
            {cBadge ? (
              <AdminStatusBadge label={cBadge.label} type={cBadge.type} />
            ) : (
              <AdminStatusBadge label="Chưa kết luận" type="neutral" />
            )}
            <span className="text-xs text-[#0F766E] font-bold">
              {record.proposedTotalScore ?? 0} điểm ưu tiên · Bản v{record.revision || 1}
            </span>
          </div>
        );
      },
    },
    {
      title: "Trạng thái kiểm duyệt",
      dataIndex: "verificationStatus",
      key: "verificationStatus",
      width: 165,
      render: (st: VerificationStatus) => {
        const badge = VERIFICATION_STATUS_BADGE_MAP[st] || {
          label: "Đang xử lý",
          type: "neutral" as const,
        };
        return <AdminStatusBadge label={badge.label} type={badge.type} pulse={badge.pulse} />;
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 140,
      align: "right" as const,
      render: (_: any, record: any) => {
        const isPending =
          record.verificationStatus === "READY_FOR_REVIEW" ||
          record.verificationStatus === "MANAGER_REVIEWING";
        const detailUrl = ROUTES.VERIFIER.REVIEW_DETAIL.replace(
          ":reportId",
          String(record.reportId || record.id)
        );
        return (
          <Link to={detailUrl}>
            <Button
              type={isPending ? "primary" : "default"}
              size="small"
              icon={<SafetyCertificateOutlined />}
              className="rounded-lg font-semibold"
            >
              {isPending ? "Kiểm duyệt" : "Chi tiết"}
            </Button>
          </Link>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <AdminKpiCard
          title="Chờ kiểm duyệt"
          value={counts.ready.toLocaleString("vi-VN")}
          icon={<ClockCircleOutlined />}
          variant="teal"
          detail="Hồ sơ chuyên viên đã hoàn thành"
          onClick={() => {
            setStatusFilter("READY_FOR_REVIEW");
            setPage(1);
          }}
        />
        <AdminKpiCard
          title="Yêu cầu chỉnh sửa"
          value={counts.revision.toLocaleString("vi-VN")}
          icon={<ExclamationCircleOutlined />}
          variant="rose"
          detail="Đã trả lại chuyên viên bổ sung"
          onClick={() => {
            setStatusFilter("REVISION_REQUIRED");
            setPage(1);
          }}
        />
        <AdminKpiCard
          title="Đã phê duyệt"
          value={counts.approved.toLocaleString("vi-VN")}
          icon={<CheckCircleOutlined />}
          variant="mint"
          detail="Sẵn sàng bàn giao về Edunity"
          onClick={() => {
            setStatusFilter("MANAGER_APPROVED");
            setPage(1);
          }}
        />
      </div>

      <AdminTableCard>
        <AdminFilterBar
          title="Bộ lọc kiểm duyệt kết quả"
          gridClassName="md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_220px_220px_auto]"
          hasFilter={hasFilter}
          onReset={handleReset}
          summary={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Hiển thị <span className="font-semibold text-[#0F766E]">{filteredItems.length}</span> /{" "}
                <span className="font-semibold text-[#163B40]">{data?.total ?? 0}</span> hồ sơ
              </span>
              <Button
                size="small"
                icon={<ReloadOutlined spin={isFetching} />}
                onClick={() => {
                  refetch();
                  summaryListQuery.refetch();
                }}
                className="rounded-lg"
              >
                Làm mới
              </Button>
            </div>
          }
        >
          <AdminFilterField label="Tìm kiếm">
            <Input
              prefix={<SearchOutlined className="text-[#64748B]" />}
              placeholder="Mã hồ sơ, tên học sinh, trường học..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              allowClear
            />
          </AdminFilterField>
          <AdminFilterField label="Trạng thái kiểm duyệt">
            <Select
              allowClear
              placeholder="Tất cả trạng thái"
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              options={[
                { value: "READY_FOR_REVIEW", label: "Chờ kiểm duyệt" },
                { value: "REVISION_REQUIRED", label: "Yêu cầu chỉnh sửa" },
                { value: "MANAGER_APPROVED", label: "Đã duyệt kết quả" },
              ]}
            />
          </AdminFilterField>
          <AdminFilterField label="Kết luận đề xuất">
            <Select
              allowClear
              placeholder="Tất cả kết luận"
              value={conclusionFilter}
              onChange={(v) => {
                setConclusionFilter(v);
                setPage(1);
              }}
              options={[
                { value: "ELIGIBLE", label: "Đủ điều kiện" },
                { value: "INELIGIBLE", label: "Không đủ điều kiện" },
                { value: "UNABLE_TO_VERIFY", label: "Chưa đủ căn cứ" },
              ]}
            />
          </AdminFilterField>
        </AdminFilterBar>

        <div className="overflow-x-auto">
          <Table
            columns={columns}
            dataSource={filteredItems}
            rowKey={(r) => r.reportId || r.id}
            loading={isLoading}
            scroll={{ x: "max-content" }}
            pagination={{
              current: page,
              pageSize: limit,
              total: data?.total || 0,
              showSizeChanger: true,
              showTotal: (t) => `Tổng số ${t} hồ sơ`,
              onChange: (p, l) => {
                setPage(p);
                setLimit(l);
              },
            }}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="Không có hồ sơ nào trong hàng đợi kiểm duyệt"
                />
              ),
            }}
          />
        </div>
      </AdminTableCard>
    </div>
  );
}
