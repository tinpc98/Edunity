import { Alert, Badge, Button, Card, Descriptions, Popconfirm, Space, Spin, Typography } from "antd";
import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, Outlet, useLocation, useParams } from "react-router-dom";
import {
  BellOutlined,
  BookOutlined,
  CalendarOutlined,
  DashboardOutlined,
  DollarOutlined,
  MessageOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { getRoleHome } from "../auth/authRedirect";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { formatVND, REFUND_STATUS_LABELS } from "../../types/payment";
import { familyApi, familyKeys, time, type RefundRequest } from "./familyApi";
import ParentShell, { type ParentNavGroup } from "./ParentShell";

import { usePermissions } from "./permissions";
import { RefundState } from "./RefundRequestList";
import AiChatWidget from "../ai-chat/AiChatWidget";
import { purgeParentLearningCache } from "./parentLearningCache";
import { useMessageRealtime } from "../messages/MessageRealtimeContext";

export function ParentLayout() {
  const { user, isAuthenticated } = useAuthStore();
  const location = useLocation();
  const { can } = usePermissions();
  const { unreadTotal } = useMessageRealtime();
  const client = useQueryClient();
  const viewerId = user?.userId;
  const linked = useQuery({
    queryKey: [...familyKeys, viewerId, "parent"],
    queryFn: familyApi.parentLinks,
    enabled: Boolean(isAuthenticated && user?.role === "PARENT" && can("parent.children")),
    refetchInterval: 10_000,
    retry: false,
  });

  const previous = useRef<{ viewerId?: string; ids: Set<string> } | undefined>(undefined);
  useEffect(() => {
    if (!linked.data) return;
    const ids = new Set(linked.data.flatMap((item) => item.status === "LINKED" && item.student ? [item.student.id] : []));
    if (previous.current?.viewerId === viewerId) {
      for (const id of previous.current?.ids || []) if (!ids.has(id)) purgeParentLearningCache(client, viewerId, id);
    }
    previous.current = { viewerId, ids };
  }, [client, linked.data, viewerId]);

  const activeChildId = useMemo(() => {
    const match = location.pathname.match(/^\/parent\/children\/([^/]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
    return linked.data?.find((item) => item.status === "LINKED" && item.student)?.student?.id ?? null;
  }, [linked.data, location.pathname]);

  const childRoute = (template: string) =>
    activeChildId ? template.replace(":studentId", encodeURIComponent(activeChildId)) : ROUTES.PARENT.HOME;

  const navGroups = useMemo<ParentNavGroup[]>(() => {
    const scheduleHref = activeChildId ? childRoute(ROUTES.PARENT.CHILD_SCHEDULE) : ROUTES.PARENT.CHILDREN;
    return [
      {
        groupTitle: "TỔNG QUAN",
        items: [
          {
            key: ROUTES.PARENT.HOME,
            icon: <DashboardOutlined className="text-[17px]" />,
            label: "Tổng quan",
            path: ROUTES.PARENT.HOME,
          },
        ],
      },
      {
        groupTitle: "THEO DÕI CON",
        items: [
          {
            key: ROUTES.PARENT.CHILDREN,
            icon: <TeamOutlined className="text-[17px]" />,
            label: "Thông tin của con",
            path: ROUTES.PARENT.CHILDREN,
            matchPrefixes: ["/parent/children/"],
          },
          {
            key: ROUTES.PARENT.CLASSES,
            icon: <BookOutlined className="text-[17px]" />,
            label: "Lớp học của con",
            path: ROUTES.PARENT.CLASSES,
          },
          {
            key: scheduleHref,
            icon: <CalendarOutlined className="text-[17px]" />,
            label: "Lịch học",
            path: scheduleHref,
          },
        ],
      },
      ...(can("parent.payment")
        ? [
            {
              groupTitle: "TÀI CHÍNH",
              items: [
                {
                  key: ROUTES.PARENT.PAYMENTS,
                  icon: <DollarOutlined className="text-[17px]" />,
                  label: "Thanh toán & Hoàn tiền",
                  path: ROUTES.PARENT.PAYMENTS,
                },
              ],
            },
          ]
        : []),
      {
        groupTitle: "TƯƠNG TÁC",
        items: [
          ...(can("parent.messaging")
            ? [
                {
                  key: ROUTES.PARENT.MESSAGES,
                  icon: <Badge count={unreadTotal} overflowCount={99}><MessageOutlined className="text-[17px]" /></Badge>,
                  label: "Hộp thư",
                  path: ROUTES.PARENT.MESSAGES,
                },
              ]
            : []),
          {
            key: ROUTES.PARENT.NOTIFICATIONS,
            icon: <BellOutlined className="text-[17px]" />,
            label: "Thông báo",
            path: ROUTES.PARENT.NOTIFICATIONS,
          },
        ],
      },
      {
        groupTitle: "TÀI KHOẢN",
        items: [
          {
            key: ROUTES.PARENT.ACCOUNT,
            icon: <UserOutlined className="text-[17px]" />,
            label: "Tài khoản phụ huynh",
            path: ROUTES.PARENT.ACCOUNT,
          },
        ],
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChildId, can, unreadTotal]);

  if (!isAuthenticated || !user) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (user.role !== "PARENT") {
    return <Navigate to={getRoleHome(user.role)} replace />;
  }

  return (
    <ParentShell navGroups={navGroups}>
      <Outlet />
      <AiChatWidget />
    </ParentShell>
  );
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
    <Link to={item ? `/parent/children/${item.studentId}` : ROUTES.PARENT.HOME}>Quay lại Thông tin của con</Link>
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
  const query = useQuery({ queryKey: [...familyKeys, userId, "refund-case", refundId], queryFn: () => familyApi.parentRefundCase(refundId), refetchInterval: 10_000 });
  const decision = useMutation({ mutationFn: (action: "APPROVE" | "DECLINE") => familyApi.decideTuitionRefund(refundId, action),
    onSuccess: () => client.invalidateQueries({ queryKey: [...familyKeys, userId] }) });
  const item = query.isSuccess ? query.data : undefined;
  return <div className="mx-auto max-w-3xl space-y-4">
    <Link to={item?.studentId ? ROUTES.PARENT.REFUND_HISTORY.replace(":studentId", encodeURIComponent(item.studentId)) : ROUTES.PARENT.PAYMENTS}>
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
