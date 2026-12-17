import { useMemo } from "react";
import { Badge, ConfigProvider, Tooltip } from "antd";
import { Outlet, Link } from "react-router-dom";
import { useAuthStore } from "../../stores/auth.store";
import DashboardShell from "../dashboard/DashboardShell";
import { adminThemeConfig } from "./admin/adminTheme";
import { ROUTES } from "../../routes/routePaths";
import AiChatWidget from "../../features/ai-chat/AiChatWidget";
import { useMessageRealtime } from "../../features/messages/MessageRealtimeContext";
import {
  getVerificationGuidanceMessage,
  useTeacherVerification,
} from "../../hooks/useTeacherVerification";
import {
  DashboardOutlined,
  BookOutlined,
  CalendarOutlined,
  MessageOutlined,
  StarOutlined,
  WalletOutlined,
  IdcardOutlined,
  FileTextOutlined,
  LockOutlined,
} from "@ant-design/icons";

export default function TeacherLayout() {
  const { user } = useAuthStore();
  const { unreadTotal } = useMessageRealtime();
  const { isVerified, verificationStatus } = useTeacherVerification();
  const lockTooltip = getVerificationGuidanceMessage(verificationStatus);

  const teacherMenuItems = useMemo(() => {
    const renderVerifiedMenuItem = (to: string, label: string) => {
      if (isVerified) {
        return <Link to={to}>{label}</Link>;
      }
      return (
        <Tooltip title={lockTooltip} placement="right">
          <span className="flex items-center justify-between w-full text-slate-400 cursor-not-allowed">
            <span>{label}</span>
            <LockOutlined className="text-[11px] ml-1.5 opacity-75" />
          </span>
        </Tooltip>
      );
    };

    return [
      {
        key: ROUTES.TEACHER.HOME,
        icon: <DashboardOutlined className="text-[18px]" />,
        label: <Link to={ROUTES.TEACHER.HOME}>Tổng quan</Link>,
      },
      {
        type: "group",
        label: "GIẢNG DẠY",
        children: [
          {
            key: ROUTES.TEACHER.CLASSES,
            icon: <BookOutlined className="text-[18px]" />,
            disabled: !isVerified,
            label: renderVerifiedMenuItem(ROUTES.TEACHER.CLASSES, "Lớp của tôi"),
          },
          {
            key: ROUTES.TEACHER.COURSE_PROPOSALS,
            icon: <FileTextOutlined className="text-[18px]" />,
            disabled: !isVerified,
            label: renderVerifiedMenuItem(ROUTES.TEACHER.COURSE_PROPOSALS, "Đề xuất khóa học"),
          },
          {
            key: ROUTES.TEACHER.SCHEDULE,
            icon: <CalendarOutlined className="text-[18px]" />,
            disabled: !isVerified,
            label: renderVerifiedMenuItem(ROUTES.TEACHER.SCHEDULE, "Lịch giảng dạy"),
          },
          {
            key: ROUTES.TEACHER.QUESTION_BANK,
            icon: <BookOutlined className="text-[18px]" />,
            disabled: !isVerified,
            label: renderVerifiedMenuItem(ROUTES.TEACHER.QUESTION_BANK, "Ngân hàng câu hỏi"),
          },
        ],
      },
      {
        type: "group",
        label: "TƯƠNG TÁC",
        children: [
          {
            key: ROUTES.TEACHER.MESSAGES,
            icon: <Badge count={unreadTotal} overflowCount={99}><MessageOutlined className="text-[18px]" /></Badge>,
            label: <Link to={ROUTES.TEACHER.MESSAGES}>Tin nhắn</Link>,
          },
          {
            key: ROUTES.TEACHER.REVIEWS,
            icon: <StarOutlined className="text-[18px]" />,
            label: <Link to={ROUTES.TEACHER.REVIEWS}>Đánh giá</Link>,
          },
        ],
      },
      {
        type: "group",
        label: "TÀI CHÍNH",
        children: [
          {
            key: ROUTES.TEACHER.REVENUE,
            icon: <WalletOutlined className="text-[18px]" />,
            label: <Link to={ROUTES.TEACHER.REVENUE}>Doanh thu</Link>,
          },
        ],
      },
      {
        type: "group",
        label: "TÀI KHOẢN",
        children: [
          {
            key: ROUTES.TEACHER.PROFILE,
            icon: <IdcardOutlined className="text-[18px]" />,
            label: <Link to={ROUTES.TEACHER.PROFILE}>Hồ sơ giáo viên</Link>,
          },
        ],
      },
    ];
  }, [isVerified, lockTooltip, unreadTotal]);

  return (
    // Same antd theme (font, sizes, component tokens) as the Admin area
    <ConfigProvider theme={adminThemeConfig}>
    <DashboardShell
      menuItems={teacherMenuItems}
      role="TEACHER"
      userName={user?.fullName || "Giáo viên"}
      userRole={user?.email || ""}
    >
      <Outlet />
      <AiChatWidget />
    </DashboardShell>
    </ConfigProvider>
  );
}
