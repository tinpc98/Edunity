import { useState, type ReactNode } from "react";
import { lazy, Suspense } from "react";
import {
  ArrowLeftOutlined, ArrowRightOutlined, CalendarOutlined, CheckCircleOutlined, EllipsisOutlined,
  LineChartOutlined, PlusOutlined, TeamOutlined, WalletOutlined,
} from "@ant-design/icons";
import {
  Alert, App, Avatar, Button, Card, Dropdown, List, Pagination, Select, Space, Tag, Typography,
} from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FetchError } from "../../api/apiClient";
import { ROUTES } from "../../routes/routePaths";
import { useAuthStore } from "../../stores/auth.store";
import { formatVND } from "../../types/payment";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import {
  familyApi, familyKeys, time, verificationLabels, type ChildRefundAction,
  type LinkItem, type RefundAction, type ChildCancellationChoiceItem,
} from "./familyApi";
import { ServerSyncedCountdown } from "../student/enrollments/StudentCancellationChoiceModal";
import { usePermissions } from "./permissions";
import { ParentPendingPhoneLinks } from "./ParentPhonePanels";
import RefundRequestList, { RefundState } from "./RefundRequestList";
import ParentJoinFamilyModal from "./ParentJoinFamilyModal";
import { purgeParentLearningCache } from "./parentLearningCache";
import ParentChildDashboard from "./ParentChildDashboard";
import ScheduleCalendar, { type ScheduleCalendarSession } from "../student/schedule/ScheduleCalendar";
import { getVietnamDayRange, getVietnamWeekRange } from "../student/schedule/scheduleDateUtils";

const LearningProgressDashboard = lazy(() => import("../learning/LearningProgressDashboard"));

const childUrl = (id: string, path: string = ROUTES.PARENT.CHILD) => path.replace(":studentId", encodeURIComponent(id));
const refundUrl = (id: string) => ROUTES.PARENT.REFUND.replace(":requestId", encodeURIComponent(id));
const missingChild = (error: unknown) => error instanceof FetchError && error.status === 404;
const childName = (name?: string) => name?.trim() || "Chưa cập nhật họ tên";
const pageSize = 20;
const panelClass = "min-w-0 border-teal-100 shadow-sm";
const primaryLink = "inline-flex min-h-9 items-center justify-center rounded-lg bg-teal-700 px-3 py-2 text-center text-sm font-semibold text-white hover:bg-teal-800 hover:text-white focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-teal-700";
const secondaryLink = "inline-flex min-h-8 items-center gap-1.5 font-semibold text-teal-800 hover:text-teal-600 hover:underline";

function LoadError({ error, fallback, retry }: { error: unknown; fallback: string; retry: () => void }) {
  return <Alert showIcon type="error" title={getFriendlyErrorMessage(error, fallback)}
    action={<Button onClick={retry}>Thử lại</Button>} />;
}

function ReturnToLinkedChildren({ studentId }: { studentId: string }) {
  return <Navigate replace to={ROUTES.PARENT.HOME} state={{ unavailableStudentId: studentId }} />;
}

export function ParentChildrenPage() {
  const userId = useAuthStore((state) => state.user?.userId);
  const { studentId } = useParams();
  const [search] = useSearchParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { modal } = App.useApp();
  const permissions = usePermissions();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const flow = useQuery({ queryKey: [...familyKeys, userId, "flow"], queryFn: familyApi.flow, refetchInterval: 30_000 });
  const links = useQuery({
    queryKey: [...familyKeys, userId, "parent"], queryFn: familyApi.parentLinks, refetchInterval: 10_000, retry: false,
  });
  const rows = links.isSuccess ? links.data : [];
  const linked = rows.filter((item) => item.status === "LINKED" && item.student && item.student.id !== state?.unavailableStudentId);
  const pending = rows.filter((item) => item.status === "PENDING" && item.initiatedByRole !== "PARENT_CLAIM");
  const sentRequests = rows.filter((item) => item.initiatedByRole === "PARENT_CLAIM");
  const migratedRequest = rows.some((item) => item.closedReason === "FLOW_MIGRATED");
  const canViewChild = permissions.can("parent.children") && permissions.can("parent.learning");
  const canAddChild = permissions.can("parent.invite") && flow.data?.acceptingV4Requests === true;
  const refresh = () => client.invalidateQueries({ queryKey: [...familyKeys, userId] });
  const cancelRequest = useMutation({ mutationFn: familyApi.cancelParentRequest, onSettled: refresh });
  const respond = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "LINKED" | "DECLINED"; student?: string }) => familyApi.respond(id, decision),
    onSuccess: async (_, { decision, student }) => {
      await refresh();
      if (decision === "LINKED" && student && permissions.can("parent.children")) navigate(childUrl(student));
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => familyApi.remove("parent", id), onSuccess: async (_, id) => {
    const child = linked.find((item) => item.id === id)?.student?.id;
    if (child) purgeParentLearningCache(client, userId, child);
    if (child === studentId) navigate(ROUTES.PARENT.HOME, { replace: true, state: { unavailableStudentId: child } });
    await refresh();
  } });
  const askRemove = (id: string) => modal.confirm({
    title: "Bỏ liên kết với học sinh này?", okText: "Bỏ liên kết", cancelText: "Giữ liên kết", okButtonProps: { danger: true },
    onOk: () => remove.mutateAsync(id),
  });

  if (!studentId && links.isSuccess && linked[0]?.student && canViewChild) {
    const params = search.toString();
    return <Navigate replace to={childUrl(linked[0].student.id) + (params ? "?" + params : "")} />;
  }

  const error = respond.error || remove.error || cancelRequest.error;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Typography.Title level={2} className="!mb-0">Thông tin của con</Typography.Title>
      {canAddChild && <Button type="primary" icon={<PlusOutlined aria-hidden />} onClick={() => {
        setInviteOpen(true);
        setRequestSent(false);
      }}>Thêm con</Button>}
    </div>
    {permissions.can("parent.children") && <ParentPendingPhoneLinks />}
    {links.error && <LoadError error={links.error} fallback="Không tải được danh sách con." retry={() => void links.refetch()} />}
    {flow.error && <LoadError error={flow.error} fallback="Không tải được thông tin về mã mời." retry={() => void flow.refetch()} />}
    {!studentId && permissions.error && <LoadError error={permissions.error} fallback="Không tải được quyền truy cập."
      retry={() => void permissions.refetch()} />}
    {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể cập nhật liên kết.")} />}
    {requestSent && <Alert type="success" showIcon title="Đã gửi yêu cầu liên kết. Vui lòng chờ con xác nhận." />}
    {flow.isSuccess && !flow.data.acceptingV4Requests && <Alert showIcon type="info"
      title={flow.data.v4 ? "Edunity đang tạm dừng nhận yêu cầu liên kết mới." : "Luồng liên kết bằng mã của học sinh chưa đến thời điểm mở."} />}
    {migratedRequest && <Alert type="info" showIcon title="Yêu cầu theo luồng cũ đã hết thời gian chuyển tiếp. Bạn có thể xin mã mới từ con để gửi yêu cầu." />}
    {studentId && canViewChild ? <SelectedChild key={studentId} studentId={studentId} links={linked} onRemove={askRemove} /> :
      (links.isPending || permissions.isPending) ? <Card loading className={panelClass} /> : links.isSuccess && !linked.length ?
        <Card className={panelClass}><p className="m-0 text-slate-600">Chưa có thông tin của con.</p></Card> :
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {linked.map((item) => (
            <Card key={item.id} className={panelClass}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    to={item.student ? childUrl(item.student.id) : ROUTES.PARENT.CHILDREN}
                    className="text-base font-bold text-teal-900 hover:text-teal-700"
                  >
                    {childName(item.student?.fullName)}
                  </Link>
                  <div className="mt-1">
                    <Tag color="green" className="!m-0">Đã liên kết</Tag>
                  </div>
                </div>
                <Space wrap>
                  {item.student && canViewChild && (
                    <Link to={childUrl(item.student.id)}>
                      <Button type="primary" className="bg-teal-700 border-none rounded-lg">
                        Theo dõi học tập
                      </Button>
                    </Link>
                  )}
                  <Button danger className="rounded-lg" onClick={() => askRemove(item.id)}>
                    Bỏ liên kết
                  </Button>
                </Space>
              </div>
            </Card>
          ))}
        </div>}
    {pending.length > 0 && <Card size="small" title="Yêu cầu liên kết" className={panelClass}>
      <List dataSource={pending} rowKey="id" renderItem={(item) => <List.Item
        className={search.get("request") === item.id ? "!rounded-lg !bg-teal-50 !px-3" : ""}>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <strong>{childName(item.student?.fullName || item.studentPreview?.fullNameMasked)}</strong>
          {permissions.can("parent.confirm") && <Space wrap>
            <Button type="primary" loading={respond.isPending} onClick={() => respond.mutate({
              id: item.id, decision: "LINKED", student: item.student?.id,
            })}>Xác nhận đúng con</Button>
            <Button danger disabled={respond.isPending} onClick={() => respond.mutate({ id: item.id, decision: "DECLINED" })}>Từ chối</Button>
          </Space>}
        </div>
      </List.Item>} />
    </Card>}
    {sentRequests.length > 0 && <Card size="small" title="Yêu cầu liên kết đã gửi" className={panelClass}>
      <List rowKey="id" dataSource={sentRequests} renderItem={(item) => <List.Item
        className={search.get("request") === item.id ? "!rounded-lg !bg-teal-50 !px-3" : ""}>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div><strong>{childName(item.student?.fullName || item.studentPreview?.fullNameMasked)}</strong>
            <div className="text-sm text-slate-600">Đã gửi {time(item.createdAt)}</div>
          </div>
          <Space wrap>
            <Tag>{item.closedReason ? "Đã hết hạn" : requestLabels[item.status]}</Tag>
            {item.status === "PENDING" && <Button disabled={cancelRequest.isPending} onClick={() => cancelRequest.mutate(item.id)}>Hủy yêu cầu</Button>}
          </Space>
        </div>
      </List.Item>} />
    </Card>}
    {inviteOpen && canAddChild && <ParentJoinFamilyModal close={() => setInviteOpen(false)} sent={() => {
      setInviteOpen(false);
      setRequestSent(true);
      void refresh();
    }} />}
  </div>;
}

const requestLabels = { PENDING: "Chờ học sinh xác nhận", LINKED: "Đã chấp nhận", DECLINED: "Đã từ chối", CANCELLED: "Đã hủy", REMOVED: "Đã bỏ liên kết" };

function SelectedChild({ studentId, links, onRemove }: { studentId: string; links: LinkItem[]; onRemove: (id: string) => void }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: [...familyKeys, userId, "child", studentId], queryFn: () => familyApi.child(studentId),
    refetchInterval: 10_000, retry: false,
  });
  if (missingChild(query.error)) return <ReturnToLinkedChildren studentId={studentId} />;
  if (query.isError) return <LoadError error={query.error} fallback="Không tải được thông tin của con." retry={() => void query.refetch()} />;
  const link = query.data?.link ?? links.find((item) => item.student?.id === studentId);
  return <>
    {link && <ChildProfile studentId={studentId} link={link} links={links} onRemove={() => onRemove(link.id)}
      onChange={(id) => navigate(childUrl(id))} />}
    {query.isPending && <Card loading className={panelClass} />}
    {query.isSuccess && <>
      <ChildCancellationChoicesCard studentId={studentId} />
      <PendingTuitionRefunds studentId={studentId} />
      <ChildActions studentId={studentId} studentName={childName(query.data.link.student?.fullName)} />
      <ParentChildDashboard studentId={studentId} />
    </>}
  </>;
}

function ChildProfile({ studentId, link, links, onRemove, onChange }: {
  studentId: string; link: LinkItem; links: LinkItem[]; onRemove: () => void; onChange: (id: string) => void;
}) {
  const { can } = usePermissions();
  const name = childName(link.student?.fullName);
  const lastNamePart = link.student?.fullName?.trim().split(/\s+/).at(-1);
  const initial = lastNamePart ? Array.from(lastNamePart)[0].toLocaleUpperCase("vi-VN") : undefined;
  const stage = link.verificationStage;
  const verificationLabel = link.financialVerified ? "Đã xác minh quyền hoàn tiền" :
    stage && stage !== "NOT_SUBMITTED" ? verificationLabels[stage] : "Chờ xác minh quyền hoàn tiền";
  const title = link.financialVerified ? "Xem hồ sơ xác minh" : "Xác minh quyền hoàn tiền";
  return <Card className={panelClass}>
    <div className="flex flex-wrap items-start justify-between gap-4 sm:items-center">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <Avatar size={50} className="shrink-0 !bg-teal-100 !font-bold !text-teal-800" icon={initial ? undefined : <TeamOutlined />}>{initial}</Avatar>
        <div className="min-w-0">
          <Typography.Title level={3} className="!mb-1 break-words">{name}</Typography.Title>
          <Tag color="success" icon={<CheckCircleOutlined />}>Đã liên kết</Tag>
        </div>
      </div>
      <div className="flex max-w-full items-center gap-2">
        {links.length > 1 && <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-teal-100 px-2 py-1">
          <label htmlFor="parent-child-picker" className="text-sm font-medium text-slate-700">Đổi con</label>
          <Select id="parent-child-picker" value={studentId} variant="borderless" virtual={false}
            className="w-40 max-w-full" onChange={onChange}
            options={links.map((item) => ({ value: item.student!.id, label: childName(item.student?.fullName) }))} />
        </div>}
        <Dropdown trigger={["click"]} menu={{
          items: [
            { key: "history", label: <Link to={childUrl(studentId, ROUTES.PARENT.REFUND_HISTORY)}>Lịch sử hoàn tiền</Link> },
            { key: "unlink", label: "Bỏ liên kết", danger: true, onClick: onRemove },
          ],
        }}>
          <Button icon={<EllipsisOutlined />} aria-label="Thao tác với liên kết" className="shrink-0" />
        </Dropdown>
      </div>
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-teal-50 pt-3 text-sm">
      <Link className={secondaryLink} to={childUrl(studentId, ROUTES.PARENT.CHILD_PROGRESS)}><LineChartOutlined /> Tiến độ học tập</Link>
      <Link className={secondaryLink} to={childUrl(studentId, ROUTES.PARENT.CHILD_SCHEDULE)}><CalendarOutlined /> Lịch học</Link>
      {can("parent.learning") && can("parent.payment") && <Link className={secondaryLink} to={`${childUrl(studentId, ROUTES.PARENT.CHILD_PROGRESS)}#chi-phi`}>
        <WalletOutlined /> Chi phí học tập
      </Link>}
      <Link className={secondaryLink} to={childUrl(studentId, can("parent.payment") ? ROUTES.PARENT.CHILD_PAYMENTS : ROUTES.PARENT.REFUND_HISTORY)}>
        <WalletOutlined /> {can("parent.payment") ? "Thanh toán & Hoàn tiền" : "Hoàn học phí"}
      </Link>
      <Link className={secondaryLink} to={childUrl(studentId, ROUTES.PARENT.REFUND_VERIFICATION)}>{title}</Link>
      <Tag className="!me-0 !whitespace-normal" color={link.financialVerified ? "success" : "default"}>{verificationLabel}</Tag>
    </div>
  </Card>;
}

const actionLabels: Record<RefundAction, string> = {
  DECIDE: "Xem yêu cầu", START_VERIFICATION: "Bắt đầu xác minh", CONTINUE_VERIFICATION: "Tiếp tục hồ sơ",
  SUPPLEMENT_VERIFICATION: "Bổ sung hồ sơ",
};

function ChildActions({ studentId, studentName }: { studentId: string; studentName: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const { can } = usePermissions();
  const [page, setPage] = useState(1);
  const allowed = can("parent.refund");
  const query = useQuery({
    queryKey: [...familyKeys, userId, "child-actions", studentId, page],
    queryFn: () => familyApi.childActions(studentId, page),
    enabled: allowed, refetchInterval: 10_000, retry: false,
  });
  if (!allowed) return null;
  if (missingChild(query.error)) return <ReturnToLinkedChildren studentId={studentId} />;
  if (query.isError) return <LoadError error={query.error} fallback="Không tải được việc cần xử lý." retry={() => void query.refetch()} />;
  if (query.isPending) return <Card loading className={panelClass} />;
  if (!query.data.total) return null;
  return <Card className="min-w-0 border-amber-200 bg-amber-50/60 shadow-sm"
    title={<SectionTitle icon={<span aria-hidden="true" className="size-2 rounded-full bg-amber-600" />}>Việc cần xử lý</SectionTitle>}>
    <ul className="m-0 list-none divide-y divide-amber-200/60 p-0">
      {query.data.items.map((item) => <li key={item.id} className="py-3 first:pt-0 last:pb-0">
        <RefundActionRow item={item} studentId={studentId} studentName={studentName} />
      </li>)}
    </ul>
    <Paging page={query.data.page} total={query.data.total} onChange={setPage} />
  </Card>;
}

function RefundActionRow({ item, studentId, studentName }: { item: ChildRefundAction; studentId: string; studentName: string }) {
  const isVerification = item.action.endsWith("_VERIFICATION");
  const to = isVerification ? childUrl(studentId, ROUTES.PARENT.REFUND_VERIFICATION) + "?request=" + encodeURIComponent(item.id) : refundUrl(item.id);
  return <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="min-w-0 flex-1 basis-64 space-y-2">
      <div>
        <p className="m-0 break-words font-semibold text-slate-900">{item.scope === "CLASS" ? "Rút khỏi lớp do dời lịch" : "Yêu cầu nghỉ buổi và hoàn tiền"}</p>
        <p className="m-0 break-words text-sm text-slate-700">{item.studentName || studentName} · {item.className || "Lớp học"}</p>
      </div>
      <dl className="m-0 grid max-w-md grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 text-sm sm:gap-x-3">
        <RequestTime label="Lịch cũ" start={item.oldStart} end={item.oldEnd} />
        <ArrowRightOutlined aria-hidden="true" className="text-amber-700" />
        <RequestTime label="Lịch mới" start={item.newStart} end={item.newEnd} />
      </dl>
      <p className="m-0 text-sm text-slate-700">Dự kiến hoàn <strong className="text-teal-800">{item.eligible == null ? "Chờ xác định" : formatVND(item.eligible)}</strong></p>
    </div>
    <Link className={primaryLink} to={to}>{actionLabels[item.action]}</Link>
  </div>;
}

const vietnam = "Asia/Ho_Chi_Minh";
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: vietnam, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const localDate = new Intl.DateTimeFormat("vi-VN", { timeZone: vietnam, day: "2-digit", month: "2-digit", year: "numeric" });

function RequestTime({ label, start, end }: { label: string; start?: string; end?: string }) {
  const date = start ? new Date(start) : undefined;
  return <div>
    <dt className="text-slate-600">{label}</dt>
    <dd className="m-0 flex flex-wrap gap-x-2 text-slate-900">
      {date ? <>
        <span className="tabular-nums">{clock.format(date)}{end && `–${clock.format(new Date(end))}`}</span>
        <span>{localDate.format(date)}</span>
      </> : "Chưa xác định"}
    </dd>
  </div>;
}

function SectionTitle({ icon, children }: { icon?: ReactNode; children: string }) {
  return <h2 className="m-0 flex items-center gap-2 text-base font-semibold text-slate-900">
    {icon && <span aria-hidden="true" className="flex shrink-0 items-center text-teal-700">{icon}</span>}{children}
  </h2>;
}

function Paging({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  return total <= pageSize ? null : <Pagination className="mt-3" size="small" current={page} total={total} pageSize={pageSize}
    onChange={onChange} showSizeChanger={false} />;
}

function BackToChild({ studentId }: { studentId: string }) {
  return <Link className={secondaryLink} to={childUrl(studentId)}><ArrowLeftOutlined /> Thông tin của con</Link>;
}

export function ParentChildProgressPage() {
  const { studentId = "" } = useParams();
  const userId = useAuthStore((state) => state.user?.userId);
  const navigate = useNavigate();
  const { can } = usePermissions();
  const links = useQuery({ queryKey: [...familyKeys, userId, "parent"], queryFn: familyApi.parentLinks,
    refetchInterval: 10_000, retry: false, enabled: can("parent.children") });
  const children = (links.data ?? []).flatMap((item) => item.status === "LINKED" && item.student ? [item.student] : []);

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <BackToChild studentId={studentId} />
      {children.length > 1 && <Select aria-label="Chọn con" className="min-w-48" value={studentId}
        options={children.map(({ id, fullName }) => ({ value: id, label: childName(fullName) }))}
        onChange={(id) => navigate(childUrl(id, ROUTES.PARENT.CHILD_PROGRESS))} />}
    </div>
    <Suspense fallback={<Card loading className={panelClass} />}><LearningProgressDashboard key={studentId} studentId={studentId} /></Suspense>
  </div>;
}

function ChildCancellationChoicesCard({ studentId }: { studentId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...familyKeys, userId, "cancellation-choices", studentId],
    queryFn: () => familyApi.childCancellationChoices(studentId),
    refetchInterval: 15_000,
    retry: false,
  });
  if (query.isError) return <LoadError error={query.error} fallback="Không tải được trạng thái lớp hủy 48 giờ." retry={() => void query.refetch()} />;
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  const tagColorMap: Record<ChildCancellationChoiceItem["choiceStatus"], string> = {
    PENDING_CHOICE: "gold",
    TRANSFERRED: "green",
    REFUND_SELECTED: "blue",
    EXPIRED_AUTO_REFUND: "orange",
  };
  return (
    <Card
      className="min-w-0 border-amber-200 bg-amber-50/40 shadow-sm"
      title={<SectionTitle icon={<WalletOutlined />}>Lớp hủy thiếu sĩ số &amp; Lựa chọn 48 giờ của con</SectionTitle>}
    >
      <p className="mb-3 mt-0 text-xs text-slate-600">
        Học sinh trực tiếp xác nhận chuyển lớp hoặc chọn hoàn trả trong vòng 48 giờ kể từ thời điểm hủy lớp. Phụ huynh theo dõi trạng thái và tiến độ hoàn tiền tại đây.
      </p>
      <List
        dataSource={items}
        rowKey="enrollmentId"
        renderItem={(item) => (
          <List.Item>
            <div className="flex w-full flex-col gap-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm text-slate-900">{item.sourceClass?.className || "Lớp học đã hủy"}</strong>
                  <Tag color={tagColorMap[item.choiceStatus]} className="border-none font-semibold">
                    {item.choiceStatusLabel}
                  </Tag>
                </div>
                {item.choiceStatus === "PENDING_CHOICE" && (
                  <ServerSyncedCountdown deadlineAt={item.deadlineAt} serverNow={item.serverNow} />
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
                <span>Hạn chọn 48 giờ: {item.deadlineAt ? time(item.deadlineAt) : "—"}</span>
                {item.paymentSummary.paidViaPayment > 0 && (
                  <span>Đã thanh toán: <strong>{formatVND(item.paymentSummary.paidViaPayment)}</strong></span>
                )}
                {item.paymentSummary.paidViaScholarship > 0 && (
                  <span>Học bổng: <strong>{formatVND(item.paymentSummary.paidViaScholarship)}</strong></span>
                )}
              </div>
              {item.transferredTo && (
                <div className="text-emerald-700 font-medium">
                  Lớp học mới: <strong>{item.transferredTo.className}</strong> (GV: {item.transferredTo.teacherName})
                </div>
              )}
              {item.refundCase && (
                <div className="flex flex-wrap items-center gap-2 text-slate-700">
                  <span>
                    Hồ sơ hoàn tiền #{item.refundCase.caseNumber}: <strong>{item.refundStatusLabel || item.refundCase.status}</strong>{" "}
                    ({formatVND(item.refundCase.approvedAmount ?? item.refundCase.eligibleAmount)})
                  </span>
                  {item.refundCase.id && item.refundCase.canViewOwnRefundDetail && (
                    <Link
                      className={secondaryLink}
                      to={ROUTES.PARENT.REFUND_CASE.replace(":refundId", encodeURIComponent(item.refundCase.id))}
                    >
                      Xem hồ sơ hoàn tiền
                    </Link>
                  )}
                </div>
              )}
            </div>
          </List.Item>
        )}
      />
    </Card>
  );
}

function PendingTuitionRefunds({ studentId }: { studentId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const { can } = usePermissions();
  const allowed = can("parent.refund");
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: [...familyKeys, userId, "tuition-actions", studentId, page],
    queryFn: () => familyApi.refundActions(studentId, page), enabled: allowed, retry: false, refetchInterval: 10_000 });
  if (!allowed) return null;
  if (query.isError) return <LoadError error={query.error} fallback="Không tải được yêu cầu hoàn học phí." retry={() => void query.refetch()} />;
  if (!query.data?.total) return null;
  return <Card className={panelClass} title={<SectionTitle icon={<WalletOutlined />}>Hoàn học phí chờ bạn xác nhận</SectionTitle>}>
    <List dataSource={query.data.items} rowKey="id" renderItem={(item) => <List.Item>
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div><strong>{item.className || item.caseNumber}</strong><div>{formatVND(item.eligibleAmount)}</div></div>
        <Link className={primaryLink} to={ROUTES.PARENT.REFUND_CASE.replace(":refundId", encodeURIComponent(item.id))}>Xem và xác nhận</Link>
      </div>
    </List.Item>} />
    <Paging page={page} total={query.data.total} onChange={setPage} />
  </Card>;
}

export function ParentChildSchedulePage() {
  const { studentId } = useParams();
  return <FullSchedule key={studentId} studentId={studentId!} />;
}

export function ParentSchedulePage() {
  const userId = useAuthStore((state) => state.user?.userId);
  const [searchParams, setSearchParams] = useSearchParams();
  const [baseDate, setBaseDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<"TODAY" | "WEEK">("WEEK");
  const range = viewMode === "TODAY" ? getVietnamDayRange(new Date()) : getVietnamWeekRange(baseDate);
  const rangeStart = "start" in range ? range.start : range.monday;
  const rangeEnd = "end" in range ? range.end : range.sunday;
  const linksQuery = useQuery({
    queryKey: [...familyKeys, userId, "parent"],
    queryFn: familyApi.parentLinks,
    enabled: Boolean(userId),
    retry: false,
    refetchInterval: 10_000,
  });
  const linkedStudents = (linksQuery.data ?? []).filter((item) => item.status === "LINKED" && item.student);
  const requestedStudentId = searchParams.get("studentId");
  const activeStudent = linkedStudents.find((item) => item.student!.id === requestedStudentId)?.student
    ?? linkedStudents[0]?.student;
  const scheduleQuery = useQuery({
    queryKey: [...familyKeys, userId, "child-schedule", activeStudent?.id, 1, 100, rangeStart.toISOString(), rangeEnd.toISOString()],
    queryFn: () => familyApi.childSchedule(activeStudent!.id, 1, 100, { from: rangeStart.toISOString(), to: rangeEnd.toISOString() }),
    enabled: Boolean(activeStudent?.id),
    retry: false,
    refetchInterval: 10_000,
  });
  const navigate = useNavigate();

  if (linksQuery.isPending) return <Card loading className={panelClass} />;
  if (linksQuery.isError) return <LoadError error={linksQuery.error} fallback="Không tải được danh sách con đã liên kết." retry={() => void linksQuery.refetch()} />;
  if (!activeStudent) return <Card className={panelClass} title="Lịch học"><div className="py-5 text-center text-sm text-slate-500">Chưa có học sinh nào được liên kết.</div></Card>;
  if (missingChild(scheduleQuery.error)) return <ReturnToLinkedChildren studentId={activeStudent.id} />;

  const sessions: ScheduleCalendarSession[] = (scheduleQuery.data?.items ?? []).map((item) => ({
    id: item._id,
    classId: item.classId,
    className: item.className,
    title: item.title,
    startDatetime: item.startDatetime,
    endDatetime: item.endDatetime,
    status: item.status,
    sessionNumber: item.sessionNumber ?? undefined,
  }));

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 space-y-4 overflow-x-hidden">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} className="!mb-1">Lịch học</Typography.Title>
          <Typography.Text type="secondary">Lịch của {childName(activeStudent.fullName)}</Typography.Text>
        </div>
        <Select
          aria-label="Chọn con để xem lịch học"
          value={activeStudent.id}
          className="min-w-48"
          options={linkedStudents.map((item) => ({ value: item.student!.id, label: childName(item.student!.fullName) }))}
          onChange={(studentId) => setSearchParams({ studentId }, { replace: true })}
        />
      </div>
      {scheduleQuery.isError && !missingChild(scheduleQuery.error) && <LoadError error={scheduleQuery.error} fallback="Không tải được lịch của con." retry={() => void scheduleQuery.refetch()} />}
      {!scheduleQuery.isError && <ScheduleCalendar
        sessions={sessions}
        loading={scheduleQuery.isPending}
        title={`Lịch học của ${childName(activeStudent.fullName)}`}
        emptyDescription="Không có buổi học trong khoảng thời gian đang chọn."
        baseDate={baseDate}
        onBaseDateChange={setBaseDate}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onOpenSession={(session) => navigate(`${ROUTES.PARENT.CHILD_CLASS_DETAIL
          .replace(":studentId", encodeURIComponent(activeStudent.id))
          .replace(":classId", encodeURIComponent(session.classId))}/sessions/${encodeURIComponent(session.id)}`)}
      />}
    </div>
  );
}

function FullSchedule({ studentId }: { studentId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const navigate = useNavigate();
  const [baseDate, setBaseDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<"TODAY" | "WEEK">("WEEK");
  const range = viewMode === "TODAY" ? getVietnamDayRange(new Date()) : getVietnamWeekRange(baseDate);
  const rangeStart = "start" in range ? range.start : range.monday;
  const rangeEnd = "end" in range ? range.end : range.sunday;
  const query = useQuery({ queryKey: [...familyKeys, userId, "child-schedule", studentId, 1, 100, rangeStart.toISOString(), rangeEnd.toISOString()],
    queryFn: () => familyApi.childSchedule(studentId, 1, 100, { from: rangeStart.toISOString(), to: rangeEnd.toISOString() }), retry: false, refetchInterval: 10_000 });
  if (missingChild(query.error)) return <ReturnToLinkedChildren studentId={studentId} />;
  if (query.isError) return <div className="mx-auto w-full max-w-6xl space-y-4"><BackToChild studentId={studentId} /><LoadError error={query.error} fallback="Không tải được lịch của con." retry={() => void query.refetch()} /></div>;
  const sessions: ScheduleCalendarSession[] = (query.data?.items ?? []).map((item) => ({
    id: item._id, classId: item.classId, className: item.className, title: item.title,
    startDatetime: item.startDatetime, endDatetime: item.endDatetime, status: item.status,
    sessionNumber: item.sessionNumber ?? undefined,
  }));
  return <div className="mx-auto w-full max-w-6xl min-w-0 space-y-4 overflow-x-hidden">
    <BackToChild studentId={studentId} />
    <ScheduleCalendar
      sessions={sessions}
      loading={query.isPending}
      title={`Lịch học của ${query.data?.student.fullName ? childName(query.data.student.fullName) : "con"}`}
      emptyDescription="Không có buổi học trong khoảng thời gian đang chọn."
      baseDate={baseDate}
      onBaseDateChange={setBaseDate}
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      onOpenSession={(session) => navigate(`${ROUTES.PARENT.CHILD_CLASS_DETAIL
        .replace(":studentId", encodeURIComponent(studentId))
        .replace(":classId", encodeURIComponent(session.classId))}/sessions/${encodeURIComponent(session.id)}`)}
    />
  </div>;
}

export function ParentRefundHistoryPage() {
  const { studentId } = useParams();
  return <RefundHistory key={studentId} studentId={studentId!} />;
}

function RefundHistory({ studentId }: { studentId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const { can } = usePermissions();
  const [requestsPage, setRequestsPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const requests = useQuery({ queryKey: [...familyKeys, userId, "child-refunds", studentId, requestsPage],
    queryFn: () => familyApi.childRefunds(studentId, requestsPage), retry: false });
  const history = useQuery({ queryKey: [...familyKeys, userId, "child-history", studentId, historyPage],
    queryFn: () => familyApi.refundHistory(studentId, historyPage), retry: false });
  if (missingChild(requests.error) || missingChild(history.error)) return <ReturnToLinkedChildren studentId={studentId} />;
  return <div className="mx-auto max-w-4xl space-y-4">
    <BackToChild studentId={studentId} />
    <Typography.Title level={2} className="!mb-1">Lịch sử hoàn tiền</Typography.Title>
    <PendingTuitionRefunds studentId={studentId} />
    {requests.isError ? <LoadError error={requests.error} fallback="Không tải được yêu cầu hoàn tiền." retry={() => void requests.refetch()} /> :
      <RefundRequestList title="Yêu cầu hoàn tiền theo lịch" data={requests.data} loading={requests.isPending}
        page={requestsPage} onPage={setRequestsPage} action={(item) => <Link to={refundUrl(item.id)}>Xem yêu cầu</Link>} />}
    {history.isError ? <LoadError error={history.error} fallback="Không tải được lịch sử hoàn tiền." retry={() => void history.refetch()} /> :
      <Card title="Hồ sơ hoàn tiền">
        <List dataSource={history.data?.items ?? []} rowKey="id" loading={history.isPending}
          locale={{ emptyText: "Chưa có hồ sơ hoàn tiền" }} renderItem={(item) => <List.Item>
            <Space wrap><strong>{item.caseNumber}</strong>{item.className}
              <RefundState status="APPROVED" refundStatus={item.status} />{formatVND(item.approvedAmount ?? item.eligibleAmount)}
              {can("parent.refund") && <Link to={ROUTES.PARENT.REFUND_CASE.replace(":refundId", encodeURIComponent(item.id))}>
                Xem hồ sơ
              </Link>}
            </Space>
          </List.Item>} />
        <Paging page={historyPage} total={history.data?.total ?? 0} onChange={setHistoryPage} />
      </Card>}
  </div>;
}
