import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Table,
  Tag,
  Button,
  Select,
  Input,
  Space,
  Badge,
  Tooltip,
  App,
  Skeleton,
  Popconfirm,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  BankOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  EyeOutlined,
  CheckCircleOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  TeamOutlined,
  FileDoneOutlined,
  ClockCircleOutlined,
  StopOutlined,
} from "@ant-design/icons";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../../services/verificationOrganization.service";
import type {
  VerificationOrganization,
  VerificationOrgStatus,
  VerificationOrgType,
} from "../../../types/verificationOrganization";
import {
  VERIFICATION_ORG_STATUS_CONFIG,
  VERIFICATION_ORG_TYPE_LABELS,
} from "../../../types/verificationOrganization";
import {
  AdminPageHero,
  AdminFilterBar,
  AdminFilterField,
  AdminTableCard,
  AdminKpiCard,
} from "../../../components/admin";
import CreateVerificationOrganizationModal from "./CreateVerificationOrganizationModal";

const { Option } = Select;

export default function VerificationOrganizationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [search, setSearch] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [typeFilter, setTypeFilter] = useState<VerificationOrgType | "">("");
  const [provinceFilter, setProvinceFilter] = useState<string>("");

  const [createModalOpen, setCreateModalOpen] = useState(false);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: verificationOrgKeys.list({
      search,
      status: statusFilter,
      type: typeFilter,
      provinceCode: provinceFilter,
      page,
      limit: pageSize,
    }),
    queryFn: () =>
      verificationOrganizationService.listOrganizations({
        search,
        status: statusFilter,
        type: typeFilter,
        provinceCode: provinceFilter,
        page,
        limit: pageSize,
      }),
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) => verificationOrganizationService.activateOrganization(id),
    onSuccess: (org) => {
      message.success(`Đã kích hoạt tổ chức "${org.name}"!`);
      queryClient.invalidateQueries({ queryKey: verificationOrgKeys.all });
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể kích hoạt tổ chức");
    },
  });

  const suspendMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      verificationOrganizationService.suspendOrganization(id, reason),
    onSuccess: (org) => {
      message.warning(`Đã tạm đình chỉ tổ chức "${org.name}"!`);
      queryClient.invalidateQueries({ queryKey: verificationOrgKeys.all });
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể tạm đình chỉ tổ chức");
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      verificationOrganizationService.reactivateOrganization(id, reason),
    onSuccess: (org) => {
      message.success(`Đã mở lại hoạt động cho tổ chức "${org.name}"!`);
      queryClient.invalidateQueries({ queryKey: verificationOrgKeys.all });
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể mở lại tổ chức");
    },
  });

  const columns: ColumnsType<VerificationOrganization> = [
    {
      title: "Tên đối tác",
      key: "name",
      width: 280,
      render: (_, record) => (
        <div className="min-w-0">
          <Link
            to={`/admin/verification-organizations/${record._id}`}
            className="font-semibold text-[#163B40] hover:text-[#0D9488] block text-sm leading-snug"
          >
            {record.name}
          </Link>
          <span className="text-xs text-[#0F766E] block mt-0.5">
            {VERIFICATION_ORG_TYPE_LABELS[record.type] || record.type}
          </span>
        </div>
      ),
    },
    {
      title: "Người phụ trách",
      key: "representative",
      width: 210,
      render: (_, record) => (
        <div className="text-xs space-y-0.5">
          <div className="font-medium text-slate-800">
            {record.representative?.fullName || "Chưa cập nhật"}
          </div>
          {(record.representative?.phone || record.representative?.email || record.email) && (
            <div className="text-slate-500 truncate max-w-[195px]">
              {record.representative?.phone || record.representative?.email || record.email}
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Quản lý (MANAGER)",
      key: "members",
      width: 155,
      render: (_, record) => {
        const stats = record.memberStats || { activeMembers: 0, managers: 0, staff: 0, invited: 0 };
        return (
          <div className="text-xs space-y-0.5 whitespace-nowrap">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <TeamOutlined className="text-[#0D9488]" />
              <span>{stats.managers > 0 ? `${stats.managers} MANAGER` : "Chưa có MANAGER"}</span>
            </div>
            {stats.managers > 1 && (
              <div className="text-[11px] text-amber-600 font-semibold">
                Cần rà soát ({stats.managers} MANAGER)
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Hồ sơ được giao",
      key: "assignments",
      width: 195,
      render: (_, record) => {
        const aStats = record.assignmentStats || {
          totalAssigned: 0,
          activeAssigned: 0,
          completedAssigned: 0,
        };
        return (
          <div className="text-xs space-y-0.5 whitespace-nowrap">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <FileDoneOutlined className="text-[#0D9488]" />
              <span>{aStats.totalAssigned} hồ sơ</span>
            </div>
            <div className="text-[11px] text-slate-500">
              {aStats.completedAssigned} hoàn thành · {aStats.activeAssigned} đang xử lý
            </div>
          </div>
        );
      },
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      width: 155,
      render: (status: VerificationOrgStatus) => {
        const cfg = VERIFICATION_ORG_STATUS_CONFIG[status] || {
          label: status,
          color: "default",
          badgeStatus: "default",
        };
        return (
          <Tag
            color={cfg.color}
            className="m-0 font-medium text-xs rounded-full px-2.5 py-0.5 whitespace-nowrap inline-flex items-center gap-1.5"
          >
            <Badge status={cfg.badgeStatus} />
            <span>{cfg.label}</span>
          </Tag>
        );
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 115,
      align: "center",
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Xem chi tiết">
            <Button
              type="text"
              size="small"
              icon={<EyeOutlined />}
              onClick={() => navigate(`/admin/verification-organizations/${record._id}`)}
            />
          </Tooltip>

          {record.status === "PENDING_VERIFICATION" && (
            <Tooltip title="Kích hoạt đơn vị">
              <Popconfirm
                title="Kích hoạt đối tác xác minh này?"
                description="Đơn vị sẽ bắt đầu có thể tiếp nhận và xử lý hồ sơ."
                onConfirm={() => activateMutation.mutate(record._id)}
                okText="Kích hoạt"
                cancelText="Hủy"
              >
                <Button
                  type="text"
                  size="small"
                  className="text-emerald-600 hover:text-emerald-700"
                  icon={<CheckCircleOutlined />}
                  loading={activateMutation.isPending}
                />
              </Popconfirm>
            </Tooltip>
          )}

          {record.status === "ACTIVE" && (
            <Tooltip title="Tạm đình chỉ">
              <Popconfirm
                title="Tạm đình chỉ đối tác xác minh?"
                description="Tất cả thành viên của đơn vị sẽ bị khóa thao tác trên hệ thống Verifier."
                onConfirm={() =>
                  suspendMutation.mutate({ id: record._id, reason: "Admin tạm đình chỉ rà soát hoạt động" })
                }
                okText="Đình chỉ"
                okButtonProps={{ danger: true }}
                cancelText="Hủy"
              >
                <Button
                  type="text"
                  size="small"
                  className="text-amber-600 hover:text-amber-700"
                  icon={<PauseCircleOutlined />}
                  loading={suspendMutation.isPending}
                />
              </Popconfirm>
            </Tooltip>
          )}

          {record.status === "SUSPENDED" && (
            <Tooltip title="Mở lại hoạt động">
              <Popconfirm
                title="Mở lại hoạt động cho đơn vị?"
                description="Khôi phục quyền truy cập cho nhân sự của tổ chức."
                onConfirm={() => reactivateMutation.mutate({ id: record._id, reason: "Đã rà soát xong" })}
                okText="Mở lại"
                cancelText="Hủy"
              >
                <Button
                  type="text"
                  size="small"
                  className="text-teal-600 hover:text-teal-700"
                  icon={<PlayCircleOutlined />}
                  loading={reactivateMutation.isPending}
                />
              </Popconfirm>
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  const statusCounts = data?.statusCounts || {
    TOTAL: 0,
    ACTIVE: 0,
    PENDING_VERIFICATION: 0,
    DRAFT: 0,
    SUSPENDED: 0,
    INACTIVE: 0,
  };

  return (
    <div className="space-y-6">
      <AdminPageHero
        icon={<BankOutlined className="text-xl" />}
        title="Đối tác xác minh hồ sơ học bổng"
        crumb="Đối tác xác minh"
        description="Quản lý mạng lưới các cơ quan chính quyền địa phương, trường học, hội khuyến học tham gia xác minh độc lập hồ sơ học sinh."
        extra={
          <Space>
            <Button
              icon={<ReloadOutlined spin={isFetching} />}
              onClick={() => refetch()}
              className="rounded-xl"
            >
              Làm mới
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateModalOpen(true)}
              className="bg-[#0D9488] hover:bg-[#0B746C] rounded-xl font-semibold"
            >
              Thêm đối tác mới
            </Button>
          </Space>
        }
      />

      {/* KPI Cards (4 Core Metrics matching Admin Users / Campaigns standard) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <AdminKpiCard
          title="Tổng đối tác"
          value={statusCounts.TOTAL || 0}
          icon={<BankOutlined />}
          variant="teal"
          onClick={() => {
            setStatusFilter("");
            setPage(1);
          }}
        />
        <AdminKpiCard
          title="Đang hoạt động"
          value={statusCounts.ACTIVE || 0}
          icon={<CheckCircleOutlined />}
          variant="mint"
          onClick={() => {
            setStatusFilter("ACTIVE");
            setPage(1);
          }}
        />
        <AdminKpiCard
          title="Chờ xử lý"
          value={(statusCounts.PENDING_VERIFICATION || 0) + (statusCounts.DRAFT || 0)}
          icon={<ClockCircleOutlined />}
          variant="amber"
          onClick={() => {
            setStatusFilter("PENDING_VERIFICATION,DRAFT");
            setPage(1);
          }}
        />
        <AdminKpiCard
          title="Ngừng hoạt động"
          value={(statusCounts.INACTIVE || 0) + (statusCounts.SUSPENDED || 0)}
          icon={<StopOutlined />}
          variant="rose"
          onClick={() => {
            setStatusFilter("INACTIVE,SUSPENDED");
            setPage(1);
          }}
        />
      </div>

      {/* Filter Bar + Table Card */}
      <AdminTableCard>
        <AdminFilterBar
          title="Bộ lọc đối tác"
          gridClassName="md:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_210px_210px_190px_auto]"
          hasFilter={Boolean(search || statusFilter || typeFilter || provinceFilter)}
          onReset={() => {
            setSearch("");
            setStatusFilter("");
            setTypeFilter("");
            setProvinceFilter("");
            setPage(1);
          }}
        >
          <AdminFilterField label="Tìm kiếm đối tác">
            <Input
              placeholder="Tên đối tác, người phụ trách, email..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              prefix={<SearchOutlined className="text-gray-400" />}
              allowClear
            />
          </AdminFilterField>

          <AdminFilterField label="Trạng thái">
            <Select
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
              className="w-full"
              placeholder="Tất cả trạng thái"
            >
              <Option value="">Tất cả trạng thái</Option>
              <Option value="PENDING_VERIFICATION,DRAFT">Chờ xử lý (Chờ xác minh / Nháp)</Option>
              <Option value="INACTIVE,SUSPENDED">Ngừng hoạt động / Tạm đình chỉ</Option>
              {Object.entries(VERIFICATION_ORG_STATUS_CONFIG).map(([k, v]) => (
                <Option key={k} value={k}>
                  {v.label}
                </Option>
              ))}
            </Select>
          </AdminFilterField>

          <AdminFilterField label="Loại hình tổ chức">
            <Select
              value={typeFilter}
              onChange={(val) => {
                setTypeFilter(val);
                setPage(1);
              }}
              className="w-full"
              placeholder="Tất cả loại hình"
            >
              <Option value="">Tất cả loại hình</Option>
              {Object.entries(VERIFICATION_ORG_TYPE_LABELS).map(([k, v]) => (
                <Option key={k} value={k}>
                  {v}
                </Option>
              ))}
            </Select>
          </AdminFilterField>

          <AdminFilterField label="Tỉnh / Thành phố">
            <Input
              placeholder="Mã hoặc tên tỉnh..."
              value={provinceFilter}
              onChange={(e) => {
                setProvinceFilter(e.target.value);
                setPage(1);
              }}
              allowClear
            />
          </AdminFilterField>
        </AdminFilterBar>

        {isLoading ? (
          <div className="p-6">
            <Skeleton active paragraph={{ rows: 6 }} />
          </div>
        ) : (
          <Table
            dataSource={data?.items || []}
            columns={columns}
            rowKey="_id"
            scroll={{ x: 980 }}
            pagination={{
              current: page,
              pageSize,
              total: data?.pagination?.total || 0,
              showSizeChanger: true,
              pageSizeOptions: ["10", "20", "50"],
              onChange: (p, ps) => {
                setPage(p);
                setPageSize(ps);
              },
              showTotal: (total) => `Tổng số ${total} đối tác`,
            }}
          />
        )}
      </AdminTableCard>

      {/* Create Modal */}
      <CreateVerificationOrganizationModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onSuccess={(newId) => {
          setCreateModalOpen(false);
          queryClient.invalidateQueries({ queryKey: verificationOrgKeys.all });
          if (newId) {
            navigate(`/admin/verification-organizations/${newId}`);
          }
        }}
      />
    </div>
  );
}
