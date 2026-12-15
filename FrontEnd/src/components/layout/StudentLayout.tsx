import { useEffect, useRef } from "react";
import { Outlet, Link, useLocation, useNavigate } from "react-router-dom";
import { Avatar, Dropdown, App as AntdApp, ConfigProvider } from "antd";
import type { MenuProps } from "antd";
import {
  BookOutlined,
  CalendarOutlined,
  UserOutlined,
  WalletOutlined,
  HomeOutlined,
  LogoutOutlined,
  MessageOutlined,
  DownOutlined,
  GiftOutlined,
  FileSearchOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import { useAuthStore } from "../../stores/auth.store";
import { logoutUser } from "../../services/auth.service";
import { ROUTES } from "../../routes/routePaths";
import { publicThemeConfig } from "./publicTheme";
import { LOGO_URL } from "../../data/homeData";
import { NotificationPopover } from "../../features/notifications/components/NotificationPopover";
import AiChatWidget from "../../features/ai-chat/AiChatWidget";

export default function StudentLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { notification } = AntdApp.useApp();
  const { user, isAuthenticated, logout } = useAuthStore();
  // Set while logging out so the guard below does not bounce the user to /login
  const isLoggingOut = useRef(false);


  // Auth Guard: Only authenticated STUDENT can access
  useEffect(() => {
    if (isLoggingOut.current) return;
    if (!isAuthenticated || !user) {
      navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}${location.hash}`, { replace: true });
      return;
    }

    if (user.role !== "STUDENT") {
      notification.error({
        message: "Quyền truy cập bị từ chối",
        description: "Chỉ tài khoản học viên mới có quyền truy cập Học tập của tôi.",
        placement: "topRight",
      });
      navigate(ROUTES.HOME, { replace: true });
    }
  }, [isAuthenticated, user, navigate, notification, location.pathname, location.search, location.hash]);

  if (!isAuthenticated || !user || user.role !== "STUDENT") {
    return null;
  }

  const handleLogout = async () => {
    try {
      // Revoke the refresh token server-side, like Header/DashboardShell do
      await logoutUser(useAuthStore.getState().refreshToken);
    } catch {
      // Ignore errors, clear local state anyway
    } finally {
      isLoggingOut.current = true;
      navigate(ROUTES.HOME, { replace: true });
      logout();
    }
  };

  const userMenuItems: MenuProps["items"] = [
    {
      key: "user-info",
      disabled: true,
      label: (
        <div className="py-1 px-1 cursor-default">
          <div className="font-bold text-slate-800 text-xs">{user.fullName}</div>
          <div className="text-[11px] text-slate-400 font-normal truncate max-w-[180px]">
            {user.email}
          </div>
        </div>
      ),
    },
    { type: "divider" },
    {
      key: "profile",
      icon: <UserOutlined className="text-xs text-slate-500" />,
      label: <span className="text-xs font-medium">Hồ sơ cá nhân</span>,
      onClick: () => navigate(ROUTES.STUDENT.PROFILE),
    },
    {
      key: "logout",
      danger: true,
      icon: <LogoutOutlined className="text-xs" />,
      label: <span className="text-xs font-medium">Đăng xuất</span>,
      onClick: handleLogout,
    },
  ];

  return (
    <div className="min-h-screen bg-admin-bg text-slate-800 flex">
      {/* ================= LEFT STUDENT SIDEBAR ================= */}
      <aside className="hidden lg:flex w-64 bg-[#F0F8F6] border-r border-[#D6E5E2] flex-col justify-between shrink-0 fixed inset-y-0 left-0 z-30 shadow-2xs">
        {/* Top Section */}
        <div className="p-5 flex flex-col">
          {/* Logo */}
          <div className="pb-4 border-b border-slate-100">
            <Link to={ROUTES.HOME} className="flex items-center gap-3">
              <img src={LOGO_URL} alt="Edunity" className="h-8 w-auto object-contain" />
              <div className="flex flex-col">
                <span className="text-lg font-black tracking-tight text-teal-900 leading-none">
                  Edunity
                </span>
                <span className="text-[8px] font-bold text-teal-600 tracking-wider uppercase mt-1">
                  Học Trực Tuyến Live
                </span>
              </div>
            </Link>
          </div>

          {/* Nav Section: HỌC TẬP */}
          <div className="space-y-1 mt-5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-1.5">
              HỌC TẬP
            </div>

            <Link
              to={ROUTES.STUDENT.HOME}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                location.pathname === ROUTES.STUDENT.HOME || location.pathname.startsWith("/student/classes")
                  ? "bg-teal-50 text-teal-600 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"
              }`}
            >
              <BookOutlined className="text-sm" />
              <span>Lớp học của tôi</span>
            </Link>

            <Link
              to={ROUTES.STUDENT.SCHEDULE}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                location.pathname === ROUTES.STUDENT.SCHEDULE
                  ? "bg-teal-50 text-teal-600 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"
              }`}
            >
              <CalendarOutlined className="text-sm" />
              <span>Lịch học</span>
            </Link>

            <Link to={ROUTES.STUDENT.LEARNING} className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold ${
              location.pathname === ROUTES.STUDENT.LEARNING && !location.search.includes("view=results") ? "bg-teal-50 text-teal-600" : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"}`}>
              <BookOutlined className="text-sm" /><span>Tổng quan học tập</span>
            </Link>
            <Link to={`${ROUTES.STUDENT.LEARNING}?view=results`} className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold ${
              location.pathname === ROUTES.STUDENT.LEARNING && location.search.includes("view=results") ? "bg-teal-50 text-teal-600" : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"}`}>
              <BookOutlined className="text-sm" /><span>Kết quả học tập</span>
            </Link>

            <Link to={ROUTES.STUDENT.FAMILY} className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold ${
              location.pathname === ROUTES.STUDENT.FAMILY ? "bg-teal-50 text-teal-600" : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"}`}>
              <UserOutlined className="text-sm" /><span>Gia đình</span>
            </Link>
            <Link
              to={ROUTES.STUDENT.MESSAGES}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                location.pathname === ROUTES.STUDENT.MESSAGES
                  ? "bg-teal-50 text-teal-600 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"
              }`}
            >
              <MessageOutlined className="text-sm" />
              <span>Tin nhắn</span>
            </Link>
          </div>

          {/* Nav Section: HỌC BỔNG */}
          <div className="space-y-1 mt-6">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-1.5">
              HỌC BỔNG
            </div>

            {[
              {
                to: ROUTES.STUDENT.SCHOLARSHIP_EXPLORE,
                label: "Tìm học bổng",
                icon: <SafetyCertificateOutlined className="text-sm" />,
                active: location.pathname.startsWith(ROUTES.STUDENT.SCHOLARSHIP_EXPLORE),
              },
              {
                to: ROUTES.STUDENT.SCHOLARSHIP_APPLICATIONS,
                label: "Hồ sơ của tôi",
                icon: <FileSearchOutlined className="text-sm" />,
                active: location.pathname === ROUTES.STUDENT.SCHOLARSHIP_APPLICATIONS,
              },
              {
                to: ROUTES.STUDENT.SCHOLARSHIPS,
                label: "Học bổng đã nhận",
                icon: <GiftOutlined className="text-sm" />,
                active: location.pathname === ROUTES.STUDENT.SCHOLARSHIPS,
              },
            ].map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                  item.active
                    ? "bg-teal-50 text-teal-600 shadow-2xs font-bold"
                    : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </Link>
            ))}
          </div>

          {/* Nav Section: TÀI KHOẢN */}
          <div className="space-y-1 mt-6">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-1.5">
              TÀI KHOẢN
            </div>

            <Link
              to={ROUTES.STUDENT.PROFILE}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                location.pathname === ROUTES.STUDENT.PROFILE
                  ? "bg-teal-50 text-teal-600 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"
              }`}
            >
              <UserOutlined className="text-sm" />
              <span>Hồ sơ cá nhân</span>
            </Link>

            <Link
              to={ROUTES.STUDENT.PAYMENTS}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                location.pathname === ROUTES.STUDENT.PAYMENTS
                  ? "bg-teal-50 text-teal-600 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-teal-600 hover:bg-slate-50"
              }`}
            >
              <WalletOutlined className="text-sm" />
              <span>Thanh toán & Hoàn tiền</span>
            </Link>
          </div>
        </div>

        {/* Bottom Section */}
        <div className="p-4 border-t border-slate-100 space-y-1">
          <Link
            to={ROUTES.HOME}
            className="flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-teal-600 hover:bg-slate-50 transition-colors"
          >
            <HomeOutlined className="text-sm" />
            <span>Về trang chủ</span>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full text-left flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <LogoutOutlined className="text-sm" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* ================= RIGHT WORKSPACE ================= */}
      <div className="flex-1 ml-0 lg:ml-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white/95 backdrop-blur border-b border-[#D6E5E2] sticky top-0 z-20 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-2">
          <details className="lg:hidden relative shrink-0">
            <summary
              className="list-none cursor-pointer w-9 h-9 rounded-xl border border-[#D6E5E2] bg-[#F5FAF9] hover:bg-[#E5F5F1] text-[#163B40] flex items-center justify-center font-bold text-base select-none"
              aria-label="Mở menu học viên"
            >
              ☰
            </summary>
            <div className="absolute left-0 top-11 w-64 rounded-2xl bg-white border border-[#D6E5E2] shadow-xl p-2 z-50 space-y-1 text-xs font-semibold text-[#163B40]">
              <Link to={ROUTES.STUDENT.HOME} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Lớp học của tôi</Link>
              <Link to={ROUTES.STUDENT.SCHEDULE} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Lịch học</Link>
              <Link to={ROUTES.STUDENT.LEARNING} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Tổng quan học tập</Link>
              <Link to={`${ROUTES.STUDENT.LEARNING}?view=results`} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Kết quả học tập</Link>
              <Link to={ROUTES.STUDENT.FAMILY} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Gia đình</Link>
              <Link to={ROUTES.STUDENT.ENROLLMENTS} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Đăng ký & Thanh toán lớp</Link>
              <Link to={ROUTES.STUDENT.SCHOLARSHIP_EXPLORE} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Tìm học bổng</Link>
              <Link to={ROUTES.STUDENT.SCHOLARSHIP_APPLICATIONS} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Hồ sơ học bổng</Link>
              <Link to={ROUTES.STUDENT.SCHOLARSHIPS} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Học bổng của tôi</Link>
              <Link to={ROUTES.STUDENT.PAYMENTS} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Thanh toán & Hoàn tiền</Link>
              <Link to={ROUTES.STUDENT.MESSAGES} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Tin nhắn</Link>
              <Link to={ROUTES.STUDENT.PROFILE} onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }} className="block px-3 py-2 rounded-xl hover:bg-[#F0F8F6] hover:text-[#0F766E]">Hồ sơ cá nhân</Link>
            </div>
          </details>
          <div className="text-xs font-bold text-slate-400 uppercase tracking-widest">
            Không gian học tập
          </div>

          <div className="flex items-center gap-4">
            {/* Notifications: live unread count + dropdown list */}
            <ConfigProvider theme={publicThemeConfig}>
              <NotificationPopover />
            </ConfigProvider>

            <div className="h-4 w-px bg-slate-200" />

            {/* User Dropdown */}
            <Dropdown menu={{ items: userMenuItems }} trigger={["click", "hover"]} placement="bottomRight">
              <button
                type="button"
                className="flex items-center gap-2 p-1 rounded-full hover:bg-slate-100 transition-colors cursor-pointer border border-transparent hover:border-slate-200"
              >
                {user.avatarUrl ? (
                  <Avatar src={user.avatarUrl} size={32} />
                ) : (
                  <Avatar
                    size={32}
                    className="bg-teal-600 text-white font-bold text-xs flex items-center justify-center"
                  >
                    {user.fullName ? user.fullName.charAt(0).toUpperCase() : <UserOutlined />}
                  </Avatar>
                )}
                <DownOutlined className="text-[10px] text-slate-400 mr-1" />
              </button>
            </Dropdown>
          </div>
        </header>

        {/* Content Outlet */}
        <main className="flex-1 p-6 sm:p-8">
          <ConfigProvider theme={publicThemeConfig}>
            <Outlet />
          </ConfigProvider>
        </main>
      </div>
      <AiChatWidget />
    </div>
  );
}
