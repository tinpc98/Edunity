import { useQuery } from "@tanstack/react-query";
import { Alert, Card, Descriptions, Empty, Skeleton, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  BankOutlined,
  CompassOutlined,
  FileTextOutlined,
  UserOutlined,
} from "@ant-design/icons";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import type {
  OrganizationDocument,
  OrganizationScope,
} from "../../types/verificationOrganization";
import {
  VERIFICATION_DOC_TYPE_LABELS,
  VERIFICATION_ORG_TYPE_LABELS,
  VERIFICATION_SCOPE_TYPE_LABELS,
} from "../../types/verificationOrganization";
import { AdminStatusBadge, AdminTableCard } from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";
import { ORG_STATUS_BADGE_MAP } from "./utils/verifierLabels";

const COVERAGE_LABELS: Record<string, string> = {
  ENTIRE_PROVINCE: "Toàn tỉnh / thành phố",
  SELECTED_WARDS: "Theo xã / phường phụ trách",
};

const DOC_STATUS_BADGE_MAP: Record<string, { label: string; type: "success" | "error" | "warning" }> = {
  VERIFIED: { label: "Hợp lệ", type: "success" },
  REJECTED: { label: "Không hợp lệ", type: "error" },
  PENDING: { label: "Đang duyệt", type: "warning" },
};

export default function VerifierOrganizationPage() {
  const { data: org, isLoading } = useQuery({
    queryKey: verificationOrgKeys.verifierOrg(),
    queryFn: () => verificationOrganizationService.getVerifierOrganization(),
  });

  if (isLoading) {
    return (
      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-6">
        <Skeleton active paragraph={{ rows: 7 }} />
      </div>
    );
  }

  if (!org) {
    return (
      <Alert
        type="error"
        showIcon
        className="rounded-2xl"
        title="Không thể tải thông tin tổ chức xác minh"
      />
    );
  }

  const statusBadge = ORG_STATUS_BADGE_MAP[org.status] || {
    label: "Đang xử lý",
    type: "neutral" as const,
  };
  const orgTypeLabel = VERIFICATION_ORG_TYPE_LABELS[org.type] || "Đơn vị xác minh";

  const unitFields = [
    { key: "name", label: "Tên đơn vị", value: org.name },
    { key: "type", label: "Loại hình tổ chức", value: orgTypeLabel },
    ...(org.shortName ? [{ key: "shortName", label: "Tên viết tắt", value: org.shortName }] : []),
    ...(org.provinceName
      ? [{ key: "provinceName", label: "Tỉnh / Thành phố", value: org.provinceName }]
      : []),
    ...(org.email ? [{ key: "email", label: "Email liên hệ", value: org.email }] : []),
    ...(org.phone ? [{ key: "phone", label: "Số điện thoại", value: org.phone }] : []),
    ...(org.address
      ? [{ key: "address", label: "Địa chỉ trụ sở", value: org.address }]
      : []),
  ];

  const rep = org.representative;
  const repFields = [
    ...(rep?.fullName ? [{ key: "repName", label: "Họ và tên", value: rep.fullName }] : []),
    ...(rep?.position ? [{ key: "repPosition", label: "Chức vụ", value: rep.position }] : []),
    ...(rep?.email ? [{ key: "repEmail", label: "Email", value: rep.email }] : []),
    ...(rep?.phone ? [{ key: "repPhone", label: "Số điện thoại", value: rep.phone }] : []),
  ];

  const scopeColumns: ColumnsType<OrganizationScope> = [
    {
      title: "Loại phạm vi",
      dataIndex: "scopeType",
      key: "scopeType",
      width: 210,
      render: (st: keyof typeof VERIFICATION_SCOPE_TYPE_LABELS) => (
        <AdminStatusBadge label={VERIFICATION_SCOPE_TYPE_LABELS[st] || "Phạm vi phụ trách"} type="teal" />
      ),
    },
    {
      title: "Khu vực / Trường học phụ trách",
      key: "details",
      render: (_, s) => {
        const locationParts = [
          s.provinceName || null,
          s.wardNames && s.wardNames.length > 0 ? `Xã/Phường: ${s.wardNames.join(", ")}` : null,
        ].filter(Boolean);
        const coverageLabel = s.coverage ? COVERAGE_LABELS[s.coverage] : null;
        return (
          <div className="space-y-0.5">
            {s.scopeType === "RESIDENCE" && (
              <div className="font-semibold text-[#163B40] text-sm">
                {locationParts.join(" — ") || "Phạm vi địa phương"}
              </div>
            )}
            {s.scopeType === "SCHOOL" && (
              <div className="font-semibold text-[#163B40] text-sm">
                {(s.schoolNames || []).join(", ") || "Theo danh sách trường được giao"}
              </div>
            )}
            {s.scopeType === "MANUAL_ONLY" && (
              <div className="font-semibold text-[#163B40] text-sm">
                Tiếp nhận theo phân công trực tiếp từ Edunity
              </div>
            )}
            {coverageLabel && <div className="text-xs text-[#0F766E]">{coverageLabel}</div>}
            {s.notes && <div className="text-xs text-[#64748B]">{s.notes}</div>}
          </div>
        );
      },
    },
    {
      title: "Hiệu lực",
      dataIndex: "status",
      key: "status",
      width: 150,
      render: (st: string) =>
        st === "ACTIVE" ? (
          <AdminStatusBadge label="Đang hiệu lực" type="success" pulse />
        ) : (
          <AdminStatusBadge label="Ngừng hiệu lực" type="neutral" />
        ),
    },
  ];

  const docColumns: ColumnsType<OrganizationDocument> = [
    {
      title: "Loại tài liệu",
      dataIndex: "documentType",
      key: "documentType",
      width: 220,
      render: (dt: keyof typeof VERIFICATION_DOC_TYPE_LABELS) => (
        <AdminStatusBadge
          label={VERIFICATION_DOC_TYPE_LABELS[dt] || "Văn bản hợp tác"}
          type="info"
        />
      ),
    },
    {
      title: "Tên văn bản",
      dataIndex: "title",
      key: "title",
      render: (title: string) => <span className="font-semibold text-[#163B40]">{title}</span>,
    },
    {
      title: "Trạng thái",
      dataIndex: "verificationStatus",
      key: "verificationStatus",
      width: 150,
      render: (vs: string) => {
        const badge = DOC_STATUS_BADGE_MAP[vs] || {
          label: "Đang duyệt",
          type: "warning" as const,
        };
        return <AdminStatusBadge label={badge.label} type={badge.type} />;
      },
    },
  ];

  const scopes = org.scopes || [];
  const documents = org.documents || [];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        icon={<BankOutlined />}
        title={org.name}
        crumb="Thông tin tổ chức"
        description={
          <span>
            {orgTypeLabel}
            {org.provinceName ? ` • ${org.provinceName}` : ""}
          </span>
        }
        extra={
          <AdminStatusBadge
            label={statusBadge.label}
            type={statusBadge.type}
            pulse={statusBadge.pulse}
          />
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card
          title={
            <span className="inline-flex items-center gap-2 font-bold text-[#163B40]">
              <BankOutlined className="text-[#0D9488]" />
              Thông tin đơn vị
            </span>
          }
          className={`border-[#D6E5E2] rounded-2xl shadow-sm ${
            repFields.length > 0 ? "lg:col-span-6" : "lg:col-span-12"
          }`}
        >
          <Descriptions
            column={1}
            bordered
            size="small"
            styles={{ label: { width: 155 } }}
            items={unitFields.map((f) => ({
              key: f.key,
              label: f.label,
              children: <span className="font-medium text-[#163B40] break-words">{f.value}</span>,
            }))}
          />
        </Card>

        {repFields.length > 0 && (
          <Card
            title={
              <span className="inline-flex items-center gap-2 font-bold text-[#163B40]">
                <UserOutlined className="text-[#0D9488]" />
                Người phụ trách đơn vị
              </span>
            }
            className="border-[#D6E5E2] rounded-2xl shadow-sm lg:col-span-6"
          >
            <Descriptions
              column={1}
              bordered
              size="small"
              styles={{ label: { width: 135 } }}
              items={repFields.map((f) => ({
                key: f.key,
                label: f.label,
                children: <span className="font-medium text-[#163B40] break-words">{f.value}</span>,
              }))}
            />
          </Card>
        )}
      </div>

      {scopes.length > 0 ? (
        <AdminTableCard>
          <div className="p-4 sm:p-5 bg-[#F0F8F6] border-b border-[#D6E5E2] flex items-center gap-2.5">
            <CompassOutlined className="text-[#0D9488]" />
            <span className="font-bold text-[#163B40] text-sm sm:text-base">
              Phạm vi phụ trách xác minh
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#0F766E] border border-[#99F6E4] text-xs font-bold">
              {scopes.length} phạm vi
            </span>
          </div>
          <div className="overflow-x-auto">
            <Table<OrganizationScope>
              dataSource={scopes}
              columns={scopeColumns}
              rowKey={(s) => s._id || `${s.scopeType}-${s.provinceCode || "scope"}`}
              pagination={false}
              scroll={{ x: "max-content" }}
            />
          </div>
        </AdminTableCard>
      ) : (
        <Card className="border-[#D6E5E2] rounded-2xl shadow-sm">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Đơn vị tiếp nhận hồ sơ theo phân công trực tiếp từ Quản trị viên Edunity."
          />
        </Card>
      )}

      {documents.length > 0 && (
        <AdminTableCard>
          <div className="p-4 sm:p-5 bg-[#F0F8F6] border-b border-[#D6E5E2] flex items-center gap-2.5">
            <FileTextOutlined className="text-[#0D9488]" />
            <span className="font-bold text-[#163B40] text-sm sm:text-base">
              Văn bản hợp tác & Ủy quyền
            </span>
          </div>
          <div className="overflow-x-auto">
            <Table<OrganizationDocument>
              dataSource={documents}
              columns={docColumns}
              rowKey={(d) => d._id || d.storageKey || d.title}
              pagination={false}
              scroll={{ x: "max-content" }}
            />
          </div>
        </AdminTableCard>
      )}
    </div>
  );
}
