import { useState, useEffect, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate, Link } from "react-router-dom";
import {
  ConfigProvider,
  Badge,
  Avatar,
  Dropdown,
  Tooltip,
  Alert,
  Button,
  Modal,
  Form,
  Input,
  App as AntdApp,
} from "antd";
import {
  DashboardOutlined,
  BankOutlined,
  UserOutlined,
  LogoutOutlined,
  MenuUnfoldOutlined,
  MenuFoldOutlined,
  LockOutlined,
  DownOutlined,
  SolutionOutlined,
  FolderOpenOutlined,
  GiftOutlined,
  MailOutlined,
  BellOutlined,
} from "@ant-design/icons";
import { adminThemeConfig } from "./admin/adminTheme";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { usePermissions } from "../../features/family/permissions";
import BrandLogo from "../branding/BrandLogo";
import { useQuery } from "@tanstack/react-query";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import { changePassword, logoutUser } from "../../services/auth.service";
import { AdminStatusBadge } from "../admin";
import { ROLE_BADGE_MAP } from "../../features/verifier/utils/verifierLabels";
import { NotificationPopover } from "../../features/notifications/components/NotificationPopover";
import { useMessageRealtime } from "../../features/messages/MessageRealtimeContext";

function resolveSelectedMenuKey(pathname: string): string {
  if (pathname === ROUTES.VERIFIER.HOME || pathname === ROUTES.VERIFIER.DASHBOARD) {
    return ROUTES.VERIFIER.HOME;
  }
  return pathname.replace(/\/$/, "");
}

interface VerifierNavItem {
  key: string;
  label: string;
  icon: ReactNode;
  path: string;
  permission?: string;
}

interface VerifierNavGroup {
  groupTitle: string;
  items: VerifierNavItem[];
}

export default function VerifierLayout() {
  const { can } = usePermissions();
  const canUseDossiers = can("verifier.dossiers");
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );
  const [collapsed, setCollapsed] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordForm] = Form.useForm();
  const { message } = AntdApp.useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout, updateUser } = useAuthStore();
  const { unreadTotal } = useMessageRealtime();

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      if (mobile) {
        setCollapsed(true);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`, { replace: true });
      return;
    }
    if (user.role !== "VERIFIER" && user.role !== "ADMIN") {
      navigate("/", { replace: true });
    }
  }, [isAuthenticated, user, navigate, location.pathname]);

  const { data: verifierInfo, error: verifierMeError } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
    enabled: Boolean(isAuthenticated && (user?.role === "VERIFIER" || user?.role === "ADMIN")),
    retry: false,
  });

  const isStaffRetired =
    (verifierMeError as any)?.code === "VERIFIER_STAFF_RETIRED" ||
    (verifierMeError as any)?.response?.data?.code === "VERIFIER_STAFF_RETIRED" ||
    verifierInfo?.member?.memberRole === "STAFF";

  const org = verifierInfo?.organization;
  const member = verifierInfo?.member;
  const verifierUser = verifierInfo?.user;
  const isSuspended = verifierInfo?.isOrgSuspended || org?.status === "SUSPENDED";
  const roleBadge = member?.memberRole ? ROLE_BADGE_MAP[member.memberRole] : null;
  const displayName =
    verifierUser?.verifierProfile?.fullName || user?.fullName || user?.email || "Cán bộ xác minh";
  const displayPosition =
    member?.position || verifierUser?.verifierProfile?.position || roleBadge?.label || "Cán bộ xác minh";
  const selectedKey = resolveSelectedMenuKey(location.pathname);

  const navGroups: VerifierNavGroup[] = [
    {
      groupTitle: "TỔNG QUAN",
      items: [{ key: ROUTES.VERIFIER.HOME, label: "Tổng quan", icon: <DashboardOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.HOME }],
    },
    {
      groupTitle: "QUẢN LÝ HỌC BỔNG",
      items: [
        { key: ROUTES.VERIFIER.CAMPAIGNS, label: "Chiến dịch được phân bổ", icon: <FolderOpenOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.CAMPAIGNS, permission: "verifier.dossiers" },
        { key: ROUTES.VERIFIER.NOMINATIONS, label: "Danh sách học sinh đề cử", icon: <SolutionOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.NOMINATIONS, permission: "verifier.dossiers" },
        { key: ROUTES.VERIFIER.AWARD_RESULTS, label: "Kết quả cấp học bổng", icon: <GiftOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.AWARD_RESULTS, permission: "verifier.dossiers" },
      ],
    },
    {
      groupTitle: "TƯƠNG TÁC",
      items: [
        { key: ROUTES.VERIFIER.MESSAGES, label: "Hộp thư", icon: <MailOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.MESSAGES },
        { key: ROUTES.VERIFIER.NOTIFICATIONS, label: "Thông báo", icon: <BellOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.NOTIFICATIONS },
      ],
    },
    {
      groupTitle: "TÀI KHOẢN",
      items: [
        { key: ROUTES.VERIFIER.ORGANIZATION, label: "Thông tin nhà trường", icon: <BankOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.ORGANIZATION },
        { key: ROUTES.VERIFIER.PROFILE, label: "Tài khoản cá nhân", icon: <UserOutlined className="text-[17px]" />, path: ROUTES.VERIFIER.PROFILE },
      ],
    },
  ];

  if (!isAuthenticated || !user || (user.role !== "VERIFIER" && user.role !== "ADMIN")) {
    return null;
  }

  const handleLogout = async () => {
    try {
      const { refreshToken } = useAuthStore.getState();
      await logoutUser(refreshToken);
    } catch {
      // Ignore
    } finally {
      logout();
      navigate(ROUTES.AUTH.LOGIN, { replace: true });
    }
  };

  const handleForceChangePassword = async () => {
    try {
      const vals = await passwordForm.validateFields();
      setChangingPassword(true);
      const res = await changePassword(vals.currentPassword, vals.newPassword);
      updateUser({ ...res.user, mustChangePassword: false });
      passwordForm.resetFields();
      message.success("Đã đổi mật khẩu thành công! Bạn có thể bắt đầu làm việc.");
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.message || "Đổi mật khẩu thất bại. Vui lòng kiểm tra lại mật khẩu tạm thời.");
    } finally {
      setChangingPassword(false);
    }
  };

  const userMenuItems = [
    {
      key: "summary",
      label: (
        <div className="px-1 py-1">
          <div className="text-xs font-bold text-[#163B40]">{displayName}</div>
          <div className="text-[11px] text-[#64748B]">{verifierUser?.email || user?.email}</div>
          {roleBadge && (
            <div className="mt-1.5">
              <AdminStatusBadge label={roleBadge.label} type={roleBadge.type} />
            </div>
          )}
        </div>
      ),
      disabled: true,
    },
    { type: "divider" as const },
    {
      key: "profile",
      label: <Link to={ROUTES.VERIFIER.PROFILE}>Hồ sơ cá nhân</Link>,
      icon: <UserOutlined />,
    },
    { type: "divider" as const },
    {
      key: "logout",
      label: "Đăng xuất",
      icon: <LogoutOutlined />,
      danger: true,
      onClick: handleLogout,
    },
  ];

  const currentMarginLeft = isMobile ? 0 : collapsed ? 80 : 288;

  return (
    <ConfigProvider theme={adminThemeConfig}>
      <div className="min-h-screen bg-[#F5FAF9] text-[#163B40] flex overflow-x-hidden font-sans">
        {/* School portal sidebar follows the Admin sidebar's visual system. */}
        <aside
          className={`fixed top-0 left-0 h-screen z-50 flex flex-col bg-[#F0F8F6] border-r border-[#D6E5E2] shadow-[0_1px_8px_rgba(13,148,136,0.06)] transition-all duration-300 overflow-hidden ${
            isMobile
              ? collapsed
                ? "-translate-x-full w-72 pointer-events-none invisible"
                : "translate-x-0 w-72"
              : collapsed
              ? "w-20"
              : "w-72"
          }`}
        >
          <div className="h-16 px-4 flex items-center justify-between border-b border-[#D6E5E2] bg-[#F0F8F6] shrink-0">
            <Link
              to={ROUTES.VERIFIER.HOME}
              className={`flex items-center gap-2.5 min-w-0 ${collapsed && !isMobile ? "mx-auto" : ""}`}
            >
              {collapsed && !isMobile ? (
                <BrandLogo variant="icon" className="w-9 h-9 object-contain" />
              ) : (
                <BrandLogo className="w-36 h-auto object-contain shrink-0" />
              )}
              {(!collapsed || isMobile) && (
                <div className="flex flex-col min-w-0">
                  <span className="text-[10px] font-bold text-[#0F766E] tracking-wide uppercase mt-1 truncate">
                    Cổng nhà trường
                  </span>
                </div>
              )}
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4 custom-admin-scrollbar">
            {navGroups.map((group) => {
              const items = group.items.filter((item) => !item.permission || canUseDossiers);
              if (!items.length) return null;
              return (
                <div key={group.groupTitle} className="space-y-1">
                  {!collapsed && <span className="px-2 text-[11px] font-bold uppercase tracking-wider text-[#0F766E] block mb-1">{group.groupTitle}</span>}
                  {items.map((item) => {
                    const active = selectedKey === item.key || location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
                    const unreadBadge = item.key === ROUTES.VERIFIER.MESSAGES && unreadTotal > 0
                      ? <span className="inline-flex min-w-5 items-center justify-center rounded-full border border-[#99F6E4] bg-[#CCFBF1] px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#0F766E]">{unreadTotal > 99 ? "99+" : unreadTotal}</span>
                      : null;
                    const content = (
                      <Link
                        key={item.key}
                        to={item.path}
                        onClick={() => { if (isMobile) setCollapsed(true); }}
                        className={`relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
                          active
                            ? "bg-[#CCFBF1] text-[#0F766E] font-bold shadow-xs before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3.5px] before:bg-[#0D9488] before:rounded-r-full"
                            : "text-[#334155] hover:bg-[#E5F5F1] hover:text-[#0F766E]"
                        } ${collapsed ? "justify-center px-0" : ""}`}
                      >
                        <span className={`flex shrink-0 items-center justify-center ${active ? "text-[#0F766E]" : "text-[#64748B]"}`}>
                          {item.icon}
                        </span>
                        {!collapsed && <span className="flex min-w-0 flex-1 items-center justify-between gap-2"><span className="truncate">{item.label}</span>{unreadBadge}</span>}
                        {collapsed && unreadBadge && <span className="absolute right-1 top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-[#0D9488] px-1 text-[9px] font-bold leading-4 text-white">{unreadTotal > 99 ? "99+" : unreadTotal}</span>}
                      </Link>
                    );
                    return collapsed ? <Tooltip key={item.key} placement="right" title={item.label}>{content}</Tooltip> : content;
                  })}
                </div>
              );
            })}
          </div>

          <div className="shrink-0 border-t border-[#D6E5E2] bg-[#E5F5F1] p-3">
            {collapsed && !isMobile ? (
              <div className="flex flex-col items-center gap-2">
                <Tooltip placement="right" title={`${displayName} · ${verifierUser?.email || user?.email || ""}`}>
                  <Avatar size={32} src={verifierUser?.verifierProfile?.avatarUrl || user?.avatarUrl}
                    icon={!verifierUser?.verifierProfile?.avatarUrl && !user?.avatarUrl && <UserOutlined />}
                    className="border border-[#99F6E4] bg-[#0D9488]" />
                </Tooltip>
                <Tooltip placement="right" title="Đăng xuất">
                  <button onClick={handleLogout} className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-rose-50 hover:text-rose-600"><LogoutOutlined className="text-sm" /></button>
                </Tooltip>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <Avatar size={36} src={verifierUser?.verifierProfile?.avatarUrl || user?.avatarUrl}
                  icon={!verifierUser?.verifierProfile?.avatarUrl && !user?.avatarUrl && <UserOutlined />}
                  className="shrink-0 border border-[#99F6E4] bg-[#0D9488]" />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-xs font-bold leading-tight text-[#163B40]">{displayName}</p>
                  <p className="m-0 mt-0.5 truncate text-[11px] leading-tight text-[#64748B]">{verifierUser?.email || user?.email}</p>
                </div>
                <Tooltip title="Đăng xuất">
                  <button onClick={handleLogout} className="shrink-0 rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-rose-50 hover:text-rose-600"><LogoutOutlined className="text-sm" /></button>
                </Tooltip>
              </div>
            )}
          </div>
        </aside>

        {/* Mobile Backdrop */}
        {isMobile && !collapsed && (
          <div
            onClick={() => setCollapsed(true)}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-40 transition-opacity"
          />
        )}

        {/* Main Column */}
        <div
          style={{ marginLeft: currentMarginLeft, transition: "margin-left 0.2s ease-in-out" }}
          className="flex-1 flex flex-col min-h-screen min-w-0"
        >
          {/* Balanced Top Header matching AdminHeader */}
          <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xl border-b border-[#D6E5E2] px-4 sm:px-6 flex items-center justify-between gap-4 shadow-[0_1px_8px_rgba(13,148,136,0.04)]">
            {/* Left: Sidebar Toggle + Organization Context */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setCollapsed(!collapsed)}
                className="p-2 rounded-xl text-[#64748B] hover:text-[#0F766E] hover:bg-[#E5F5F1] transition-colors shrink-0 cursor-pointer"
                title={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
              >
                {collapsed ? (
                  <MenuUnfoldOutlined className="text-lg block" />
                ) : (
                  <MenuFoldOutlined className="text-lg block" />
                )}
              </button>

              {org ? (
                <Link
                  to={ROUTES.VERIFIER.ORGANIZATION}
                  className="inline-flex items-center gap-2 bg-[#F5FAF9] hover:bg-[#E5F5F1] border border-[#D6E5E2] px-3 py-1.5 rounded-xl transition-colors min-w-0"
                >
                  <BankOutlined className="text-[#0D9488] text-sm shrink-0" />
                  <span className="text-xs sm:text-[13px] font-bold text-[#163B40] truncate max-w-[200px] sm:max-w-[340px]">
                    {org.name}
                  </span>
                </Link>
              ) : (
                <span className="text-xs text-[#64748B]">Đang tải thông tin đơn vị...</span>
              )}
            </div>

            {/* Right: Role pill + Notifications + User Account */}
            <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
              {roleBadge && (
                <div className="hidden md:flex items-center">
                  <AdminStatusBadge label={roleBadge.label} type={roleBadge.type} />
                </div>
              )}

              <div className="flex items-center">
                <NotificationPopover />
              </div>

              <Button
                type="text"
                aria-label="Hộp thư"
                onClick={() => navigate(ROUTES.VERIFIER.MESSAGES)}
                icon={<Badge count={unreadTotal} overflowCount={99}><MailOutlined /></Badge>}
              />

              <div className="h-6 w-[1px] bg-[#D6E5E2] hidden sm:block" />

              <Dropdown menu={{ items: userMenuItems }} trigger={["click"]} placement="bottomRight">
                <div className="flex items-center gap-2.5 cursor-pointer px-2 py-1 rounded-xl hover:bg-[#E5F5F1] transition-colors">
                  <Avatar
                    size={34}
                    className="bg-[#0D9488] text-white border border-[#99F6E4] shrink-0 font-bold"
                    icon={!verifierUser?.verifierProfile?.avatarUrl && !user?.avatarUrl && <UserOutlined />}
                    src={verifierUser?.verifierProfile?.avatarUrl || user?.avatarUrl}
                  >
                    {displayName.charAt(0).toUpperCase()}
                  </Avatar>
                  <div className="hidden sm:flex flex-col text-left leading-tight">
                    <span className="text-xs font-bold text-[#163B40] truncate max-w-[140px]">
                      {displayName}
                    </span>
                    <span className="text-[11px] text-[#64748B] font-medium truncate max-w-[140px] mt-0.5">
                      {displayPosition}
                    </span>
                  </div>
                  <DownOutlined className="text-[10px] text-[#64748B] hidden sm:block" />
                </div>
              </Dropdown>
            </div>
          </header>

          {/* Suspended Alert Banner */}
          {isSuspended && (
            <div className="px-4 sm:px-6 lg:px-8 pt-4 max-w-[1440px] w-full mx-auto">
              <Alert
                type="warning"
                showIcon
                className="rounded-2xl"
                title="Tổ chức xác minh đang tạm đình chỉ hoạt động"
                description={
                  <span>
                    Đơn vị đang tạm dừng hoạt động theo quyết định của Quản trị viên Edunity.
                    {org?.suspensionReason ? ` Lý do: ${org.suspensionReason}.` : ""} Các thao tác
                    xét duyệt hồ sơ tạm thời bị khóa.
                  </span>
                }
              />
            </div>
          )}

          {/* Main Page Content */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto overflow-x-hidden">
            {isStaffRetired ? (
              <div className="max-w-xl mx-auto mt-10">
                <Alert
                  type="warning"
                  showIcon
                  className="rounded-2xl"
                  title="Quyền truy cập đã ngừng sử dụng"
                  description="Vai trò chuyên viên không còn được sử dụng trong quy trình học bổng mới. Vui lòng liên hệ quản trị viên."
                  action={
                    <Button type="primary" danger onClick={handleLogout} className="rounded-lg">
                      Đăng xuất
                    </Button>
                  }
                />
              </div>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>

      {/* First-login Mandatory Temporary Password Change Modal */}
      <Modal
        open={Boolean(user?.mustChangePassword)}
        closable={false}
        mask={{ closable: false }}
        keyboard={false}
        title={
          <div className="flex items-center gap-2 text-[#163B40]">
            <LockOutlined className="text-[#0D9488]" />
            <span>Đổi mật khẩu tạm thời lần đầu</span>
          </div>
        }
        footer={null}
      >
        <Alert
          type="info"
          showIcon
          className="mb-4 text-xs rounded-xl"
          title="Vì lý do bảo mật, bạn cần đổi mật khẩu tạm thời do Quản trị viên cấp trước khi bắt đầu xác minh hồ sơ."
        />
        <Form form={passwordForm} layout="vertical" onFinish={handleForceChangePassword}>
          <Form.Item
            label="Mật khẩu tạm thời hiện tại"
            name="currentPassword"
            rules={[{ required: true, message: "Vui lòng nhập mật khẩu tạm thời" }]}
          >
            <Input.Password placeholder="Nhập mật khẩu tạm thời vừa dùng để đăng nhập" />
          </Form.Item>
          <Form.Item
            label="Mật khẩu mới"
            name="newPassword"
            rules={[
              { required: true, message: "Vui lòng nhập mật khẩu mới" },
              { min: 8, message: "Mật khẩu mới phải có ít nhất 8 ký tự" },
            ]}
          >
            <Input.Password placeholder="Tối thiểu 8 ký tự" />
          </Form.Item>
          <Form.Item
            label="Xác nhận mật khẩu mới"
            name="confirmPassword"
            dependencies={["newPassword"]}
            rules={[
              { required: true, message: "Vui lòng nhập lại mật khẩu mới" },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue("newPassword") === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error("Mật khẩu xác nhận không khớp"));
                },
              }),
            ]}
          >
            <Input.Password placeholder="Nhập lại mật khẩu mới" />
          </Form.Item>
          <div className="flex justify-between items-center pt-2">
            <Button onClick={handleLogout} className="rounded-xl">
              Đăng xuất
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={changingPassword}
              className="rounded-xl font-semibold"
            >
              Cập nhật mật khẩu & Tiếp tục
            </Button>
          </div>
        </Form>
      </Modal>
    </ConfigProvider>
  );
}
