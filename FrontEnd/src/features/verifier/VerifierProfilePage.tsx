import { useQuery } from "@tanstack/react-query";
import { Avatar, Card, Descriptions, Skeleton } from "antd";
import { BankOutlined, UserOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import { VERIFICATION_ORG_TYPE_LABELS } from "../../types/verificationOrganization";
import { AdminStatusBadge } from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";
import { MEMBER_STATUS_BADGE_MAP, ROLE_BADGE_MAP } from "./utils/verifierLabels";

export default function VerifierProfilePage() {
  const { data: info, isLoading } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });

  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-6">
        <Skeleton active avatar paragraph={{ rows: 6 }} />
      </div>
    );
  }

  const user = info?.user;
  const member = info?.member;
  const org = info?.organization;
  const roleBadge = member?.memberRole ? ROLE_BADGE_MAP[member.memberRole] : null;
  const statusBadge = member?.status ? MEMBER_STATUS_BADGE_MAP[member.status] : null;

  const fullName = user?.verifierProfile?.fullName || user?.email || "Cán bộ xác minh";
  const position = member?.position || user?.verifierProfile?.position;

  const accountItems = [
    ...(user?.verifierProfile?.fullName
      ? [{ key: "fullName", label: "Họ và tên", children: user.verifierProfile.fullName }]
      : []),
    ...(user?.email
      ? [{ key: "email", label: "Email đăng nhập", children: user.email }]
      : []),
    ...(user?.verifierProfile?.phone
      ? [{ key: "phone", label: "Số điện thoại", children: user.verifierProfile.phone }]
      : []),
    ...(position ? [{ key: "position", label: "Chức vụ", children: position }] : []),
    ...(roleBadge
      ? [
          {
            key: "role",
            label: "Vai trò xác minh",
            children: <AdminStatusBadge label={roleBadge.label} type={roleBadge.type} />,
          },
        ]
      : []),
  ];

  const orgItems = [
    ...(org?.name
      ? [
          {
            key: "orgName",
            label: "Tên đơn vị",
            children: <span className="font-semibold text-[#163B40]">{org.name}</span>,
          },
        ]
      : []),
    ...(org?.type
      ? [
          {
            key: "orgType",
            label: "Loại hình",
            children: VERIFICATION_ORG_TYPE_LABELS[org.type] || "Đơn vị xác minh",
          },
        ]
      : []),
    ...(org?.provinceName
      ? [{ key: "province", label: "Tỉnh / Thành phố", children: org.provinceName }]
      : []),
    ...(org?.representative?.fullName
      ? [
          {
            key: "representative",
            label: "Người phụ trách",
            children: org.representative.position
              ? `${org.representative.fullName} (${org.representative.position})`
              : org.representative.fullName,
          },
        ]
      : []),
    ...(member?.joinedAt
      ? [
          {
            key: "joinedAt",
            label: "Ngày tham gia",
            children: dayjs(member.joinedAt).format("DD/MM/YYYY"),
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        icon={<UserOutlined />}
        title="Hồ sơ cá nhân"
        crumb="Hồ sơ cá nhân"
        description="Thông tin tài khoản cán bộ xác minh và đơn vị công tác trực thuộc."
      />

      {/* Profile Identity Strip */}
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4">
        <Avatar
          size={68}
          className="bg-[#0D9488] text-white text-2xl font-bold shrink-0 border border-[#99F6E4]"
          icon={!user?.verifierProfile?.avatarUrl && <UserOutlined />}
          src={user?.verifierProfile?.avatarUrl}
        >
          {fullName.charAt(0).toUpperCase()}
        </Avatar>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg sm:text-xl font-bold text-[#163B40] m-0">{fullName}</h2>
            {roleBadge && <AdminStatusBadge label={roleBadge.label} type={roleBadge.type} />}
            {statusBadge && (
              <AdminStatusBadge
                label={statusBadge.label}
                type={statusBadge.type}
                pulse={statusBadge.pulse}
              />
            )}
          </div>
          {(position || org?.name) && (
            <p className="text-sm text-[#64748B] mt-1 mb-0">
              {[position, org?.name].filter(Boolean).join(" • ")}
            </p>
          )}
        </div>
      </div>

      {/* Balanced Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card
          title={
            <span className="inline-flex items-center gap-2 font-bold text-[#163B40]">
              <UserOutlined className="text-[#0D9488]" />
              Thông tin tài khoản
            </span>
          }
          className="border-[#D6E5E2] rounded-2xl shadow-sm"
        >
          <Descriptions
            column={1}
            size="small"
            bordered
            items={accountItems}
          />
        </Card>

        {orgItems.length > 0 && (
          <Card
            title={
              <span className="inline-flex items-center gap-2 font-bold text-[#163B40]">
                <BankOutlined className="text-[#0D9488]" />
                Đơn vị công tác trực thuộc
              </span>
            }
            className="border-[#D6E5E2] rounded-2xl shadow-sm"
          >
            <Descriptions
              column={1}
              size="small"
              bordered
              items={orgItems}
            />
          </Card>
        )}
      </div>
    </div>
  );
}
