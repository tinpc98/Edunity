import { useState, type ReactNode } from "react";
import {
  ArrowLeftOutlined, ArrowRightOutlined, CalendarOutlined, CheckCircleOutlined, EllipsisOutlined,
  LineChartOutlined, PlusOutlined, RightOutlined, TeamOutlined, WalletOutlined,
} from "@ant-design/icons";
import {
  Alert, App, Avatar, Button, Card, Dropdown, List, Modal, Pagination, QRCode, Select, Space, Tabs, Tag, Typography,
} from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FetchError } from "../../api/apiClient";
import { ROUTES } from "../../routes/routePaths";
import { useAuthStore } from "../../stores/auth.store";
import { formatVND } from "../../types/payment";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import {
  familyApi, familyKeys, time, verificationLabels, type ChildClass, type ChildRefundAction,
  type AttendanceResult, type ChildSession, type LinkItem, type RefundAction,
} from "./familyApi";
import { usePermissions } from "./permissions";
import RefundRequestList, { RefundState } from "./RefundRequestList";

const childUrl = (id: string, path: string = ROUTES.PARENT.CHILD) => path.replace(":studentId", encodeURIComponent(id));
const refundUrl = (id: string) => ROUTES.PARENT.REFUND.replace(":requestId", encodeURIComponent(id));
const missingChild = (error: unknown) => error instanceof FetchError && error.status === 404;
const childName = (name?: string) => name?.trim() || "Chưa cập nhật họ tên";
const className = (cls: Pick<ChildClass, "className" | "courseTitle">) => cls.className?.trim() || cls.courseTitle?.trim() || "Lớp học";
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
  const links = useQuery({
    queryKey: [...familyKeys, userId, "parent"], queryFn: familyApi.parentLinks, refetchInterval: 10_000, retry: false,
  });
  const linked = links.data?.filter((item) => item.status === "LINKED" && item.student &&
    item.student.id !== state?.unavailableStudentId) ?? [];
  const pending = links.data?.filter((item) => item.status === "PENDING" && item.student) ?? [];
  const refresh = () => client.invalidateQueries({ queryKey: [...familyKeys, userId] });
  const invite = useMutation({ mutationFn: familyApi.newInvite });
  const respond = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "LINKED" | "DECLINED"; student?: string }) => familyApi.respond(id, decision),
    onSuccess: async (_, { decision, student }) => {
      await refresh();
      if (decision === "LINKED" && student && permissions.can("parent.children")) navigate(childUrl(student));
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => familyApi.remove("parent", id), onSuccess: refresh });
  const askRemove = (id: string) => modal.confirm({
    title: "Bỏ liên kết với học sinh này?", okText: "Bỏ liên kết", cancelText: "Giữ liên kết", okButtonProps: { danger: true },
    onOk: () => remove.mutateAsync(id),
  });

  if (!studentId && links.isSuccess && linked[0]?.student && permissions.can("parent.children")) {
    const params = search.toString();
    return <Navigate replace to={childUrl(linked[0].student.id) + (params ? "?" + params : "")} />;
  }

  const error = respond.error || remove.error;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Typography.Title level={2} className="!mb-0">Con đã liên kết</Typography.Title>
      {permissions.can("parent.invite") && <Button type="primary" icon={<PlusOutlined />} onClick={() => {
        setInviteOpen(true);
        invite.mutate();
      }}>Thêm con</Button>}
    </div>
    {links.error && <LoadError error={links.error} fallback="Không tải được danh sách con." retry={() => void links.refetch()} />}
    {!studentId && permissions.error && <LoadError error={permissions.error} fallback="Không tải được quyền truy cập."
      retry={() => void permissions.refetch()} />}
    {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể cập nhật liên kết.")} />}
    {studentId ? <SelectedChild key={studentId} studentId={studentId} links={linked} onRemove={askRemove} /> :
      (links.isPending || permissions.isPending) ? <Card loading className={panelClass} /> : links.isSuccess && !linked.length ?
        <Card className={panelClass}><p className="m-0 text-slate-600">Chưa có con đã liên kết.</p></Card> :
        linked.map((item) => <Card key={item.id} className={panelClass}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{childName(item.student?.fullName)}</strong>
            <Button danger onClick={() => askRemove(item.id)}>Bỏ liên kết</Button>
          </div>
        </Card>)}
    {pending.length > 0 && <Card size="small" title="Yêu cầu liên kết" className={panelClass}>
      <List dataSource={pending} rowKey="id" renderItem={(item) => <List.Item
        className={search.get("request") === item.id ? "!rounded-lg !bg-teal-50 !px-3" : ""}>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <strong>{childName(item.student?.fullName)}</strong>
          {permissions.can("parent.confirm") && <Space wrap>
            <Button type="primary" loading={respond.isPending} onClick={() => respond.mutate({
              id: item.id, decision: "LINKED", student: item.student?.id,
            })}>Xác nhận đúng con</Button>
            <Button danger disabled={respond.isPending} onClick={() => respond.mutate({ id: item.id, decision: "DECLINED" })}>Từ chối</Button>
          </Space>}
        </div>
      </List.Item>} />
    </Card>}
    <Modal title="Thêm con" open={inviteOpen && permissions.can("parent.invite")} footer={null} onCancel={() => setInviteOpen(false)}>
      {invite.isPending && <Card loading />}
      {invite.error && <LoadError error={invite.error} fallback="Không tạo được mã liên kết." retry={() => invite.mutate()} />}
      {invite.isSuccess && <Space align="start" wrap>
        <QRCode value={`${window.location.origin}${ROUTES.STUDENT.FAMILY}#invite=${invite.data.token}`} />
        <div className="max-w-60">
          <p className="font-semibold">Mã liên kết dùng một lần</p>
          <p className="text-2xl font-bold tracking-widest text-teal-900" aria-label="Mã liên kết">{invite.data.code}</p>
          <p>Hạn dùng {time(invite.data.expiresAt)}</p>
          <p>Học sinh mở trang Phụ huynh để quét QR hoặc nhập mã.</p>
        </div>
      </Space>}
    </Modal>
  </div>;
}

function SelectedChild({ studentId, links, onRemove }: { studentId: string; links: LinkItem[]; onRemove: (id: string) => void }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: [...familyKeys, userId, "child", studentId], queryFn: () => familyApi.child(studentId),
    refetchInterval: 10_000, retry: false,
  });
  if (missingChild(query.error)) return <ReturnToLinkedChildren studentId={studentId} />;
  const link = query.data?.link ?? links.find((item) => item.student?.id === studentId);
  return <>
    {link && <ChildProfile studentId={studentId} link={link} links={links} onRemove={() => onRemove(link.id)}
      onChange={(id) => navigate(childUrl(id))} />}
    {query.isError && <LoadError error={query.error} fallback="Không tải được thông tin của con." retry={() => void query.refetch()} />}
    {query.isPending && <Card loading className={panelClass} />}
    {query.isSuccess && <>
      <PendingTuitionRefunds studentId={studentId} />
      <ChildActions studentId={studentId} studentName={childName(query.data.link.student?.fullName)} />
      <div className="grid items-start gap-4 lg:grid-cols-5">
        <Card className={panelClass + " lg:col-span-3"} title={<SectionTitle icon={<CalendarOutlined />}>Lịch học sắp tới</SectionTitle>}>
          <ScheduleRows sessions={query.data.sessions} />
          {query.data.sessions.length > 0 && <div className="mt-4 border-t border-teal-50 pt-3">
            <Link className={secondaryLink} to={childUrl(studentId, ROUTES.PARENT.CHILD_SCHEDULE)}>
              Xem toàn bộ lịch <RightOutlined className="text-xs" />
            </Link>
          </div>}
        </Card>
        <ChildClasses classes={query.data.classes} />
      </div>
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
const calendarDay = new Intl.DateTimeFormat("vi-VN", { timeZone: vietnam, weekday: "long", day: "numeric", month: "numeric" });
const calendarKey = new Intl.DateTimeFormat("en-CA", { timeZone: vietnam, year: "numeric", month: "numeric", day: "numeric" });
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

function ScheduleRows({ sessions }: { sessions: ChildSession[] }) {
  if (!sessions.length) return <p className="m-0 text-slate-600">Chưa có buổi học sắp tới</p>;
  const days = new Map<string, ChildSession[]>();
  for (const lesson of sessions) {
    const day = calendarKey.format(new Date(lesson.startDatetime));
    const list = days.get(day) || [];
    list.push(lesson);
    days.set(day, list);
  }
  return <div className="space-y-4">
    {[...days.entries()].map(([day, lessons]) => <section key={day}>
      <h3 className="m-0 mb-1 rounded-md bg-teal-50 px-2.5 py-1.5 text-sm font-semibold text-teal-900">
        {calendarDay.format(new Date(lessons[0].startDatetime))}
      </h3>
      <ul className="m-0 list-none divide-y divide-teal-50 p-0">
        {lessons.map((lesson) => <li key={lesson._id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-2.5 py-2">
          <time className="shrink-0 text-sm font-semibold tabular-nums text-teal-800" dateTime={lesson.startDatetime}>
            {clock.format(new Date(lesson.startDatetime))}–{clock.format(new Date(lesson.endDatetime))}
          </time>
          <span className="min-w-0 flex-1 basis-28 break-words font-medium text-slate-900">
            {className(lesson)}{lesson.sessionNumber ? ` · Buổi ${lesson.sessionNumber}` : ""}
          </span>
        </li>)}
      </ul>
    </section>)}
  </div>;
}

function ChildClasses({ classes }: { classes: ChildClass[] }) {
  const completed = (cls: ChildClass) => cls.enrollmentStatus === "COMPLETED" || cls.status === "COMPLETED";
  const items = (data: ChildClass[], emptyText: string) => data.length ? <ul className="m-0 list-none divide-y divide-teal-50 p-0">
    {data.map((cls) => <li key={cls._id}>
      <Link to={ROUTES.CLASS_DETAIL.replace(":classId", cls._id)}
        className="flex items-center justify-between gap-3 rounded-md px-2 py-2.5 font-medium text-slate-800 hover:bg-teal-50 hover:text-teal-800">
        <span className="min-w-0 break-words">{className(cls)}</span><RightOutlined aria-hidden="true" className="shrink-0 text-xs text-teal-700" />
      </Link>
    </li>)}
  </ul> : <p className="m-0 pb-1 text-slate-600">{emptyText}</p>;
  return <Card className={panelClass + " lg:col-span-2"} title={<SectionTitle icon={<TeamOutlined />}>Lớp của con</SectionTitle>}>
    <Tabs defaultActiveKey="current" size="small" className="[&_.ant-tabs-nav]:!mb-2" items={[
      { key: "current", label: "Đang học", children: items(classes.filter((cls) => !completed(cls)), "Chưa có lớp đang học") },
      { key: "done", label: "Đã hoàn thành", children: items(classes.filter(completed), "Chưa có lớp đã hoàn thành") },
    ]} />
  </Card>;
}

function Paging({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  return total <= pageSize ? null : <Pagination className="mt-3" size="small" current={page} total={total} pageSize={pageSize}
    onChange={onChange} showSizeChanger={false} />;
}

function BackToChild({ studentId }: { studentId: string }) {
  return <Link className={secondaryLink} to={childUrl(studentId)}><ArrowLeftOutlined /> Con đã liên kết</Link>;
}

const attendanceLabels: Record<AttendanceResult, string> = {
  PRESENT: "Có mặt", LATE: "Đi muộn", ABSENT: "Vắng", EXCUSED: "Vắng có phép", NOT_EVALUATED: "Chưa có kết quả",
};

export function ParentChildProgressPage() {
  const { studentId = "" } = useParams();
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({ queryKey: [...familyKeys, userId, "progress", studentId],
    queryFn: () => familyApi.childProgress(studentId), retry: false });
  if (missingChild(query.error)) return <ReturnToLinkedChildren studentId={studentId} />;
  return <div className="space-y-4">
    <BackToChild studentId={studentId} />
    <div>
      <Typography.Title level={2} className="!mb-1">Tiến độ học tập</Typography.Title>
      {query.data && <Typography.Text>{childName(query.data.student.fullName)}</Typography.Text>}
    </div>
    {query.isError && <LoadError error={query.error} fallback="Không tải được tiến độ học tập." retry={() => void query.refetch()} />}
    {query.isPending && <Card loading className={panelClass} />}
    {query.isSuccess && query.data.classes.length === 0 && <Card className={panelClass}>Chưa có lớp học để theo dõi.</Card>}
    {query.isSuccess && <div className="grid items-start gap-4 md:grid-cols-2">
      {query.data.classes.map((cls) => <Card key={cls._id} className={panelClass} title={<div className="whitespace-normal py-2">{className(cls)}</div>}
        extra={<Tag color={cls.status === "COMPLETED" || cls.enrollmentStatus === "COMPLETED" ? "success" : "cyan"}>
          {cls.status === "COMPLETED" || cls.enrollmentStatus === "COMPLETED" ? "Hoàn thành" : cls.status === "OPEN" ? "Sắp học" : "Đang học"}
        </Tag>}>
        <dl className="m-0 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-teal-50 px-3 py-2">
            <dt className="text-sm text-slate-600">Buổi đã diễn ra</dt><dd className="m-0 text-2xl font-semibold text-teal-900">{cls.completed}</dd>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <dt className="text-sm text-slate-600">Buổi sắp tới</dt><dd className="m-0 text-2xl font-semibold text-slate-800">{cls.upcoming}</dd>
          </div>
        </dl>
        {cls.completed > 0 && <div className="mt-4">
          <Typography.Text strong>Điểm danh</Typography.Text>
          <div className="mt-2 flex flex-wrap gap-2">
            {(Object.keys(attendanceLabels) as AttendanceResult[]).filter((key) => cls.attendance[key] > 0).map((key) =>
              <Tag className="!m-0" key={key} color={key === "PRESENT" ? "success" : key === "ABSENT" ? "error" : key === "LATE" ? "gold" : "default"}>
                {attendanceLabels[key]} {cls.attendance[key]}
              </Tag>)}
          </div>
        </div>}
      </Card>)}
    </div>}
  </div>;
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

function FullSchedule({ studentId }: { studentId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: [...familyKeys, userId, "child-schedule", studentId, page],
    queryFn: () => familyApi.childSchedule(studentId, page), retry: false, refetchInterval: 10_000 });
  if (missingChild(query.error)) return <ReturnToLinkedChildren studentId={studentId} />;
  return <div className="mx-auto max-w-3xl space-y-4">
    <BackToChild studentId={studentId} />
    <div>
      <Typography.Title level={2} className="!mb-1">Lịch học sắp tới</Typography.Title>
      {query.isSuccess && <Typography.Text>{childName(query.data.student.fullName)}</Typography.Text>}
    </div>
    {query.isError && <LoadError error={query.error} fallback="Không tải được lịch của con." retry={() => void query.refetch()} />}
    {query.isPending && <Card loading className={panelClass} />}
    {query.isSuccess && <Card className={panelClass}>
      <ScheduleRows sessions={query.data.items} />
      <Paging page={query.data.page} total={query.data.total} onChange={setPage} />
    </Card>}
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
