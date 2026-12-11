import { Alert, Button, Card, Descriptions, Popconfirm, Space, Spin, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { getRoleHome } from "../auth/authRedirect";
import { logoutUser } from "../../services/auth.service";
import { NotificationPopover } from "../notifications/components/NotificationPopover";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { formatVND, REFUND_STATUS_LABELS } from "../../types/payment";
import { familyApi, familyKeys, time, type RefundRequest } from "./familyApi";

import { usePermissions } from "./permissions";
import { RefundState } from "./RefundRequestList";
import AiChatWidget from "../ai-chat/AiChatWidget";

export function ParentLayout() {
  const { user, isAuthenticated, logout } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const inPayments = location.pathname.endsWith("/payments") || location.pathname.startsWith("/parent/checkout/");
  if (!isAuthenticated || !user) return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (user.role !== "PARENT") return <Navigate to={getRoleHome(user.role)} replace />;
  return <div className="min-h-screen bg-[#f4faf8]">
    <header className="border-b border-teal-100 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3">
        <Link className="text-xl font-bold text-teal-900" to={ROUTES.PARENT.HOME}>Edunity <span className="text-sm font-medium text-teal-700">Phụ huynh</span></Link>
        <Space wrap><span>{user.fullName?.trim() && user.fullName !== "Chưa cập nhật họ tên" ? user.fullName : "Tài khoản của tôi"}</span><NotificationPopover />
          <Button type="text" onClick={async () => {
            try { await logoutUser(useAuthStore.getState().refreshToken); } catch { /* Local sign-out still applies. */ }
            navigate(ROUTES.HOME, { replace: true });
            logout();
          }}>Đăng xuất</Button></Space>
      </div>
      <nav aria-label="Cổng phụ huynh" className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 px-5">
        <ParentNavLink to={ROUTES.PARENT.HOME} active={!inPayments && !location.pathname.match(/\/(messages|notifications)$/)}>Con đã liên kết</ParentNavLink>
        {can("parent.payment") && <ParentNavLink to={ROUTES.PARENT.PAYMENTS} active={inPayments}>Thanh toán &amp; Hoàn tiền</ParentNavLink>}
        {can("parent.messaging") && <ParentNavLink to={ROUTES.PARENT.MESSAGES}>Hộp thư</ParentNavLink>}
        <ParentNavLink to={ROUTES.PARENT.NOTIFICATIONS}>Thông báo</ParentNavLink>
      </nav>
    </header>
    <main className="mx-auto max-w-6xl px-5 py-7"><Outlet /></main>
    <AiChatWidget />
  </div>;
}

function ParentNavLink({ to, children, active }: { to: string; children: string; active?: boolean }) {
  return <NavLink end to={to} className={({ isActive }) => `border-b-2 px-3 py-2.5 text-sm font-semibold ${
    (active ?? isActive) ? "border-teal-600 text-teal-800" : "border-transparent text-slate-600 hover:text-teal-800"
  }`}>{children}</NavLink>;
}

export function ParentRefundPage() {
  const { requestId } = useParams();
  const userId = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const { can } = usePermissions();
  const query = useQuery({ queryKey: [...familyKeys, userId, "refund", requestId], queryFn: () => familyApi.refund(requestId!), refetchInterval: 10_000 });
  const refresh = () => client.invalidateQueries({ queryKey: familyKeys });
  const decide = useMutation({ mutationFn: (decision: "APPROVED" | "DECLINED") => familyApi.decide(requestId!, decision), onSuccess: refresh,
    onError: () => { void query.refetch(); } });
  const error = query.error || decide.error;
  const item = query.isSuccess ? query.data : undefined;
  return <div className="mx-auto max-w-3xl space-y-4">
    <Link to={item ? `/parent/children/${item.studentId}` : ROUTES.PARENT.HOME}>Quay lại Con đã liên kết</Link>
    <Typography.Title level={2}>Yêu cầu hoàn tiền</Typography.Title>
    {error && <Alert type="error" showIcon title={getFriendlyErrorMessage(error, "Không thể xử lý yêu cầu.")} />}
    {query.isPending && <Spin />}
    {item && <Card><RefundDetails item={item} />
      {item.canDecide && can("parent.refund") && <Space wrap className="mt-4">
        <Popconfirm title="Đồng ý phạm vi nghỉ và gửi yêu cầu cho Admin?" okText="Xác nhận đồng ý" cancelText="Quay lại" onConfirm={() => decide.mutateAsync("APPROVED")}>
          <Button type="primary" disabled={item.eligible === null} loading={decide.isPending}>Đồng ý yêu cầu hoàn tiền</Button>
        </Popconfirm>
        <Popconfirm title="Từ chối yêu cầu và giữ đăng ký học?" okText="Xác nhận từ chối" cancelText="Quay lại" onConfirm={() => decide.mutateAsync("DECLINED")}>
          <Button danger disabled={decide.isPending}>Từ chối yêu cầu hoàn tiền</Button>
        </Popconfirm>
      </Space>}
    </Card>}
  </div>;
}

export function ParentRefundCasePage() {
  const { refundId = "" } = useParams();
  return <ParentRefundCase key={refundId} refundId={refundId} />;
}

function ParentRefundCase({ refundId }: { refundId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const query = useQuery({ queryKey: [...familyKeys, userId, "refund-case", refundId], queryFn: () => familyApi.parentRefundCase(refundId) });
  const decision = useMutation({ mutationFn: (action: "APPROVE" | "DECLINE") => familyApi.decideTuitionRefund(refundId, action),
    onSuccess: () => client.invalidateQueries({ queryKey: [...familyKeys, userId] }) });
  const item = query.data;
  return <div className="mx-auto max-w-3xl space-y-4">
    <Link to={item?.studentId ? ROUTES.PARENT.REFUND_HISTORY.replace(":studentId", encodeURIComponent(item.studentId)) : ROUTES.PARENT.HOME}>
      Quay lại hồ sơ hoàn tiền
    </Link>
    <Typography.Title level={2}>Hồ sơ hoàn học phí</Typography.Title>
    {(query.error || decision.error) && <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error || decision.error, "Không thể tải hồ sơ hoàn tiền.")} />}
    {query.isPending && <Card loading />}
    {item && <Card title={item.caseNumber}>
      <Descriptions column={1}>
        <Descriptions.Item label="Học viên">{item.studentName || "—"}</Descriptions.Item>
        <Descriptions.Item label="Lớp học">{item.className || "—"}</Descriptions.Item>
        <Descriptions.Item label="Số tiền hoàn">{formatVND(item.approvedAmount ?? item.eligibleAmount)}</Descriptions.Item>
        <Descriptions.Item label="Lý do">{item.reasonDetails || "—"}</Descriptions.Item>
        <Descriptions.Item label="Trạng thái">{REFUND_STATUS_LABELS[item.status]}</Descriptions.Item>
        <Descriptions.Item label="Tài khoản đã chuyển tiền">
          {item.beneficiary ? `${item.beneficiary.bankName} · ${item.beneficiary.accountNumberMasked}` : "Chờ đối soát"}
        </Descriptions.Item>
      </Descriptions>
    </Card>}
    {item?.canDecide && <Space wrap>
      <Popconfirm title="Gửi hồ sơ cho Edunity xét duyệt?" okText="Đồng ý" cancelText="Quay lại" onConfirm={() => decision.mutateAsync("APPROVE")}>
        <Button type="primary" loading={decision.isPending}>Đồng ý gửi yêu cầu hoàn</Button>
      </Popconfirm>
      <Popconfirm title="Từ chối yêu cầu hoàn học phí?" okText="Xác nhận từ chối" cancelText="Quay lại" onConfirm={() => decision.mutateAsync("DECLINE")}>
        <Button danger disabled={decision.isPending}>Từ chối</Button>
      </Popconfirm>
    </Space>}
  </div>;
}

export function RefundDetails({ item }: { item: RefundRequest }) {
  return <Descriptions size="small" column={{ xs: 1, md: 2 }}>
    <Descriptions.Item label="Học sinh">{item.studentName}</Descriptions.Item>
    <Descriptions.Item label="Lớp">{item.className}</Descriptions.Item>
    <Descriptions.Item label="Lịch cũ">{time(item.oldStart)}{item.oldEnd && ` – ${time(item.oldEnd)}`}</Descriptions.Item>
    <Descriptions.Item label="Lịch đã áp dụng">{time(item.newStart)}{item.newEnd && ` – ${time(item.newEnd)}`}</Descriptions.Item>
    {item.status === "STALE" && <Descriptions.Item label="Lịch mới nhất">{time(item.latestStart)}{item.latestEnd && ` – ${time(item.latestEnd)}`}</Descriptions.Item>}
    <Descriptions.Item label="Phạm vi nghỉ">{item.scope === "CLASS" ? "Rút khỏi cả lớp" : "Chỉ buổi đã đổi lịch"}</Descriptions.Item>
    <Descriptions.Item label="Lý do đổi lịch">{item.scheduleReason || "—"}</Descriptions.Item>
    {item.studentNote && <Descriptions.Item label="Lý do của học sinh">{item.studentNote}</Descriptions.Item>}
    {item.studentRespondBy && <Descriptions.Item label="Hạn học sinh phản hồi lịch">{time(item.studentRespondBy)}</Descriptions.Item>}
    <Descriptions.Item label="Khoản thực đóng">{item.paid == null ? "Chờ xác định" : formatVND(item.paid)}</Descriptions.Item>
    <Descriptions.Item label="Dự kiến hoàn">{item.eligible == null ? "Chờ xác định" : formatVND(item.eligible)}</Descriptions.Item>
    <Descriptions.Item label="Trạng thái"><RefundState status={item.status} refundStatus={item.refund?.status} parentDecision={item.parentDecision}/></Descriptions.Item>
    {item.decisionAt && <Descriptions.Item label="Thời điểm quyết định">{time(item.decisionAt)}</Descriptions.Item>}
  </Descriptions>;
}
