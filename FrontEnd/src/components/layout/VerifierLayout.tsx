import { useState, useEffect, useMemo } from "react";
import { Outlet, useLocation, useNavigate, Link } from "react-router-dom";
import {
  ConfigProvider,
  Menu,
  Avatar,
  Dropdown,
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
  TeamOutlined,
  ProfileOutlined,
  UserOutlined,
  LogoutOutlined,
  MenuUnfoldOutlined,
  MenuFoldOutlined,
  SafetyCertificateOutlined,
  LockOutlined,
  DownOutlined,
  SolutionOutlined,
} from "@ant-design/icons";
import { adminThemeConfig } from "./admin/adminTheme";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { usePermissions } from "../../features/family/permissions";
import { LOGO_URL } from "../../data/homeData";
import { useQuery } from "@tanstack/react-query";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import { changePassword, logoutUser } from "../../services/auth.service";
import { AdminStatusBadge } from "../admin";
import { ROLE_BADGE_MAP } from "../../features/verifier/utils/verifierLabels";
import { NotificationPopover } from "../../features/notifications/components/NotificationPopover";

function resolveSelectedMenuKey(pathname: string): string {
  if (pathname === ROUTES.VERIFIER.HOME || pathname === ROUTES.VERIFIER.DASHBOARD) {
    return ROUTES.VERIFIER.HOME;
  }
  if (pathname.startsWith(ROUTES.VERIFIER.NOMINATIONS)) {
    return ROUTES.VERIFIER.NOMINATIONS;
  }
  if (
    pathname.startsWith(ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS) ||
    pathname.startsWith("/verifier/applications") ||
    pathname.startsWith(ROUTES.VERIFIER.REVIEWS) ||
    pathname.startsWith(ROUTES.VERIFIER.BATCHES)
  ) {
    return ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS;
  }
  if (pathname.startsWith(ROUTES.VERIFIER.MEMBERS)) {
    return ROUTES.VERIFIER.MEMBERS;
  }
  if (pathname.startsWith(ROUTES.VERIFIER.ORGANIZATION)) {
    return ROUTES.VERIFIER.ORGANIZATION;
  }
  if (pathname.startsWith(ROUTES.VERIFIER.PROFILE)) {
    return ROUTES.VERIFIER.PROFILE;
  }
  return ROUTES.VERIFIER.HOME;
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

  const { data: verifierInfo } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
    enabled: Boolean(isAuthenticated && (user?.role === "VERIFIER" || user?.role === "ADMIN")),
  });

  const org = verifierInfo?.organization;
  const member = verifierInfo?.member;
  const verifierUser = verifierInfo?.user;
  const isSuspended = verifierInfo?.isOrgSuspended || org?.status === "SUSPENDED";
  const isManager = member?.memberRole === "MANAGER" || user?.role === "ADMIN";
  const roleBadge = member?.memberRole ? ROLE_BADGE_MAP[member.memberRole] : null;
  const displayName =
    verifierUser?.verifierProfile?.fullName || user?.fullName || user?.email || "Cán bộ xác minh";
  const displayPosition =
    member?.position || verifierUser?.verifierProfile?.position || roleBadge?.label || "Cán bộ xác minh";
  const selectedKey = resolveSelectedMenuKey(location.pathname);

  const menuItems = useMemo(() => {
    const unitChildren = [
      ...(isManager
        ? [
            {
              key: ROUTES.VERIFIER.MEMBERS,
              icon: <TeamOutlined className="text-[17px]" />,
              label: <Link to={ROUTES.VERIFIER.MEMBERS}>Nhân sự đơn vị</Link>,
            },
          ]
        : []),
      {
        key: ROUTES.VERIFIER.ORGANIZATION,
        icon: <BankOutlined className="text-[17px]" />,
        label: <Link to={ROUTES.VERIFIER.ORGANIZATION}>Thông tin tổ chức</Link>,
      },
    ];

    return [
      {
        key: ROUTES.VERIFIER.HOME,
        icon: <DashboardOutlined className="text-[17px]" />,
        label: <Link to={ROUTES.VERIFIER.HOME}>Tổng quan</Link>,
      },
      ...(canUseDossiers ? [{
        type: "group" as const,
        label: collapsed ? "" : "QUẢN LÝ HỒ SƠ",
        children: [
          {
            key: ROUTES.VERIFIER.NOMINATIONS,
            icon: <SolutionOutlined className="text-[17px]" />,
            label: <Link to={ROUTES.VERIFIER.NOMINATIONS}>Đề cử học bổng</Link>,
          },
          {
            key: ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS,
            icon: <ProfileOutlined className="text-[17px]" />,
            label: (
              <Link to={ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS}>
                Hồ sơ học bổng
              </Link>
            ),
          },
        ],
      }] : []),
      {
        type: "group" as const,
        label: collapsed ? "" : "QUẢN LÝ ĐƠN VỊ",
        children: unitChildren,
      },
      {
        type: "group" as const,
        label: collapsed ? "" : "TÀI KHOẢN",
        children: [
          {
            key: ROUTES.VERIFIER.PROFILE,
            icon: <UserOutlined className="text-[17px]" />,
            label: <Link to={ROUTES.VERIFIER.PROFILE}>Hồ sơ cá nhân</Link>,
          },
        ],
      },
    ];
  }, [isManager, collapsed, canUseDossiers]);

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

  const currentMarginLeft = isMobile ? 0 : collapsed ? 80 : 256;

  return (
    <ConfigProvider theme={adminThemeConfig}>
      <div className="min-h-screen bg-[#F5FAF9] text-[#163B40] flex overflow-x-hidden font-sans">
        {/* Sidebar matched to Teacher grouping + Admin palette */}
        <aside
          className={`fixed top-0 left-0 h-screen z-50 flex flex-col bg-white border-r border-[#D6E5E2] shadow-[0_1px_12px_rgba(15,23,42,0.04)] transition-all duration-200 overflow-hidden ${
            isMobile
              ? collapsed
                ? "-translate-x-full w-64"
                : "translate-x-0 w-64"
              : collapsed
              ? "w-20"
              : "w-64"
          }`}
        >
          {/* Brand Block */}
          <div className="h-16 px-4 flex items-center border-b border-[#D6E5E2] shrink-0">
            <Link
              to={ROUTES.VERIFIER.HOME}
              className={`flex items-center gap-3 min-w-0 ${collapsed && !isMobile ? "mx-auto" : ""}`}
            >
              {LOGO_URL ? (
                <img src={LOGO_URL} alt="Edunity" className="h-8 w-auto object-contain shrink-0" />
              ) : (
                <div className="w-9 h-9 rounded-xl bg-[#0D9488] flex items-center justify-center text-white font-bold text-lg shrink-0">
                  <SafetyCertificateOutlined />
                </div>
              )}
              {(!collapsed || isMobile) && (
                <div className="flex flex-col min-w-0">
                  <span className="text-base font-extrabold tracking-tight text-[#163B40] leading-none">
                    Edunity
                  </span>
                  <span className="text-[10px] font-bold text-[#0F766E] tracking-wide uppercase mt-1 truncate">
                    Đối tác xác minh
                  </span>
                </div>
              )}
            </Link>
          </div>

          {/* Grouped Sidebar Menu */}
          <div className="flex-1 overflow-y-auto py-3">
            <Menu
              theme="light"
              mode="inline"
              inlineCollapsed={!isMobile && collapsed}
              selectedKeys={[selectedKey]}
              items={menuItems}
              onClick={() => {
                if (isMobile) setCollapsed(true);
              }}
              className="border-none px-2 font-medium text-[13px] [&_.ant-menu-item-group-title]:!text-[11px] [&_.ant-menu-item-group-title]:!font-bold [&_.ant-menu-item-group-title]:!uppercase [&_.ant-menu-item-group-title]:!tracking-wider [&_.ant-menu-item-group-title]:!text-[#0F766E] [&_.ant-menu-item-group-title]:!pt-3 [&_.ant-menu-item-group-title]:!pb-1"
            />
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
            <Outlet />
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
