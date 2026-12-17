import { App, Skeleton, Alert, Button, Row, Col } from "antd";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import TeacherWelcomeHero from "./components/TeacherWelcomeHero";
import DashboardStatCard from "../../../components/dashboard/DashboardStatCard";
import TodaySchedule from "./components/TodaySchedule";
import RecentMessages from "./components/RecentMessages";
import { useTeacherDashboard } from "./hooks/useTeacherDashboard";
import TeachingOverview from "../../learning/TeachingOverview";
import {
  getVerificationGuidanceMessage,
  useTeacherVerification,
} from "../../../hooks/useTeacherVerification";
import { teacherContractService } from "../../../services/teacherContract.service";
import { ROUTES } from "../../../routes/routePaths";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import { formatOpensAt, getTeacherRoomGate } from "../../../api/sessionAdapters";
import type { Session } from "../../../types/session";
import {
  BookOutlined,
  TeamOutlined,
  DollarOutlined,
  StarOutlined,
  ReloadOutlined,
  FileProtectOutlined,
} from "@ant-design/icons";

export default function TeacherHomePage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const {
    verification,
    verificationStatus,
    isVerified,
    isTeacher,
    isLoading: isLoadingVerification,
    isError: isVerificationError,
    error: verificationError,
    refetch: refetchVerification,
  } = useTeacherVerification();
  const verificationGuidance = getVerificationGuidanceMessage(verificationStatus);

  const { data: myContracts = [] } = useQuery({
    queryKey: ["teacher-contracts"],
    queryFn: teacherContractService.listMine,
    enabled: Boolean(isTeacher && isVerified),
  });
  const pendingContract = myContracts.find((c) => c.status === "PENDING_SIGNATURE");
  const hasActiveContract = myContracts.some((c) => c.status === "ACTIVE" || c.status === "SIGNED");

  const {
    teacherName,
    ratingAverage,
    ratingCount,
    activeClassesCount,
    classesTotal,
    totalStudents,
    todaySessions,
    upcomingSessions,
    nextSession,
    totalNetRevenue,
    totalGrossRevenue,
    conversations,
    isLoading,
  } = useTeacherDashboard();

  const enterLiveClass = (session: Session) => {
    if (!isVerified) return;
    const gate = getTeacherRoomGate(session, Date.now());
    if (gate.expired) {
      message.warning("Buổi học đã quá thời gian giảng dạy nên phòng học đã đóng.");
      return;
    }
    if (gate.opensAt) {
      message.warning(`Chưa đến giờ vào lớp. Phòng học mở lúc ${formatOpensAt(gate.opensAt)}.`);
      return;
    }
    if (!gate.canEnter) {
      message.warning("Buổi học hiện không thể tham gia.");
      return;
    }
    navigate(`/classroom/${session.id}`);
  };

  const renderVerificationBanner = () => {
    if (!isTeacher) return null;

    if (isLoadingVerification) {
      return (
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
          <Skeleton active title={{ width: 240 }} paragraph={{ rows: 1 }} />
        </div>
      );
    }

    if (isVerificationError || !verification) {
      return (
        <Alert
          type="warning"
          showIcon
          className="rounded-2xl shadow-sm"
          title="Không thể tải trạng thái xác minh hồ sơ"
          description={
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-1">
              <span className="text-sm text-slate-700">
                {getFriendlyErrorMessage(
                  verificationError,
                  "Không thể kiểm tra trạng thái xác minh tài khoản giảng viên lúc này. Vui lòng thử lại."
                )}
              </span>
              <Button
                size="small"
                icon={<ReloadOutlined />}
                onClick={() => refetchVerification()}
                className="self-start sm:self-auto shrink-0"
              >
                Thử lại
              </Button>
            </div>
          }
        />
      );
    }

    if (verification.verificationStatus === "REJECTED") {
      const trimmedReviewNote = verification.reviewNote?.trim();
      return (
        <Alert
          type="error"
          showIcon
          className="rounded-2xl shadow-sm"
          title="Hồ sơ xác minh giảng viên đã bị từ chối"
          description={
            <div className="space-y-2.5 mt-1">
              <p className="m-0 text-sm text-slate-700">
                Hồ sơ chuyên môn của bạn chưa đạt yêu cầu xét duyệt. Bạn có thể cập nhật thông tin và nộp lại tài liệu ngay trên tài khoản hiện tại.
              </p>
              {trimmedReviewNote && (
                <div className="p-3 rounded-xl bg-white border border-rose-200 text-rose-800 text-sm">
                  <strong>Lý do từ chối:</strong> {trimmedReviewNote}
                </div>
              )}
              <div className="pt-0.5">
                <Link to={ROUTES.TEACHER.PROFILE}>
                  <Button type="primary" danger className="font-semibold rounded-lg">
                    Xem lý do và xử lý hồ sơ
                  </Button>
                </Link>
              </div>
            </div>
          }
        />
      );
    }

    if (verification.verificationStatus === "UNVERIFIED") {
      return (
        <Alert
          type="warning"
          showIcon
          className="rounded-2xl shadow-sm"
          title="Bạn chưa hoàn thiện hồ sơ xác minh giảng viên"
          description={
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-1">
              <span className="text-sm text-slate-700">
                Vui lòng bổ sung giấy tờ định danh và bằng cấp chuyên môn để Edunity xét duyệt và kích hoạt quyền tạo lớp học.
              </span>
              <Link
                to={ROUTES.AUTH.TEACHER_QUALIFICATION}
                className="self-start sm:self-auto shrink-0"
              >
                <Button
                  type="primary"
                  className="bg-teal-600 hover:bg-teal-700 font-semibold rounded-lg"
                >
                  Hoàn thiện hồ sơ
                </Button>
              </Link>
            </div>
          }
        />
      );
    }

    if (verification.verificationStatus === "PENDING") {
      return (
        <Alert
          type="info"
          showIcon
          className="rounded-2xl shadow-sm"
          title="Hồ sơ xác minh đang chờ Admin xét duyệt"
          description="Edunity đã nhận hồ sơ chuyên môn của bạn và đang tiến hành thẩm định. Quyền tạo lớp học sẽ được kích hoạt ngay sau khi hồ sơ được phê duyệt."
        />
      );
    }

    if (verification.verificationStatus === "VERIFIED" && pendingContract && !hasActiveContract) {
      return (
        <Alert
          type="warning"
          showIcon
          icon={<FileProtectOutlined />}
          className="rounded-2xl shadow-sm"
          title={`Hợp đồng cộng tác giảng dạy (${pendingContract.contractCode}) đang chờ bạn ký điện tử`}
          description={
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-1">
              <span className="text-sm text-slate-700">
                Hồ sơ xác minh giáo viên của bạn đã được Admin phê duyệt. Vui lòng đọc và ký hợp đồng cộng tác giảng dạy (phân chia doanh thu 90% Giáo viên / 10% Edunity) để kích hoạt quyền tạo lớp học mới.
              </span>
              <Link to={ROUTES.TEACHER.PROFILE} className="self-start sm:self-auto shrink-0">
                <Button
                  type="primary"
                  className="bg-teal-600 hover:bg-teal-700 font-semibold rounded-lg"
                >
                  Đọc & Ký hợp đồng ngay
                </Button>
              </Link>
            </div>
          }
        />
      );
    }

    return null;
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5 w-full max-w-full overflow-x-hidden">
        <Skeleton.Node active style={{ width: '100%', height: 160, borderRadius: 20 }} />
        <Row gutter={[16, 16]}>
          {[1, 2, 3, 4].map((i) => (
            <Col xs={24} sm={12} lg={6} key={i}>
              <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
                <Skeleton active paragraph={{ rows: 2 }} />
              </div>
            </Col>
          ))}
        </Row>
        <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm">
          <Skeleton active paragraph={{ rows: 6 }} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 w-full max-w-full overflow-x-hidden">
      <TeacherWelcomeHero 
        teacherName={teacherName} 
        nextSession={nextSession} 
        todaySessionsCount={todaySessions.length}
        onEnterLiveClass={enterLiveClass}
        isVerified={isVerified}
        verificationMessage={verificationGuidance}
      />
      {renderVerificationBanner()}
      <TeachingOverview role="teacher" />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <DashboardStatCard 
            title="Lớp đang dạy"
            value={activeClassesCount}
            icon={<BookOutlined />}
            detail={`Tổng ${classesTotal} lớp học`}
          />
          <DashboardStatCard 
            title="Học viên đang theo học"
            value={totalStudents.toLocaleString("vi-VN")}
            icon={<TeamOutlined />}
            detail="Tổng số lượt đăng ký đã xác nhận"
          />
          <DashboardStatCard 
            title="Thu nhập thực nhận"
            value={totalNetRevenue.toLocaleString("vi-VN")}
            icon={<DollarOutlined />}
            suffix="đ"
            detail={`Doanh thu: ${totalGrossRevenue.toLocaleString("vi-VN")}đ`}
          />
          <DashboardStatCard 
            title="Đánh giá trung bình"
            value={ratingAverage > 0 ? ratingAverage.toFixed(1) : "0.0"}
            icon={<StarOutlined />}
            detail={ratingCount > 0 ? `(${ratingCount} nhận xét)` : "(Chưa có nhận xét)"}
          />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <TodaySchedule
            sessions={upcomingSessions}
            onEnterLiveClass={enterLiveClass}
            isVerified={isVerified}
            verificationMessage={verificationGuidance}
          />
          <RecentMessages conversations={conversations} />
      </div>
    </div>
  );
}
