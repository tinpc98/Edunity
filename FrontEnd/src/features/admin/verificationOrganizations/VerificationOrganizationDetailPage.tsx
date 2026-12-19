import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { AdminPageHero } from "../../../components/admin";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Tabs,
  Card,
  Descriptions,
  Tag,
  Button,
  Space,
  Table,
  Modal,
  Form,
  Input,
  Select,
  Radio,
  Popconfirm,
  App,
  Skeleton,
  Timeline,
  Collapse,
  Tooltip,
  Alert,
  Empty,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowLeftOutlined,
  BankOutlined,
  TeamOutlined,
  CompassOutlined,
  FileTextOutlined,
  HistoryOutlined,
  UserAddOutlined,
  PlusOutlined,
  CheckCircleOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  StopOutlined,
  SendOutlined,
  ReloadOutlined,
  DeleteOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
  FileDoneOutlined,
} from "@ant-design/icons";
import { AdminKpiCard } from "../../../components/admin";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../../services/verificationOrganization.service";
import type {
  VerificationOrganizationMemberItem,
  OrganizationScope,
  OrganizationDocument,
  VerificationMemberRole,
  VerificationMemberStatus,
} from "../../../types/verificationOrganization";
import {
  VERIFICATION_ORG_STATUS_CONFIG,
  VERIFICATION_ORG_TYPE_LABELS,
  VERIFICATION_MEMBER_ROLE_LABELS,
  VERIFICATION_MEMBER_STATUS_CONFIG,
  VERIFICATION_DOC_TYPE_LABELS,
  VERIFICATION_SCOPE_TYPE_LABELS,
} from "../../../types/verificationOrganization";
import { ProvinceSelect, WardSelect } from "../../../components/location";

const OFFICIAL_PROVINCE_CODES = new Set([
  "01", "04", "08", "11", "12", "19", "22", "24", "25", "30",
  "31", "33", "37", "38", "40", "42", "44", "49", "51", "52",
  "56", "60", "64", "66", "68", "72", "75", "77", "79", "80",
  "82", "89", "92", "96",
]);

const AUDIT_ACTION_LABELS: Record<string, string> = {
  VERIFICATION_ORG_CREATED: "Tạo mới hồ sơ đối tác xác minh",
  VERIFICATION_ORG_UPDATED: "Cập nhật thông tin đối tác",
  VERIFICATION_ORG_SUBMITTED_FOR_VERIFICATION: "Gửi hồ sơ đối tác chờ duyệt",
  VERIFICATION_ORG_QUALIFICATION_VERIFIED: "Xác nhận tư cách pháp lý & hợp tác",
  VERIFICATION_ORG_ACTIVATED: "Kích hoạt đối tác hoạt động",
  VERIFICATION_ORG_SUSPENDED: "Tạm đình chỉ hoạt động đối tác",
  VERIFICATION_ORG_REACTIVATED: "Mở lại hoạt động cho đối tác",
  VERIFICATION_ORG_INACTIVATED: "Ngừng hợp tác với đối tác",
  VERIFICATION_SCOPE_ADDED: "Bổ sung phạm vi phụ trách",
  VERIFICATION_SCOPE_UPDATED: "Cập nhật phạm vi phụ trách",
  VERIFICATION_SCOPE_DEACTIVATED: "Ngừng hiệu lực phạm vi phụ trách",
  VERIFICATION_SCOPE_REMOVED: "Xóa phạm vi phụ trách",
  VERIFICATION_DOCUMENT_ADDED: "Đính kèm tài liệu hợp tác / pháp lý",
  VERIFICATION_DOCUMENT_VERIFIED: "Duyệt tài liệu hợp tác / pháp lý",
  VERIFICATION_MEMBER_CREATED_DIRECT: "Cấp tài khoản nhân sự trực tiếp",
  VERIFICATION_MEMBER_INVITED: "Gửi lời mời tham gia nhân sự",
  VERIFICATION_MEMBER_INVITATION_RESENT: "Gửi lại liên kết mời nhân sự",
  VERIFICATION_MEMBER_INVITATION_ACCEPTED: "Nhân sự xác nhận kích hoạt tài khoản",
  VERIFICATION_MEMBER_ROLE_UPDATED: "Thay đổi vai trò nhân sự",
  VERIFICATION_MEMBER_SUSPENDED: "Tạm đình chỉ tài khoản nhân sự",
  VERIFICATION_MEMBER_REACTIVATED: "Mở lại tài khoản nhân sự",
  VERIFICATION_MEMBER_REVOKED: "Thu hồi quyền nhân sự",
};

const { Option } = Select;

export default function VerificationOrganizationDetailPage() {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  // Modals state
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [scopeModalOpen, setScopeModalOpen] = useState(false);
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [suspendModalOpen, setSuspendModalOpen] = useState(false);
  const [inactivateModalOpen, setInactivateModalOpen] = useState(false);
  const [qualificationModalOpen, setQualificationModalOpen] = useState(false);
  const [resendResult, setResendResult] = useState<{
    token: string;
    email: string;
    role?: string;
    isNewInvite?: boolean;
  } | null>(null);

  const [inviteForm] = Form.useForm();
  const [scopeForm] = Form.useForm();
  const [docForm] = Form.useForm();
  const [reasonForm] = Form.useForm();
  const [qualificationForm] = Form.useForm();
  const watchedScopeType = Form.useWatch("scopeType", scopeForm);
  const watchedScopeCoverage = Form.useWatch("coverage", scopeForm);
  const watchedScopeProvinceCode = Form.useWatch("provinceCode", scopeForm);

  const orgId = organizationId || "";

  // Queries
  const { data: org, isLoading, refetch } = useQuery({
    queryKey: verificationOrgKeys.detail(orgId),
    queryFn: () => verificationOrganizationService.getOrganization(orgId),
    enabled: Boolean(orgId),
  });

  const { data: membersData, isLoading: membersLoading } = useQuery({
    queryKey: verificationOrgKeys.members(orgId),
    queryFn: () => verificationOrganizationService.listMembers(orgId, { limit: 100 }),
    enabled: Boolean(orgId),
  });

  const { data: auditLogs, isLoading: logsLoading } = useQuery({
    queryKey: verificationOrgKeys.auditLogs(orgId),
    queryFn: () => verificationOrganizationService.getAuditLogs(orgId),
    enabled: Boolean(orgId),
  });

  // Mutations
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: verificationOrgKeys.detail(orgId) });
    queryClient.invalidateQueries({ queryKey: verificationOrgKeys.members(orgId) });
    queryClient.invalidateQueries({ queryKey: verificationOrgKeys.auditLogs(orgId) });
    queryClient.invalidateQueries({ queryKey: verificationOrgKeys.all });
  };

  const activateMutation = useMutation({
    mutationFn: () => verificationOrganizationService.activateOrganization(orgId),
    onSuccess: () => {
      message.success("Kích hoạt tổ chức thành công!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi kích hoạt tổ chức"),
  });

  const suspendMutation = useMutation({
    mutationFn: (reason: string) => verificationOrganizationService.suspendOrganization(orgId, reason),
    onSuccess: () => {
      message.warning("Đã tạm đình chỉ tổ chức!");
      setSuspendModalOpen(false);
      reasonForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi tạm đình chỉ"),
  });

  const reactivateMutation = useMutation({
    mutationFn: () => verificationOrganizationService.reactivateOrganization(orgId),
    onSuccess: () => {
      message.success("Mở lại hoạt động cho tổ chức thành công!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi mở lại hoạt động"),
  });

  const deactivateMutation = useMutation({
    mutationFn: (reason: string) => verificationOrganizationService.deactivateOrganization(orgId, reason),
    onSuccess: () => {
      message.error("Đã ngừng hoạt động tổ chức!");
      setInactivateModalOpen(false);
      reasonForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi ngừng hoạt động"),
  });

  const submitVerifyMutation = useMutation({
    mutationFn: () => verificationOrganizationService.submitForVerification(orgId),
    onSuccess: () => {
      message.success("Đã gửi duyệt hồ sơ tổ chức!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi gửi duyệt"),
  });

  const verifyQualificationMutation = useMutation({
    mutationFn: (values: { qualificationBasis: string; notes?: string }) =>
      verificationOrganizationService.verifyQualification(orgId, values),
    onSuccess: () => {
      message.success("Đã xác nhận tư cách pháp lý và thỏa thuận hợp tác!");
      setQualificationModalOpen(false);
      qualificationForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi xác nhận tư cách"),
  });

  const inviteMemberMutation = useMutation({
    mutationFn: (values: any) => {
      const hasCurrentManager = (membersData?.items || []).some(
        (m: any) => m.memberRole === "MANAGER" && ["ACTIVE", "INVITED", "SUSPENDED"].includes(m.status)
      );
      if (hasCurrentManager) {
        return verificationOrganizationService.replaceManager(orgId, values);
      }
      return verificationOrganizationService.inviteMember(orgId, { ...values, memberRole: "MANAGER" });
    },
    onSuccess: (res: any) => {
      if (res.directProvisioned) {
        message.success(
          `Đã cấp tài khoản MANAGER trực tiếp cho ${res.member.email}. Người quản lý có thể đăng nhập ngay tại /login và đổi mật khẩu ở lần đăng nhập đầu tiên!`
        );
      } else {
        message.success(`Đã tạo lời mời tài khoản MANAGER cho ${res.member.email}!`);
        if (res.invitationToken) {
          setResendResult({
            token: res.invitationToken,
            email: res.member.email,
            role: res.member.memberRole,
            isNewInvite: true,
          });
        }
      }
      setInviteModalOpen(false);
      inviteForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi cấp tài khoản MANAGER"),
  });

  const resendInviteMutation = useMutation({
    mutationFn: (member: { id: string; email: string }) =>
      verificationOrganizationService.resendInvitation(orgId, member.id).then((res) => ({
        token: res.invitationToken || "",
        email: member.email,
      })),
    onSuccess: (data) => {
      message.success(`Đã tạo liên kết mời mới cho ${data.email}!`);
      setResendResult(data);
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi gửi lại lời mời"),
  });

  const suspendMemberMutation = useMutation({
    mutationFn: (memberId: string) =>
      verificationOrganizationService.suspendMember(orgId, memberId, "Admin tạm đình chỉ"),
    onSuccess: () => {
      message.warning("Đã tạm đình chỉ thành viên!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi đình chỉ thành viên"),
  });

  const reactivateMemberMutation = useMutation({
    mutationFn: (memberId: string) => verificationOrganizationService.reactivateMember(orgId, memberId),
    onSuccess: () => {
      message.success("Mở lại quyền cho thành viên thành công!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi mở lại thành viên"),
  });

  const revokeMemberMutation = useMutation({
    mutationFn: (memberId: string) =>
      verificationOrganizationService.revokeMember(orgId, memberId, "Admin thu hồi quyền"),
    onSuccess: () => {
      message.error("Đã thu hồi quyền thành viên!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi thu hồi quyền"),
  });

  // Scope mutations
  const addScopeMutation = useMutation({
    mutationFn: (values: any) => {
      const schools = values.schoolNamesRaw
        ? values.schoolNamesRaw.split("\n").map((s: string) => s.trim()).filter(Boolean)
        : [];
      return verificationOrganizationService.addScope(orgId, {
        scopeType: values.scopeType,
        provinceCode: values.provinceCode || null,
        provinceName: values.provinceName || null,
        coverage: values.coverage || (values.wardCodes?.length ? "SELECTED_WARDS" : "ENTIRE_PROVINCE"),
        wardCodes: values.wardCodes || [],
        schoolIds: schools,
        schoolNames: schools,
        notes: values.notes || null,
      });
    },
    onSuccess: () => {
      message.success("Thêm phạm vi thành công!");
      setScopeModalOpen(false);
      scopeForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi thêm phạm vi"),
  });

  const removeScopeMutation = useMutation({
    mutationFn: (scopeId: string) => verificationOrganizationService.removeScope(orgId, scopeId),
    onSuccess: () => {
      message.success("Đã xóa phạm vi!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi xóa phạm vi"),
  });

  const deactivateScopeMutation = useMutation({
    mutationFn: (scopeId: string) =>
      verificationOrganizationService.deactivateScope(orgId, scopeId, { reason: "Admin vô hiệu hóa" }),
    onSuccess: () => {
      message.success("Đã vô hiệu hóa phạm vi hoạt động!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi vô hiệu hóa phạm vi"),
  });

  // Document mutations
  const addDocMutation = useMutation({
    mutationFn: (values: any) => verificationOrganizationService.addDocument(orgId, values),
    onSuccess: () => {
      message.success("Đính kèm tài liệu thành công!");
      setDocModalOpen(false);
      docForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi đính kèm tài liệu"),
  });

  const verifyDocMutation = useMutation({
    mutationFn: ({ docId, status }: { docId: string; status: "VERIFIED" | "REJECTED" }) =>
      verificationOrganizationService.verifyDocument(orgId, docId, { status }),
    onSuccess: () => {
      message.success("Cập nhật trạng thái duyệt tài liệu thành công!");
      invalidateAll();
    },
    onError: (err: any) => message.error(err?.message || "Lỗi duyệt tài liệu"),
  });

  if (isLoading) {
    return (
      <div className="p-6">
        <Skeleton active paragraph={{ rows: 10 }} />
      </div>
    );
  }

  if (!org) {
    return (
      <div className="p-6 text-center">
        <h2 className="text-xl font-semibold text-gray-800">Không tìm thấy đối tác xác minh</h2>
        <Button className="mt-4" onClick={() => navigate("/admin/verification-organizations")}>
          Quay lại danh sách
        </Button>
      </div>
    );
  }

  const statusConfig = VERIFICATION_ORG_STATUS_CONFIG[org.status] || {
    label: org.status,
    color: "default",
    badgeStatus: "default",
  };

  // Member Table Columns
  const memberColumns: ColumnsType<VerificationOrganizationMemberItem> = [
    {
      title: "Họ và tên",
      key: "fullName",
      render: (_, r) => (
        <div>
          <span className="font-medium text-gray-900 block">{r.fullName || "Chưa đặt tên"}</span>
          <span className="text-xs text-gray-400 font-mono">{r.email}</span>
        </div>
      ),
    },
    {
      title: "Chức vụ tại đơn vị",
      dataIndex: "position",
      key: "position",
      render: (pos) => pos || "—",
    },
    {
      title: "Vai trò xác minh",
      dataIndex: "memberRole",
      key: "memberRole",
      render: (role: VerificationMemberRole) => {
        const rCfg = VERIFICATION_MEMBER_ROLE_LABELS[role] || { label: role, color: "default" };
        return <Tag color={rCfg.color}>{rCfg.label}</Tag>;
      },
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      render: (st: VerificationMemberStatus) => {
        const sCfg = VERIFICATION_MEMBER_STATUS_CONFIG[st] || { label: String(st), color: "default" };
        return <Tag color={sCfg.color}>{sCfg.label}</Tag>;
      },
    },
    {
      title: "Ngày tham gia / Mời",
      key: "date",
      render: (_, r) => (
        <span className="text-xs text-gray-500">
          {r.joinedAt ? new Date(r.joinedAt).toLocaleDateString("vi-VN") : r.invitedAt ? `Mời: ${new Date(r.invitedAt).toLocaleDateString("vi-VN")}` : "—"}
        </span>
      ),
    },
    {
      title: "Thao tác",
      key: "actions",
      render: (_, r) => (
        <Space size="small">
          {r.status === "INVITED" && (
            <Tooltip title="Gửi lại mã mời">
              <Button
                type="text"
                size="small"
                icon={<SendOutlined />}
                onClick={() => resendInviteMutation.mutate({ id: r.id, email: r.email })}
              />
            </Tooltip>
          )}

          {r.status === "ACTIVE" && r.memberRole === "MANAGER" && (
            <Tooltip title="Khóa tạm thời quyền truy cập">
              <Popconfirm
                title="Khóa tạm thời quyền truy cập của MANAGER này?"
                onConfirm={() => suspendMemberMutation.mutate(r.id)}
              >
                <Button type="text" size="small" danger icon={<PauseCircleOutlined />} />
              </Popconfirm>
            </Tooltip>
          )}

          {r.memberRole === "STAFF" && (
            <Tag color="default">Đã ngừng quyền (lịch sử)</Tag>
          )}

          {r.status === "SUSPENDED" && (
            <Tooltip title="Mở lại hoạt động">
              <Popconfirm
                title="Mở lại hoạt động cho thành viên?"
                onConfirm={() => reactivateMemberMutation.mutate(r.id)}
              >
                <Button type="text" size="small" className="text-green-600" icon={<PlayCircleOutlined />} />
              </Popconfirm>
            </Tooltip>
          )}

          {r.status !== "REVOKED" && (
            <Tooltip title="Thu hồi quyền">
              <Popconfirm
                title="Thu hồi quyền thành viên vĩnh viễn?"
                onConfirm={() => revokeMemberMutation.mutate(r.id)}
              >
                <Button type="text" size="small" danger icon={<DeleteOutlined />} />
              </Popconfirm>
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  // Scopes Table Columns
  const scopeColumns: ColumnsType<OrganizationScope> = [
    {
      title: "Loại phạm vi",
      dataIndex: "scopeType",
      key: "scopeType",
      render: (st) => (
        <Tag color="cyan">
          {VERIFICATION_SCOPE_TYPE_LABELS[st as keyof typeof VERIFICATION_SCOPE_TYPE_LABELS] || st}
        </Tag>
      ),
    },
    {
      title: "Chi tiết phạm vi phụ trách",
      key: "details",
      render: (_, s) => {
        const isLegacyProvince = s.provinceCode && !OFFICIAL_PROVINCE_CODES.has(s.provinceCode);
        return (
          <div className="space-y-1">
            {s.scopeType === "RESIDENCE" && (
              <div>
                <span className="font-semibold text-gray-800">
                  {s.provinceName || `Mã tỉnh ${s.provinceCode}`}
                </span>{" "}
                {s.coverage === "ENTIRE_PROVINCE" ? (
                  <Tag color="blue">Toàn tỉnh</Tag>
                ) : (
                  <Tag color="cyan">Xã/Phường chọn lọc</Tag>
                )}
                {isLegacyProvince && (
                  <Tag color="warning">Cần chuẩn hóa (mã cũ theo QĐ 19/2025)</Tag>
                )}
                {s.wardNames && s.wardNames.length > 0 && (
                  <span className="text-xs text-gray-500 block">
                    Xã/Phường ({s.wardNames.length}): {s.wardNames.join(", ")}
                  </span>
                )}
                {s.coverage !== "ENTIRE_PROVINCE" && (!s.wardCodes || s.wardCodes.length === 0) && (
                  <span className="text-xs text-amber-600 block italic">
                    Chưa chọn xã/phường (không tự động mở rộng toàn tỉnh)
                  </span>
                )}
              </div>
            )}
            {s.scopeType === "SCHOOL" && (
              <div>
                <span className="font-semibold text-gray-800">
                  {(s.schoolNames || []).join(", ") || (s.schoolIds || []).join(", ")}
                </span>
              </div>
            )}
            {s.scopeType === "MANUAL_ONLY" && (
              <span className="text-gray-600 italic">Chỉ tiếp nhận hồ sơ do Admin chỉ định thủ công</span>
            )}
            {s.notes && <span className="text-xs text-gray-400 italic block mt-0.5">{s.notes}</span>}
          </div>
        );
      },
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      render: (st) => (
        <Tag color={st === "ACTIVE" ? "green" : "default"}>
          {st === "ACTIVE" ? "Có hiệu lực" : "Ngừng hiệu lực"}
        </Tag>
      ),
    },
    {
      title: "Thao tác",
      key: "actions",
      render: (_, s) => (
        <Space size="small">
          {s.status === "ACTIVE" && (
            <Popconfirm
              title="Vô hiệu hóa phạm vi này?"
              description="Phạm vi sẽ chuyển sang ngưng hiệu lực và lưu lịch sử kiểm toán."
              onConfirm={() => s._id && deactivateScopeMutation.mutate(s._id)}
            >
              <Button type="text" size="small" danger>
                Vô hiệu hóa
              </Button>
            </Popconfirm>
          )}
          <Popconfirm
            title="Xóa phạm vi này?"
            onConfirm={() => s._id && removeScopeMutation.mutate(s._id)}
          >
            <Button type="text" size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  // Documents Table Columns
  const docColumns: ColumnsType<OrganizationDocument> = [
    {
      title: "Loại hồ sơ",
      dataIndex: "documentType",
      key: "documentType",
      render: (dt) => (
        <Tag color="blue">
          {VERIFICATION_DOC_TYPE_LABELS[dt as keyof typeof VERIFICATION_DOC_TYPE_LABELS] || dt}
        </Tag>
      ),
    },
    {
      title: "Tiêu đề & File",
      key: "title",
      render: (_, d) => (
        <div>
          <span className="font-medium text-gray-800 block">{d.title}</span>
          <span className="text-xs text-gray-400 font-mono block">
            {d.originalFileName || d.storageKey}
          </span>
        </div>
      ),
    },
    {
      title: "Trạng thái duyệt",
      dataIndex: "verificationStatus",
      key: "verificationStatus",
      render: (vs) => {
        const color = vs === "VERIFIED" ? "green" : vs === "REJECTED" ? "red" : "orange";
        const label = vs === "VERIFIED" ? "Hợp lệ" : vs === "REJECTED" ? "Từ chối" : "Chờ duyệt";
        return <Tag color={color}>{label}</Tag>;
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      render: (_, d) => (
        <Space size="small">
          {d.verificationStatus === "PENDING" && (
            <>
              <Button
                type="link"
                size="small"
                className="text-green-600"
                onClick={() => d._id && verifyDocMutation.mutate({ docId: d._id, status: "VERIFIED" })}
              >
                Duyệt
              </Button>
              <Button
                type="link"
                size="small"
                danger
                onClick={() => d._id && verifyDocMutation.mutate({ docId: d._id, status: "REJECTED" })}
              >
                Từ chối
              </Button>
            </>
          )}
        </Space>
      ),
    },
  ];

  const activeScopes = (org.scopes || []).filter((s) => s.status === "ACTIVE");
  const areaSummaryText =
    activeScopes
      .map((s) => {
        if (s.scopeType === "SCHOOL") {
          return (s.schoolNames || []).join(", ") || "Theo trường học";
        }
        if (s.scopeType === "MANUAL_ONLY") return "Phân công thủ công";
        const wards = s.wardNames?.length ? `${s.wardNames.join(", ")}, ` : "";
        return `${wards}${s.provinceName || `Tỉnh ${s.provinceCode}`}`;
      })
      .filter(Boolean)
      .join(" • ") || org.provinceName || "Chưa thiết lập địa bàn";

  const infoItems = [
    org.name && { key: "name", label: "Tên đơn vị", value: <span className="font-semibold text-[#163B40]">{org.name}</span>, span: 2 },
    org.type && { key: "type", label: "Loại hình tổ chức", value: VERIFICATION_ORG_TYPE_LABELS[org.type] || org.type },
    org.code && { key: "code", label: "Mã đơn vị", value: <span className="font-mono font-semibold text-[#0F766E]">{org.code}</span> },
    (org.provinceName || org.provinceCode) && {
      key: "province",
      label: "Địa bàn chính",
      value: [org.wardName, org.provinceName || org.provinceCode].filter(Boolean).join(", "),
    },
    org.representative?.fullName && {
      key: "rep",
      label: "Người phụ trách",
      value: (
        <span>
          <strong>{org.representative.fullName}</strong>
          {org.representative.position ? ` (${org.representative.position})` : ""}
        </span>
      ),
    },
    (org.representative?.phone || org.phone) && {
      key: "phone",
      label: "Số điện thoại",
      value: org.representative?.phone || org.phone,
    },
    (org.representative?.email || org.email) && {
      key: "email",
      label: "Email liên hệ",
      value: org.representative?.email || org.email,
    },
    org.address && { key: "address", label: "Địa chỉ trụ sở", value: org.address, span: 2 },
    org.shortName && { key: "shortName", label: "Tên viết tắt", value: org.shortName },
    org.description && { key: "description", label: "Giới thiệu ngắn", value: org.description, span: 2 },
  ].filter(Boolean) as Array<{ key: string; label: string; value: React.ReactNode; span?: number }>;

  const legalExtraItems = [
    org.taxIdOrRegistrationNumber && {
      key: "taxId",
      label: "Mã số thuế / Quyết định",
      value: org.taxIdOrRegistrationNumber,
    },
    org.qualificationBasis && {
      key: "basis",
      label: "Căn cứ hợp tác / Pháp lý",
      value: org.qualificationBasis,
    },
    org.website && { key: "website", label: "Trang thông tin điện tử", value: org.website },
  ].filter(Boolean) as Array<{ key: string; label: string; value: React.ReactNode }>;

  const items = [
    {
      key: "overview",
      label: (
        <span className="font-medium">
          <BankOutlined className="mr-1.5" />
          Tổng quan
        </span>
      ),
      children: (
        <div className="space-y-5 pt-2">
          {(org.status === "SUSPENDED" || org.status === "INACTIVE") && (
            <Alert
              type="warning"
              showIcon
              title={org.status === "SUSPENDED" ? "Đơn vị đang tạm đình chỉ" : "Đơn vị đã ngừng hợp tác"}
              description={org.suspensionReason || org.inactivationReason || "Không có ghi chú lý do."}
              className="rounded-xl"
            />
          )}

          {/* Priority Metrics Row matching Admin KPI style */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <AdminKpiCard
              title="Người phụ trách"
              value={org.representative?.fullName || "Chưa có"}
              detail={org.representative?.phone || org.representative?.email || org.email || "Chưa cập nhật liên hệ"}
              icon={<UserOutlined />}
              variant="teal"
            />
            <AdminKpiCard
              title="Địa bàn phụ trách"
              value={`${activeScopes.length} phạm vi`}
              detail={areaSummaryText}
              icon={<CompassOutlined />}
              variant="sky"
            />
            <AdminKpiCard
              title="Nhân sự"
              value={`${org.memberStats?.activeMembers || 0} nhân sự`}
              detail={`${org.memberStats?.managers || 0} quản lý · ${org.memberStats?.staff || 0} chuyên viên`}
              icon={<TeamOutlined />}
              variant="mint"
            />
            <AdminKpiCard
              title="Hồ sơ được giao"
              value={`${org.assignmentStats?.totalAssigned || 0} hồ sơ`}
              detail={`${org.assignmentStats?.completedAssigned || 0} hoàn thành · ${org.assignmentStats?.activeAssigned || 0} đang xử lý`}
              icon={<FileDoneOutlined />}
              variant="teal"
            />
          </div>

          {/* Core Info & Contact (Hides empty fields) */}
          <Card
            size="small"
            title={<span className="font-bold text-[#163B40]">Thông tin đơn vị & Người phụ trách</span>}
            className="rounded-xl border-[#D6E5E2]"
          >
            <Descriptions column={{ xs: 1, sm: 2 }} bordered size="small">
              {infoItems.map((it) => (
                <Descriptions.Item key={it.key} label={it.label} span={it.span || 1}>
                  {it.value}
                </Descriptions.Item>
              ))}
            </Descriptions>
          </Card>

          {/* Merged Scope Management inside Tổng quan */}
          <Card
            size="small"
            title={
              <span className="font-bold text-[#163B40] flex items-center gap-2">
                <CompassOutlined className="text-[#0D9488]" />
                Phạm vi phụ trách & Địa bàn xác minh ({org.scopes?.length || 0})
              </span>
            }
            extra={
              <Button
                type="primary"
                size="small"
                icon={<PlusOutlined />}
                onClick={() => setScopeModalOpen(true)}
                className="bg-[#0D9488] hover:!bg-[#0F766E] border-none rounded-lg"
              >
                Thêm phạm vi
              </Button>
            }
            className="rounded-xl border-[#D6E5E2]"
          >
            <Table
              dataSource={org.scopes || []}
              columns={scopeColumns}
              rowKey="_id"
              pagination={false}
              scroll={{ x: 640 }}
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="Chưa cấu hình phạm vi phụ trách."
                  />
                ),
              }}
            />
          </Card>

          {/* Expandable Supplementary Legal & Cooperation Docs */}
          <Collapse
            className="bg-white border-[#D6E5E2] rounded-xl"
            items={[
              {
                key: "legal",
                label: (
                  <span className="font-semibold text-[#163B40] flex items-center gap-2">
                    <FileTextOutlined className="text-[#0D9488]" />
                    Thông tin pháp lý & Hồ sơ hợp tác bổ sung ({org.documents?.length || 0} tài liệu)
                  </span>
                ),
                children: (
                  <div className="space-y-4">
                    {legalExtraItems.length > 0 && (
                      <Descriptions column={{ xs: 1, sm: 2 }} bordered size="small">
                        {legalExtraItems.map((it) => (
                          <Descriptions.Item key={it.key} label={it.label}>
                            {it.value}
                          </Descriptions.Item>
                        ))}
                      </Descriptions>
                    )}

                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <span className="text-xs text-slate-500">
                        Tài liệu thỏa thuận hợp tác, giấy ủy quyền hoặc căn cứ pháp lý kèm theo (nếu có).
                      </span>
                      <Button
                        size="small"
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => setDocModalOpen(true)}
                        className="bg-[#0D9488] border-none rounded-lg"
                      >
                        Đính kèm tài liệu
                      </Button>
                    </div>

                    <Table
                      dataSource={org.documents || []}
                      columns={docColumns}
                      rowKey="_id"
                      pagination={false}
                      size="small"
                      scroll={{ x: 600 }}
                      locale={{
                        emptyText: (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="Chưa có tài liệu pháp lý đính kèm."
                          />
                        ),
                      }}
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
      key: "members",
      label: (
        <span className="font-medium">
          <TeamOutlined className="mr-1.5" />
          Quản lý đơn vị (MANAGER)
        </span>
      ),
      children: (
        <div className="space-y-4 pt-2">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <span className="text-xs sm:text-sm text-slate-600">
              Mỗi nhà trường chỉ có một tài khoản MANAGER đang hoạt động. Khi thay thế MANAGER, tài khoản cũ được thu hồi quyền và giữ nguyên toàn bộ lịch sử.
            </span>
            <Button
              type="primary"
              icon={<UserAddOutlined />}
              onClick={() => setInviteModalOpen(true)}
              className="bg-[#0D9488] hover:!bg-[#0F766E] border-none rounded-lg"
            >
              {(membersData?.items || []).some(
                (m: any) => m.memberRole === "MANAGER" && ["ACTIVE", "INVITED", "SUSPENDED"].includes(m.status)
              )
                ? "Thay thế MANAGER"
                : "Cấp tài khoản MANAGER"}
            </Button>
          </div>

          <Table
            dataSource={membersData?.items || []}
            columns={memberColumns}
            rowKey="id"
            loading={membersLoading}
            pagination={false}
            scroll={{ x: 680 }}
          />
        </div>
      ),
    },
    {
      key: "audit",
      label: (
        <span className="font-medium">
          <HistoryOutlined className="mr-1.5" />
          Lịch sử hoạt động
        </span>
      ),
      children: (
        <div className="pt-2">
          {logsLoading ? (
            <Skeleton active />
          ) : !auditLogs || auditLogs.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có lịch sử hoạt động." />
          ) : (
            <Timeline
              className="mt-3"
              items={auditLogs.map((log) => ({
                color: log.action.includes("ACTIVATED")
                  ? "green"
                  : log.action.includes("SUSPENDED") || log.action.includes("REVOKED")
                  ? "red"
                  : "blue",
                children: (
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#163B40]">
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </span>
                      <span className="text-xs text-slate-400">
                        {new Date(log.createdAt).toLocaleString("vi-VN")}
                      </span>
                    </div>
                    {typeof log.afterState?.reason === "string" && (
                      <div className="text-xs text-slate-600 mt-0.5">{log.afterState.reason}</div>
                    )}
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Thực hiện bởi: {log.actorAdminId?.email || "Quản trị viên hệ thống"}
                    </div>
                  </div>
                ),
              }))}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5 pb-10">
      <AdminPageHero
        icon={<BankOutlined />}
        title={org.name}
        crumb={org.name}
        parents={[{ label: "Đối tác xác minh", to: "/admin/verification-organizations" }]}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <span className="font-mono text-xs font-semibold text-[#0F766E] bg-[#E5F5F1] px-2.5 py-0.5 rounded-full">
              {org.code}
            </span>
            <Tag color={statusConfig.color} className="m-0 font-medium rounded-full px-2.5">
              {statusConfig.label}
            </Tag>
          </div>
        }
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate("/admin/verification-organizations")}
              className="rounded-xl"
            >
              Danh sách
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => refetch()} className="rounded-xl">
              Làm mới
            </Button>

            {!org.qualificationVerified && org.status !== "INACTIVE" && (
              <Button
                type="primary"
                icon={<SafetyCertificateOutlined />}
                className="bg-[#0D9488] hover:!bg-[#0F766E] rounded-xl font-semibold"
                onClick={() => setQualificationModalOpen(true)}
              >
                Xác nhận tư cách pháp lý
              </Button>
            )}

            {org.qualificationVerified && (
              <Tag color="cyan" className="py-1 px-2.5 font-medium flex items-center gap-1 rounded-full m-0">
                <CheckCircleOutlined /> Đã xác nhận tư cách hợp tác
              </Tag>
            )}

            {org.status === "DRAFT" && (
              <Popconfirm
                title="Gửi hồ sơ tổ chức để xác minh?"
                onConfirm={() => submitVerifyMutation.mutate()}
              >
                <Button type="default" icon={<SendOutlined />} className="rounded-xl">
                  Gửi xác minh
                </Button>
              </Popconfirm>
            )}

            {(org.status === "PENDING_VERIFICATION" || (org.status === "DRAFT" && org.qualificationVerified)) && (
              <Tooltip
                title={
                  !org.qualificationVerified
                    ? "Cần Quản trị viên xác nhận tư cách pháp lý trước khi kích hoạt"
                    : (org.scopes?.filter((s) => s.status === "ACTIVE").length || 0) === 0
                    ? "Cần ít nhất 1 phạm vi hoạt động có hiệu lực"
                    : (org.memberStats?.managers || 0) === 0
                    ? "Cần ít nhất 1 Trưởng nhóm đã kích hoạt tài khoản"
                    : undefined
                }
              >
                <Popconfirm
                  title="Kích hoạt đối tác xác minh này?"
                  description="Đơn vị cần có tư cách pháp lý hợp lệ, ít nhất 1 phạm vi và 1 Trưởng nhóm đang hoạt động."
                  disabled={
                    !org.qualificationVerified ||
                    (org.scopes?.filter((s) => s.status === "ACTIVE").length || 0) === 0 ||
                    (org.memberStats?.managers || 0) === 0
                  }
                  onConfirm={() => activateMutation.mutate()}
                >
                  <Button
                    type="primary"
                    icon={<CheckCircleOutlined />}
                    className="bg-[#0D9488] hover:bg-[#0B746C] disabled:opacity-50 rounded-xl font-semibold"
                    disabled={
                      !org.qualificationVerified ||
                      (org.scopes?.filter((s) => s.status === "ACTIVE").length || 0) === 0 ||
                      (org.memberStats?.managers || 0) === 0
                    }
                    loading={activateMutation.isPending}
                  >
                    Kích hoạt tổ chức
                  </Button>
                </Popconfirm>
              </Tooltip>
            )}

            {org.status === "ACTIVE" && (
              <>
                <Button
                  icon={<PauseCircleOutlined />}
                  className="text-amber-600 border-amber-300 hover:bg-amber-50 rounded-xl"
                  onClick={() => setSuspendModalOpen(true)}
                >
                  Tạm đình chỉ
                </Button>
                <Button
                  danger
                  icon={<StopOutlined />}
                  onClick={() => setInactivateModalOpen(true)}
                  className="rounded-xl"
                >
                  Ngừng hợp tác
                </Button>
              </>
            )}

            {org.status === "SUSPENDED" && (
              <>
                <Popconfirm
                  title="Mở lại hoạt động cho tổ chức?"
                  onConfirm={() => reactivateMutation.mutate()}
                >
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    className="bg-[#0D9488] rounded-xl font-semibold"
                    loading={reactivateMutation.isPending}
                  >
                    Mở lại hoạt động
                  </Button>
                </Popconfirm>
                <Button
                  danger
                  icon={<StopOutlined />}
                  onClick={() => setInactivateModalOpen(true)}
                  className="rounded-xl"
                >
                  Ngừng hợp tác
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Main Content Tabs */}
      <Card className="rounded-2xl border-[#D6E5E2] shadow-sm">
        <Tabs defaultActiveKey="overview" items={items} />
      </Card>

      {/* Direct Provision / Replace MANAGER Modal */}
      <Modal
        title={
          (membersData?.items || []).some(
            (m: any) => m.memberRole === "MANAGER" && ["ACTIVE", "INVITED", "SUSPENDED"].includes(m.status)
          )
            ? "Thay thế người quản lý (MANAGER)"
            : "Cấp tài khoản người quản lý (MANAGER)"
        }
        open={inviteModalOpen}
        onCancel={() => setInviteModalOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          form={inviteForm}
          layout="vertical"
          initialValues={{ memberRole: "MANAGER" }}
          onFinish={(values) => inviteMemberMutation.mutate(values)}
        >
          <Form.Item
            label="Họ và tên người phụ trách"
            name="fullName"
            rules={[{ required: true, message: "Nhập họ tên" }]}
          >
            <Input placeholder="VD: Nguyễn Văn Quản Lý" />
          </Form.Item>

          <Form.Item
            label="Email đăng nhập"
            name="email"
            rules={[
              { required: true, message: "Nhập email" },
              { type: "email", message: "Email không hợp lệ" },
            ]}
          >
            <Input placeholder="quanly@truonghoc.edu.vn" />
          </Form.Item>

          <Form.Item
            label="Mật khẩu tạm thời (để đăng nhập ngay)"
            name="temporaryPassword"
            rules={[
              {
                validator: (_, value) => {
                  if (!value || String(value).length >= 8) return Promise.resolve();
                  return Promise.reject(new Error("Mật khẩu tạm thời tối thiểu 8 ký tự"));
                },
              },
            ]}
            extra="Nhập mật khẩu tạm thời để cấp tài khoản dùng ngay tại trang đăng nhập (người quản lý sẽ đổi mật khẩu lần đầu). Để trống nếu muốn tạo liên kết mời."
          >
            <Input.Password placeholder="Tối thiểu 8 ký tự (VD: Ed@Manager123)" />
          </Form.Item>

          <Form.Item label="Số điện thoại (không bắt buộc)" name="phone">
            <Input placeholder="090.xxx.xxxx" />
          </Form.Item>

          {(membersData?.items || []).some(
            (m: any) => m.memberRole === "MANAGER" && ["ACTIVE", "INVITED", "SUSPENDED"].includes(m.status)
          ) && (
            <Form.Item label="Lý do thay thế (không bắt buộc)" name="reason">
              <Input placeholder="VD: Thay đổi cán bộ phụ trách học bổng của nhà trường" />
            </Form.Item>
          )}

          <div className="flex justify-end gap-2 mt-4">
            <Button onClick={() => setInviteModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={inviteMemberMutation.isPending}
              className="bg-[#0D9488]"
            >
              {(membersData?.items || []).some(
                (m: any) => m.memberRole === "MANAGER" && ["ACTIVE", "INVITED", "SUSPENDED"].includes(m.status)
              )
                ? "Xác nhận thay thế MANAGER"
                : "Cấp tài khoản MANAGER"}
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Add Scope Modal */}
      <Modal
        title="Thêm phạm vi phụ trách cho đơn vị"
        open={scopeModalOpen}
        onCancel={() => {
          setScopeModalOpen(false);
          scopeForm.resetFields();
        }}
        footer={null}
        destroyOnClose
      >
        <Form
          form={scopeForm}
          layout="vertical"
          initialValues={{ scopeType: "RESIDENCE", coverage: "ENTIRE_PROVINCE" }}
          onFinish={(values) => addScopeMutation.mutate(values)}
        >
          <Form.Item label="Loại phạm vi" name="scopeType" rules={[{ required: true }]}>
            <Select>
              {Object.entries(VERIFICATION_SCOPE_TYPE_LABELS).map(([k, v]) => (
                <Option key={k} value={k}>
                  {v}
                </Option>
              ))}
            </Select>
          </Form.Item>

          {watchedScopeType === "RESIDENCE" && (
            <>
              <Form.Item
                label="Tỉnh / Thành phố"
                required
              >
                <ProvinceSelect
                  value={watchedScopeProvinceCode}
                  onChange={(code, province) => {
                    scopeForm.setFieldsValue({
                      provinceCode: code,
                      provinceName: province?.name || "",
                      wardCodes: [],
                    });
                  }}
                />
              </Form.Item>

              <Form.Item
                name="provinceCode"
                hidden
                rules={[{ required: true, message: "Vui lòng chọn tỉnh/thành phố" }]}
              >
                <Input />
              </Form.Item>
              <Form.Item name="provinceName" hidden>
                <Input />
              </Form.Item>

              <Form.Item
                label="Phạm vi địa bàn trong tỉnh"
                name="coverage"
                rules={[{ required: true }]}
              >
                <Radio.Group>
                  <Radio value="ENTIRE_PROVINCE">Toàn bộ tỉnh / thành phố</Radio>
                  <Radio value="SELECTED_WARDS">Chỉ một số Xã / Phường cụ thể</Radio>
                </Radio.Group>
              </Form.Item>

              {watchedScopeCoverage === "SELECTED_WARDS" && (
                <Form.Item
                  label="Danh sách Xã / Phường phụ trách"
                  name="wardCodes"
                  rules={[{ required: true, message: "Vui lòng chọn ít nhất 1 xã/phường" }]}
                >
                  <WardSelect
                    provinceCode={watchedScopeProvinceCode}
                    mode="multiple"
                    disabled={!watchedScopeProvinceCode}
                    placeholder={
                      watchedScopeProvinceCode
                        ? "Chọn một hoặc nhiều xã/phường"
                        : "Vui lòng chọn tỉnh/thành trước"
                    }
                  />
                </Form.Item>
              )}
            </>
          )}
          {watchedScopeType === "SCHOOL" && (
            <Form.Item
              label="Danh sách trường học (mỗi dòng một tên trường)"
              name="schoolNamesRaw"
              rules={[{ required: true, message: "Nhập danh sách trường" }]}
            >
              <Input.TextArea
                rows={3}
                placeholder="VD: THPT Chuyên Lê Hồng Phong&#10;THCS Nguyễn Du"
              />
            </Form.Item>
          )}
          {watchedScopeType === "MANUAL_ONLY" && (
            <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800">
              Phạm vi này không tự động gợi ý theo địa bàn. Đơn vị sẽ chỉ nhận các hồ sơ do Admin chỉ định thủ công.
            </div>
          )}

          <Form.Item label="Ghi chú phạm vi (tùy chọn)" name="notes">
            <Input placeholder="Ghi chú thẩm quyền hoặc địa bàn đặc thù" />
          </Form.Item>

          <div className="flex justify-end gap-2 mt-4">
            <Button onClick={() => setScopeModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={addScopeMutation.isPending}
              className="bg-[#0D9488]"
            >
              Lưu phạm vi
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Add Document Modal */}
      <Modal
        title="Đính kèm tài liệu pháp lý / Thỏa thuận"
        open={docModalOpen}
        onCancel={() => setDocModalOpen(false)}
        footer={null}
        destroyOnClose
      >
        <Form
          form={docForm}
          layout="vertical"
          initialValues={{ documentType: "COOPERATION_AGREEMENT" }}
          onFinish={(values) => addDocMutation.mutate(values)}
        >
          <Form.Item label="Loại tài liệu" name="documentType" rules={[{ required: true }]}>
            <Select>
              {Object.entries(VERIFICATION_DOC_TYPE_LABELS).map(([k, v]) => (
                <Option key={k} value={k}>
                  {v}
                </Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item label="Tiêu đề tài liệu" name="title" rules={[{ required: true }]}>
            <Input placeholder="VD: Thỏa thuận hợp tác xác minh năm 2026" />
          </Form.Item>

          <Form.Item
            label="Mã tài liệu lưu trữ"
            name="storageKey"
            rules={[{ required: true, message: "Vui lòng nhập mã lưu trữ hoặc đường dẫn tài liệu" }]}
          >
            <Input placeholder="Nhập mã lưu trữ tài liệu nội bộ..." />
          </Form.Item>

          <Form.Item label="Ghi chú tài liệu" name="notes">
            <Input placeholder="Ghi chú hiệu lực hoặc số văn bản" />
          </Form.Item>

          <div className="flex justify-end gap-2 mt-4">
            <Button onClick={() => setDocModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={addDocMutation.isPending}
              className="bg-[#0D9488]"
            >
              Đính kèm
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Suspend Modal */}
      <Modal
        title="Tạm đình chỉ đối tác xác minh"
        open={suspendModalOpen}
        onCancel={() => setSuspendModalOpen(false)}
        footer={null}
      >
        <Form
          form={reasonForm}
          layout="vertical"
          onFinish={(vals) => suspendMutation.mutate(vals.reason)}
        >
          <Form.Item
            label="Lý do tạm đình chỉ"
            name="reason"
            rules={[{ required: true, message: "Vui lòng nhập lý do" }]}
          >
            <Input.TextArea rows={3} placeholder="Nêu rõ lý do đình chỉ hoạt động..." />
          </Form.Item>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setSuspendModalOpen(false)}>Hủy</Button>
            <Button danger type="primary" htmlType="submit" loading={suspendMutation.isPending}>
              Xác nhận tạm đình chỉ
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Inactivate Modal */}
      <Modal
        title="Ngừng hợp tác vĩnh viễn"
        open={inactivateModalOpen}
        onCancel={() => setInactivateModalOpen(false)}
        footer={null}
      >
        <Form
          form={reasonForm}
          layout="vertical"
          onFinish={(vals) => deactivateMutation.mutate(vals.reason)}
        >
          <Form.Item
            label="Lý do ngừng hợp tác"
            name="reason"
            rules={[{ required: true, message: "Vui lòng nhập lý do" }]}
          >
            <Input.TextArea rows={3} placeholder="Nêu rõ lý do chấm dứt thỏa thuận hợp tác..." />
          </Form.Item>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setInactivateModalOpen(false)}>Hủy</Button>
            <Button danger type="primary" htmlType="submit" loading={deactivateMutation.isPending}>
              Xác nhận ngừng hợp tác
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Qualification Verification Modal */}
      <Modal
        title="Xác nhận tư cách pháp lý & thỏa thuận hợp tác"
        open={qualificationModalOpen}
        onCancel={() => {
          setQualificationModalOpen(false);
          qualificationForm.resetFields();
        }}
        footer={null}
        destroyOnClose
      >
        <Form
          form={qualificationForm}
          layout="vertical"
          onFinish={(vals) => verifyQualificationMutation.mutate(vals)}
          className="mt-4"
        >
          <Form.Item
            label="Căn cứ pháp lý / Quyết định hợp tác"
            name="qualificationBasis"
            rules={[{ required: true, message: "Vui lòng nhập căn cứ xác nhận" }]}
          >
            <Input placeholder="Ví dụ: Quyết định số 123/QĐ-UBND hoặc Thỏa thuận số 456/TT-EDUNITY" />
          </Form.Item>

          <Form.Item label="Ghi chú thẩm định" name="notes">
            <Input.TextArea rows={3} placeholder="Ghi chú thêm về tính pháp lý hoặc biên bản làm việc..." />
          </Form.Item>

          <div className="flex justify-end gap-2">
            <Button onClick={() => setQualificationModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={verifyQualificationMutation.isPending}
              className="bg-[#0D9488]"
            >
              Xác nhận tư cách
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Invitation Link & Login Guide Modal */}
      <Modal
        title={
          resendResult?.isNewInvite
            ? "Đã tạo liên kết kích hoạt tài khoản nhân sự"
            : "Đã tạo mã mời mới"
        }
        open={Boolean(resendResult)}
        onCancel={() => setResendResult(null)}
        footer={[
          <Button key="close" type="primary" className="bg-[#0D9488]" onClick={() => setResendResult(null)}>
            Đóng
          </Button>,
        ]}
      >
        {resendResult && (
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-600 m-0">
              Liên kết kích hoạt đã được cấp cho email{" "}
              <strong className="text-gray-900">{resendResult.email}</strong>
              {resendResult.role ? ` (${resendResult.role === "MANAGER" ? "Trưởng nhóm" : "Chuyên viên xác minh"})` : ""}.
            </p>
            <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
              <span className="text-xs text-gray-500 block mb-1">Đường dẫn kích hoạt tài khoản:</span>
              <div className="font-mono text-xs text-teal-700 break-all select-all">
                {`${window.location.origin}/verifier-invitations/accept?token=${resendResult.token}`}
              </div>
            </div>
            <Button
              type="dashed"
              block
              onClick={() => {
                navigator.clipboard.writeText(
                  `${window.location.origin}/verifier-invitations/accept?token=${resendResult.token}`
                );
                message.success("Đã sao chép liên kết kích hoạt!");
              }}
            >
              Sao chép liên kết kích hoạt
            </Button>
            <Alert
              type="info"
              showIcon
              title="Hướng dẫn nhân sự đăng nhập"
              description={
                <div className="text-xs space-y-1">
                  <div>1. Mở đường dẫn kích hoạt ở trên để đặt mật khẩu mới.</div>
                  <div>2. Truy cập trang đăng nhập tại <strong>{window.location.origin}/login</strong> bằng email & mật khẩu đã đặt.</div>
                  <div>3. Sau khi đăng nhập, hệ thống tự động mở Cổng đối tác xác minh.</div>
                </div>
              }
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
