import { useQuery } from "@tanstack/react-query";
import { Avatar, Button, Empty, Result, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ReloadOutlined, TeamOutlined, UserOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import type {
  VerificationMemberRole,
  VerificationMemberStatus,
  VerificationOrganizationMemberItem,
} from "../../types/verificationOrganization";
import { AdminStatusBadge, AdminTableCard } from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";
import { MEMBER_STATUS_BADGE_MAP, ROLE_BADGE_MAP } from "./utils/verifierLabels";

export default function VerifierMembersPage() {
  const { data: verifierInfo, isLoading: isInfoLoading } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });

  const isManager = verifierInfo?.member?.memberRole === "MANAGER";
  const isSuspended =
    verifierInfo?.isOrgSuspended || verifierInfo?.organization?.status === "SUSPENDED";

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: verificationOrgKeys.verifierMembers(),
    queryFn: () => verificationOrganizationService.getVerifierMembers(),
    enabled: Boolean(isManager && !isSuspended),
  });

  if (!isInfoLoading && !isManager) {
    return (
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-8 max-w-3xl mx-auto">
        <Result
          status="403"
          title="Không có quyền truy cập"
          subTitle="Theo quy định phân quyền của Edunity, chỉ Người phụ trách nhà trường mới có quyền xem danh sách nhân sự đơn vị."
        />
      </div>
    );
  }

  const columns: ColumnsType<VerificationOrganizationMemberItem> = [
    {
      title: "Họ và tên",
      key: "fullName",
      width: 280,
      render: (_, r) => {
        const displayName = r.fullName || "Chưa cập nhật tên";
        return (
          <div className="flex items-center gap-3 min-w-0">
            <Avatar
              size={38}
              src={r.avatarUrl}
              icon={!r.avatarUrl && <UserOutlined />}
              className="border border-[#D6E5E2] bg-[#CCFBF1] text-[#0F766E] shrink-0 font-bold"
            >
              {displayName.charAt(0).toUpperCase()}
            </Avatar>
            <div className="min-w-0">
              <div className="font-bold text-[#163B40] text-sm truncate">{displayName}</div>
              <div className="text-xs text-[#64748B] truncate">{r.email}</div>
            </div>
          </div>
        );
      },
    },
    {
      title: "Chức vụ",
      dataIndex: "position",
      key: "position",
      width: 210,
      render: (pos: string | null) =>
        pos ? (
          <span className="text-sm font-medium text-[#163B40]">{pos}</span>
        ) : (
          <span className="text-xs text-[#64748B]">Cán bộ xác minh</span>
        ),
    },
    {
      title: "Vai trò",
      dataIndex: "memberRole",
      key: "memberRole",
      width: 195,
      render: (role: VerificationMemberRole) => {
        const badge = ROLE_BADGE_MAP[role] || {
          label: "Chuyên viên xác minh",
          type: "neutral" as const,
        };
        return <AdminStatusBadge label={badge.label} type={badge.type} />;
      },
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      width: 165,
      render: (st: VerificationMemberStatus) => {
        const badge = MEMBER_STATUS_BADGE_MAP[st] || {
          label: "Đang xử lý",
          type: "neutral" as const,
        };
        return <AdminStatusBadge label={badge.label} type={badge.type} pulse={badge.pulse} />;
      },
    },
    {
      title: "Ngày tham gia",
      key: "joinedAt",
      width: 150,
      render: (_, r) => {
        if (r.joinedAt) {
          return (
            <span className="text-xs text-[#163B40] font-medium whitespace-nowrap">
              {dayjs(r.joinedAt).format("DD/MM/YYYY")}
            </span>
          );
        }
        if (r.invitedAt) {
          return (
            <span className="text-xs text-[#64748B] whitespace-nowrap">
              Mời ngày {dayjs(r.invitedAt).format("DD/MM/YYYY")}
            </span>
          );
        }
        return <span className="text-xs text-[#64748B]">Chưa xác định</span>;
      },
    },
  ];

  const members = data?.items || [];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        icon={<TeamOutlined />}
        title="Nhân sự đơn vị"
        crumb="Nhân sự đơn vị"
        description="Danh sách cán bộ thuộc đơn vị xác minh do Quản trị viên Edunity cấp quyền và quản lý tập trung."
        extra={
          <Button
            icon={<ReloadOutlined spin={isFetching} />}
            onClick={() => refetch()}
            className="rounded-xl"
          >
            Làm mới
          </Button>
        }
      />

      <AdminTableCard>
        <div className="p-4 sm:p-5 bg-[#F0F8F6] border-b border-[#D6E5E2] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="font-bold text-[#163B40] text-sm sm:text-base">
              Danh sách nhân sự
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#0F766E] border border-[#99F6E4] text-xs font-bold">
              {members.length} thành viên
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table<VerificationOrganizationMemberItem>
            columns={columns}
            dataSource={members}
            rowKey="id"
            loading={isLoading}
            scroll={{ x: "max-content" }}
            pagination={
              members.length > 10
                ? { pageSize: 10, showSizeChanger: true, showTotal: (t) => `Tổng số ${t} thành viên` }
                : false
            }
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="Đơn vị chưa có thành viên nào"
                />
              ),
            }}
          />
        </div>
      </AdminTableCard>
    </div>
  );
}
