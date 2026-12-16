import { useState } from "react";
import { Alert, Button, Card, Checkbox, Empty, Form, Input, Modal, Pagination, Select, Skeleton, Space, Tag } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../stores/auth.store";
import { familyKeys } from "./familyApi";
import { ParentPhoneError } from "./ParentOtpFields";
import { parentPhoneApi, relationshipLabel, relationshipOptions, type ParentDeclaration, type ParentLinkStatus } from "./parentPhoneApi";

const statusLabel: Record<ParentLinkStatus, [string, string]> = {
  PENDING_VERIFICATION: ["gold", "Chờ phụ huynh xác nhận"], ACTIVE: ["green", "Đã liên kết"],
  REJECTED: ["red", "Phụ huynh đã từ chối"], REVOKED: ["default", "Đã thu hồi"], SUSPENDED: ["default", "Đang đình chỉ"],
};
const deliveryLabel: Record<string, string> = {
  PENDING: "Lời mời đang chờ gửi", PROCESSING: "Đang gửi lời mời", SENT: "Đã gửi lời mời",
  DELIVERED: "Đã chuyển lời mời", FAILED: "Gửi lời mời chưa thành công", CANCELLED: "Lời mời đã hết hiệu lực",
};
const time = (value?: string) => value ? new Date(value).toLocaleString("vi-VN") : "—";
const linkKeys = ["parent-phone-links"] as const;
const ID_FORM = "parent-phone-declare";

function Status({ status }: { status: ParentLinkStatus }) {
  const [color, label] = statusLabel[status];
  return <Tag color={color}>{label}</Tag>;
}

export function StudentParentPhonePanel() {
  const viewer = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const key = [...linkKeys, "student", viewer];
  const query = useQuery({ queryKey: key, queryFn: parentPhoneApi.studentLinks, retry: false,
    refetchInterval: (state) => state.state.data?.some((row) => row.status === "PENDING_VERIFICATION") ? 15_000 : false });
  const [edit, setEdit] = useState<{ id?: string }>();
  const [change, setChange] = useState<string>();
  const [reason, setReason] = useState("");
  const invalidate = () => void client.invalidateQueries({ queryKey: key });
  const save = useMutation({ mutationFn: (values: ParentDeclaration) => parentPhoneApi.declare(values, edit?.id), onSuccess: () => {
    setEdit(undefined); invalidate();
  } });
  const resend = useMutation({ mutationFn: parentPhoneApi.resend, onSuccess: invalidate });
  const request = useMutation({ mutationFn: () => parentPhoneApi.changeRequest(change!, reason), onSuccess: () => {
    setChange(undefined); setReason(""); invalidate();
  } });
  return <Card title="Thông tin phụ huynh" className="rounded-2xl border-teal-100">
    <ParentPhoneError error={query.error || resend.error || request.error} />
    {query.isPending && <Skeleton active paragraph={{ rows: 2 }} />}
    {query.data?.length === 0 && <Alert type="info" showIcon title="Bổ sung số điện thoại phụ huynh"
      description="Edunity sẽ gửi lời mời xác nhận. Bạn vẫn có thể tiếp tục học trong thời gian chờ."
      action={<Button type="primary" onClick={() => { save.reset(); setEdit({}); }}>Bổ sung</Button>} />}
    {query.data?.length ? <div className="space-y-3">
      {query.data.map((row) => <section className="rounded-xl border border-slate-200 p-3" key={row.id}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{row.fullName || relationshipLabel[row.relationship]} · {row.phoneMasked}</strong><Status status={row.status} />
        </div>
        <p className="mt-2 text-sm text-slate-600">{relationshipLabel[row.relationship]} · {row.verificationLevel === "PHONE_VERIFIED" ? "Đã xác thực số điện thoại" : "Chưa xác thực số điện thoại"}
          {row.acceptedAt ? ` · ${time(row.acceptedAt)}` : ""}</p>
        <Space wrap>
          {row.status === "PENDING_VERIFICATION" ? <>
            <span className="text-sm text-slate-600">{row.delivery && deliveryLabel[row.delivery]}</span>
            <Button loading={resend.isPending && resend.variables === row.id} onClick={() => resend.mutate(row.id)}>Gửi lại lời mời</Button>
            <Button type="link" onClick={() => { save.reset(); setEdit({ id: row.id }); }}>Sửa số điện thoại</Button>
          </> : row.changeRequestedAt ? <span className="text-sm text-slate-600">Đã gửi yêu cầu hỗ trợ</span> :
            <Button type="link" onClick={() => { request.reset(); setChange(row.id); setReason(""); }}>Yêu cầu thay đổi thông tin</Button>}
        </Space>
      </section>)}
    </div> : null}
    <Modal open={Boolean(edit)} destroyOnHidden title="Thông tin phụ huynh" onCancel={() => setEdit(undefined)}
      okButtonProps={{ form: ID_FORM, htmlType: "submit", loading: save.isPending }} okText="Lưu và gửi lời mời" cancelText="Hủy">
      <ParentPhoneError error={save.error} />
      <Form layout="vertical" id={ID_FORM} onFinish={(values: ParentDeclaration) => save.mutate(values)}>
        <Form.Item label="Số điện thoại phụ huynh" name="phone" rules={[{ required: true }]}>
          <Input type="tel" inputMode="tel" maxLength={40} size="large" />
        </Form.Item>
        <Form.Item label="Mối quan hệ" name="relationship" rules={[{ required: true }]}><Select options={relationshipOptions} size="large" /></Form.Item>
        <Form.Item label="Họ tên phụ huynh (không bắt buộc)" name="fullName"><Input size="large" maxLength={100} /></Form.Item>
      </Form>
    </Modal>
    <Modal open={Boolean(change)} title="Yêu cầu thay đổi thông tin" onCancel={() => setChange(undefined)} okText="Gửi yêu cầu"
      onOk={() => request.mutate()} okButtonProps={{ disabled: !reason.trim(), loading: request.isPending }}>
      <ParentPhoneError error={request.error} />
      <label className="block">Lý do<Input.TextArea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={3} /></label>
    </Modal>
  </Card>;
}

export function ParentPendingPhoneLinks() {
  const viewer = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const queryKey = [...linkKeys, "parent", viewer];
  const query = useQuery({ queryKey, queryFn: parentPhoneApi.requests, retry: false });
  const [choice, setChoice] = useState<{ id: string; name: string }>();
  const [notifications, setNotifications] = useState(false);
  const decide = useMutation({ mutationFn: ({ id, accept, report }: { id: string; accept: boolean; report?: boolean }) =>
    parentPhoneApi.decide(id, accept, notifications, report),
    onSuccess: () => {
      setChoice(undefined);
      setNotifications(false);
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: familyKeys });
    },
  });
  if (!query.isError && !query.data?.length) return null;
  return <Card title="Yêu cầu liên kết mới" className="rounded-2xl border-teal-100">
    <ParentPhoneError error={query.error || decide.error} />
    {query.data?.map((row) => <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-2" key={row.id}>
      <div><strong>{row.fullName}</strong><p className="text-sm text-slate-600">
        {row.schoolGrade ? `Lớp ${row.schoolGrade} · ` : ""}{relationshipLabel[row.relationship]} · {time(row.invitedAt)}</p></div>
      <Space wrap>
        <Button type="primary" disabled={decide.isPending} onClick={() => { setChoice({ id: row.id, name: row.fullName }); setNotifications(false); }}>Đồng ý</Button>
        <Button disabled={decide.isPending} onClick={() => decide.mutate({ id: row.id, accept: false })}>Từ chối</Button>
        <Button type="link" disabled={decide.isPending} onClick={() => decide.mutate({ id: row.id, accept: false, report: true })}>
          Báo cáo yêu cầu không hợp lệ
        </Button>
      </Space>
    </div>)}
    {choice && <Modal open title={`Xác nhận liên kết với ${choice.name}`} okText="Đồng ý liên kết" cancelText="Quay lại"
      onCancel={() => setChoice(undefined)} onOk={() => decide.mutate({ id: choice.id, accept: true })} confirmLoading={decide.isPending}>
      <ParentPhoneError error={decide.error} />
      <p className="my-3">Liên kết cho phép xem kết quả học tập và lịch học của học sinh.</p>
      <Checkbox checked={notifications} onChange={(event) => setNotifications(event.target.checked)}>Nhận thông báo qua điện thoại</Checkbox>
    </Modal>}
  </Card>;
}

const accountLabel: Record<string, string> = {
  CONTACT_ONLY: "Hồ sơ liên hệ", PHONE_VERIFIED: "Đã xác thực số", ACCOUNT_ACTIVATED: "Đã kích hoạt web", SUSPENDED: "Đang đình chỉ",
};

export function AdminParentPhoneLinks() {
  const viewer = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const [status, setStatus] = useState("ALL");
  const [account, setAccount] = useState("ALL");
  const [page, setPage] = useState(1);
  const [selection, choose] = useState<{ id: string; action: "RESEND" | "NOTE" | "SUSPEND" }>();
  const [history, setHistory] = useState<string>();
  const [reason, setReason] = useState("");
  const key = [...linkKeys, "admin", viewer];
  const query = useQuery({ queryKey: [...key, status, account, page], queryFn: () => parentPhoneApi.adminList(status, account, page), retry: false });
  const logs = useQuery({ queryKey: [...key, history, "history"], queryFn: () => parentPhoneApi.adminHistory(history!), enabled: Boolean(history) });
  const save = useMutation({ mutationFn: () => parentPhoneApi.adminAction(selection!.id, selection!.action, reason),
    onSuccess: () => { choose(undefined); void client.invalidateQueries({ queryKey: key }); } });
  const open = (id: string, action: "RESEND" | "NOTE" | "SUSPEND") => { save.reset(); setReason(""); choose({ id, action }); };
  return <Card title="Liên kết bằng số điện thoại" className="rounded-2xl border-teal-100">
    <Space wrap className="mb-3">
      <Select value={status} aria-label="Trạng thái liên kết" className="min-w-48"
        options={[{ value: "ALL", label: "Tất cả liên kết" }, ...Object.entries(statusLabel).map(([value, [, label]]) => ({ value, label })),
          { value: "CHANGE_REQUESTED", label: "Chờ hỗ trợ thay đổi" }]}
        onChange={(value) => { setStatus(value); setPage(1); }} />
      <Select value={account} aria-label="Trạng thái hồ sơ phụ huynh" className="min-w-48"
        options={[{ value: "ALL", label: "Tất cả hồ sơ" }, ...Object.entries(accountLabel).map(([value, label]) => ({ value, label }))]}
        onChange={(value) => { setAccount(value); setPage(1); }} />
    </Space>
    <ParentPhoneError error={query.error} />
    {query.isPending && <Skeleton active paragraph={{ rows: 2 }} />}
    {query.data?.items.length === 0 && <Empty description="Chưa có hồ sơ phù hợp" />}
    {query.data?.items.map((row) => <div className="my-2 rounded-xl border border-slate-200 p-3" key={row.id}>
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>{row.student} · {row.phoneMasked}</strong><Status status={row.status} /></div>
      <p className="mt-1 text-sm text-slate-600">{row.name || relationshipLabel[row.relationship]} · {accountLabel[row.accountStatus]}
        {row.phoneVerifiedAt ? " · Đã xác thực số" : " · Chưa xác thực số"} · {row.activeChildren} con đã liên kết</p>
      {row.changeRequest?.reason && <p className="mt-1 text-sm">{row.changeRequest.reviewedAt ? "Đã xem yêu cầu" : "Yêu cầu hỗ trợ"} · {row.changeRequest.reason}</p>}
      <Space wrap>
        {row.status === "PENDING_VERIFICATION" && <Button onClick={() => open(row.id, "RESEND")}>Gửi lại lời mời</Button>}
        {["ACTIVE", "PENDING_VERIFICATION"].includes(row.status) && <Button danger onClick={() => open(row.id, "SUSPEND")}>Đình chỉ</Button>}
        <Button onClick={() => open(row.id, "NOTE")}>Ghi nhận hỗ trợ</Button>
        <Button type="link" onClick={() => setHistory(row.id)}>Lịch sử</Button>
      </Space>
    </div>)}
    {!!query.data?.total && query.data.total > 20 && <Pagination current={page} total={query.data.total} pageSize={20} showSizeChanger={false} onChange={setPage} />}
    <Modal open={Boolean(selection)} title="Xử lý hồ sơ liên kết" okText="Xác nhận" cancelText="Quay lại" onCancel={() => choose(undefined)}
      onOk={() => save.mutate()} okButtonProps={{ disabled: !reason.trim(), loading: save.isPending }}>
      <ParentPhoneError error={save.error} />
      <label>Lý do<Input.TextArea rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
    </Modal>
    <Modal open={Boolean(history)} title="Lịch sử xử lý liên kết" footer={null} onCancel={() => setHistory(undefined)}>
      <ParentPhoneError error={logs.error} />
      {logs.isFetching && <Skeleton active />}
      {logs.data?.items.length === 0 && <Empty description="Chưa có thao tác quản trị" />}
      {logs.data?.items.map((log) => <p className="border-b border-slate-100 py-2" key={log._id}>
        {time(log.createdAt)} · {log.afterState?.reason || log.action}</p>)}
    </Modal>
  </Card>;
}
