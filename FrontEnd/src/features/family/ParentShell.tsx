import { useEffect, useState, type ReactNode } from "react";
import { Avatar, ConfigProvider, Dropdown, Tooltip } from "antd";
import {
  DownOutlined,
  LeftOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { adminThemeConfig } from "../../components/layout/admin/adminTheme";
import { NotificationPopover } from "../notifications/components/NotificationPopover";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";

export interface ParentNavItem {
  key: string;
  label: string;
  path: string;
  icon: ReactNode;
  matchPrefixes?: string[];
}

export interface ParentNavGroup {
  groupTitle: string;
  items: ParentNavItem[];
}

interface ParentShellProps {
  navGroups: ParentNavGroup[];
  children: ReactNode;
}

export default function ParentShell({ navGroups, children }: ParentShellProps) {
  const [isMobile, setIsMobile] = useState(() => (typeof window !== "undefined" ? window.innerWidth < 1024 : false));
  const [collapsed, setCollapsed] = useState(() => (typeof window !== "undefined" ? window.innerWidth < 1024 : false));
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      if (mobile) setCollapsed(true);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const handleLogout = async () => {
    try {
      const { refreshToken } = useAuthStore.getState();
      const { logoutUser } = await import("../../services/auth.service");
      await logoutUser(refreshToken);
    } catch {
      // Ignore errors
    } finally {
      useAuthStore.getState().logout();
      navigate(ROUTES.AUTH.LOGIN);
    }
  };

  const isItemActive = (item: ParentNavItem) => {
    if (item.path === ROUTES.PARENT.HOME) {
      return location.pathname === ROUTES.PARENT.HOME;
    }
    if (location.pathname === item.path) return true;
    if (item.matchPrefixes?.some((prefix) => location.pathname.startsWith(prefix))) return true;
    return location.pathname.startsWith(item.path + "/");
  };

  const activeTitle =
    navGroups.flatMap((g) => g.items).find((item) => isItemActive(item))?.label || "Cổng Phụ Huynh Edunity";

  const displayName =
    user?.fullName?.trim() && user.fullName !== "Chưa cập nhật họ tên" ? user.fullName : "Tài khoản phụ huynh";

  const userMenuItems = [
    {
      key: "status",
      label: (
        <div className="px-2 py-1">
          <p className="text-xs font-bold text-slate-800">{displayName}</p>
          <p className="text-[11px] text-slate-500">{user?.email || ""}</p>
          <span className="inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-teal-50 text-teal-700">
            PHỤ HUYNH
          </span>
        </div>
      ),
      disabled: true,
    },
    { type: "divider" as const },
    {
      key: "account",
      icon: <UserOutlined />,
      label: "Tài khoản phụ huynh",
      onClick: () => navigate(ROUTES.PARENT.ACCOUNT),
    },
    {
      key: "logout",
      danger: true,
      icon: <LogoutOutlined />,
      label: "Đăng xuất tài khoản",
      onClick: handleLogout,
    },
  ];

  const currentMarginLeft = isMobile ? (collapsed ? 0 : 288) : collapsed ? 80 : 288;

  return (
    <ConfigProvider theme={adminThemeConfig}>
      <div className="min-h-screen bg-[#F5FAF9] text-slate-800 flex overflow-x-hidden font-sans">
        {/* Sidebar matched to AdminLayout design */}
        <aside
          className={`fixed top-0 left-0 h-screen z-50 flex flex-col bg-[#F0F8F6] border-r border-[#D6E5E2] transition-all duration-300 overflow-hidden shadow-[0_1px_8px_rgba(13,148,136,0.06)] ${
            isMobile
              ? collapsed
                ? "-translate-x-full w-72 pointer-events-none invisible"
                : "translate-x-0 w-72"
              : collapsed
                ? "w-20"
                : "w-72"
          }`}
        >
          {/* Brand Header */}
          <div className="h-16 px-4 flex items-center justify-between border-b border-[#D6E5E2] bg-[#F0F8F6] shrink-0">
            {!collapsed ? (
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0F766E] flex items-center justify-center text-white font-bold text-lg shadow-sm shadow-teal-900/30">
                  E
                </div>
                <div className="flex flex-col">
                  <span className="font-bold text-base text-[#163B40] tracking-tight leading-none">Edunity</span>
                  <span className="text-[11px] font-medium text-[#64748B] mt-0.5">Cổng Phụ Huynh</span>
                </div>
                <span className="ml-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#CCFBF1] text-[#0F766E] border border-[#99F6E4]">
                  Phụ huynh
                </span>
              </div>
            ) : (
              <div className="w-9 h-9 mx-auto rounded-xl bg-[#0F766E] flex items-center justify-center text-white font-bold text-lg shadow-sm shadow-teal-900/30">
                E
              </div>
            )}

            {!isMobile && (
              <button
                type="button"
                onClick={() => setCollapsed(!collapsed)}
                className={`p-1.5 rounded-lg text-[#64748B] hover:text-[#0F766E] hover:bg-[#E5F5F1] transition-colors cursor-pointer ${
                  collapsed ? "hidden" : "block"
                }`}
                title="Thu gọn thanh điều hướng"
              >
                <LeftOutlined className="text-xs" />
              </button>
            )}
          </div>

          {/* Navigation Groups */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
            {navGroups.map((group) => (
              <div key={group.groupTitle} className="space-y-1">
                {!collapsed && (
                  <span className="px-2 text-[11px] font-bold uppercase tracking-wider text-[#0F766E] block mb-1">
                    {group.groupTitle}
                  </span>
                )}
                {group.items.map((item) => {
                  const active = isItemActive(item);
                  const content = (
                    <Link
                      key={item.key}
                      to={item.path}
                      onClick={() => {
                        if (isMobile) setCollapsed(true);
                      }}
                      className={`flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all ${
                        active
                          ? "bg-[#CCFBF1] text-[#0F766E] font-bold shadow-xs relative before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3.5px] before:bg-[#0D9488] before:rounded-r-full"
                          : "text-[#334155] hover:bg-[#E5F5F1] hover:text-[#0F766E]"
                      } ${collapsed ? "justify-center px-0" : ""}`}
                    >
                      <span
                        className={`shrink-0 flex items-center justify-center ${
                          active ? "text-[#0F766E] font-bold" : "text-[#64748B]"
                        }`}
                      >
                        {item.icon}
                      </span>
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );

                  return collapsed ? (
                    <Tooltip key={item.key} placement="right" title={item.label}>
                      {content}
                    </Tooltip>
                  ) : (
                    content
                  );
                })}
              </div>
            ))}
          </div>

          {/* Footer Profile & Logout */}
          <div className="p-3 bg-[#E5F5F1] border-t border-[#D6E5E2] shrink-0">
            {!collapsed ? (
              <div className="flex items-center gap-2.5">
                <Avatar
                  size={36}
                  src={user?.avatarUrl}
                  icon={!user?.avatarUrl && <UserOutlined />}
                  className="bg-[#0D9488] shrink-0 border border-[#99F6E4]"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-[#163B40] truncate leading-tight m-0">{displayName}</p>
                  <p className="text-[11px] text-[#64748B] truncate leading-tight mt-0.5 mb-0">{user?.email || ""}</p>
                </div>
                <Tooltip title="Đăng xuất">
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0 cursor-pointer"
                  >
                    <LogoutOutlined className="text-sm" />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <Avatar
                  size={32}
                  src={user?.avatarUrl}
                  icon={!user?.avatarUrl && <UserOutlined />}
                  className="bg-[#0D9488] border border-[#99F6E4]"
                />
                <Tooltip placement="right" title="Đăng xuất">
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    <LogoutOutlined className="text-sm" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
        </aside>

        {/* Backdrop overlay for mobile */}
        {isMobile && !collapsed && (
          <div className="fixed inset-0 bg-slate-900/40 z-40" onClick={() => setCollapsed(true)} />
        )}

        {/* Main Content Area */}
        <div
          className="flex-1 flex flex-col min-w-0 transition-all duration-300"
          style={{ marginLeft: `${currentMarginLeft}px` }}
        >
          {/* Sticky Header matched to AdminHeader */}
          <header className="sticky top-0 right-0 z-40 h-16 bg-white/90 backdrop-blur-xl border-b border-[#D6E5E2] px-4 sm:px-6 flex items-center justify-between shadow-[0_1px_8px_rgba(13,148,136,0.04)]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setCollapsed(!collapsed)}
                className="p-2 rounded-xl text-[#64748B] hover:text-[#0F766E] hover:bg-[#E5F5F1] transition-colors cursor-pointer"
                title={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
              >
                {collapsed ? <MenuUnfoldOutlined className="text-lg" /> : <MenuFoldOutlined className="text-lg" />}
              </button>
              <div className="flex items-center gap-2 text-[#334155] text-sm min-w-0">
                <span className="font-bold text-[#163B40] truncate">{activeTitle}</span>
              </div>
            </div>

            <div className="flex items-center gap-3 sm:gap-4 shrink-0">
              <NotificationPopover />
              <Dropdown menu={{ items: userMenuItems }} trigger={["click"]} placement="bottomRight">
                <button
                  type="button"
                  className="flex items-center gap-2 rounded-xl border border-[#D6E5E2] bg-[#F5FAF9] px-2.5 py-1.5 hover:border-teal-400 transition-colors cursor-pointer"
                >
                  <Avatar
                    size={28}
                    src={user?.avatarUrl}
                    icon={!user?.avatarUrl && <UserOutlined />}
                    className="bg-[#0D9488]"
                  />
                  <span className="hidden sm:inline text-xs font-semibold text-[#163B40] max-w-[140px] truncate">
                    {displayName}
                  </span>
                  <DownOutlined className="text-[10px] text-[#64748B]" />
                </button>
              </Dropdown>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 min-w-0">{children}</main>
        </div>
      </div>
    </ConfigProvider>
  );
}
