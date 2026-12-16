import { useState } from "react";
import { Alert, Button, Card, Form, Input, List, Modal, Select, Space, Table, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ROUTES } from "../../routes/routePaths";
import { useAuthStore } from "../../stores/auth.store";
import { formatVND, PAYMENT_STATUS_COLORS, PAYMENT_STATUS_LABELS, REFUND_STATUS_LABELS } from "../../types/payment";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, familyKeys, time } from "./familyApi";
import { usePermissions } from "./permissions";

const childPath = (id: string, path: string = ROUTES.PARENT.CHILD_PAYMENTS) => path.replace(":studentId", encodeURIComponent(id));
const refundPath = (id: string) => ROUTES.PARENT.REFUND_CASE.replace(":refundId", encodeURIComponent(id));

export default function ParentPaymentsPage() {
  const { studentId } = useParams();
  const userId = useAuthStore((state) => state.user?.userId);
  const navigate = useNavigate();
  const links = useQuery({ queryKey: [...familyKeys, userId, "parent-links"], queryFn: familyApi.parentLinks });
  const children = (links.data ?? []).flatMap((link) => link.status === "LINKED" && link.student ? [link.student] : []);
  if (!studentId && children.length) return <Navigate replace to={childPath(children[0].id)} />;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <Typography.Title level={2} className="!mb-0">Thanh toán &amp; Hoàn tiền</Typography.Title>
      {children.length > 0 && <Select aria-label="Chọn học viên" value={studentId}
        options={children.map(({ id, fullName }) => ({ value: id, label: fullName || "Học viên" }))}
        className="min-w-48" onChange={(id) => navigate(childPath(id))} />}
    </div>
    {links.isError && <Alert type="error" showIcon title="Không tải được danh sách học viên đã liên kết." />}
    {links.isPending && <Card loading />}
    {links.isSuccess && children.length === 0 && <Card>
      <Alert type="info" title="Liên kết học viên để quản lý học phí." action={<Link to={ROUTES.PARENT.HOME}>Thêm con</Link>} />
    </Card>}
    {studentId && <ChildPayments key={studentId} studentId={studentId} />}
    <OwnPayments />
  </div>;
}

function OwnPayments() {
  const userId = useAuthStore((state) => state.user?.userId);
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: [...familyKeys, userId, "own-payments", page], queryFn: () => familyApi.ownPayments(page) });
  return <Card title="Giao dịch tôi đã thanh toán" className="border-teal-100">
    {query.error && <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được các giao dịch của bạn.")} />}
    <Table rowKey="paymentId" scroll={{ x: 590 }} loading={query.isPending} dataSource={query.isSuccess ? query.data.items : []}
      locale={{ emptyText: "Chưa có giao dịch đã thanh toán" }}
      pagination={{ current: page, pageSize: 10, total: query.data?.total, onChange: setPage, hideOnSinglePage: true, showSizeChanger: false }}
      columns={[
        { title: "Mã giao dịch", dataIndex: "gatewayReference" },
        { title: "Số tiền", render: (_, item) => formatVND(item.amount) },
        { title: "Ngày giao dịch", render: (_, item) => time(item.paidAt || item.createdAt) },
        { title: "Hồ sơ hoàn tiền", render: (_, item) => <Space orientation="vertical">
          {item.refundCases.map((refund) => <Link key={refund.id} to={refundPath(refund.id)}>
            {refund.caseNumber} · {REFUND_STATUS_LABELS[refund.status]}
          </Link>)}
        </Space> },
      ]} />
  </Card>;
}

function ChildPayments({ studentId }: { studentId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const { can } = usePermissions();
  const [page, setPage] = useState(1);
  const [refundPayment, setRefundPayment] = useState<string>();
  const navigate = useNavigate();
  const payments = useQuery({ queryKey: [...familyKeys, userId, "payments", studentId, page],
    queryFn: () => familyApi.childPayments(studentId, page), retry: false, refetchInterval: 10_000 });
  const data = payments.data;
  if (payments.isError) return <Alert type="error" showIcon
    title={getFriendlyErrorMessage(payments.error, "Không tải được giao dịch của học viên.")}
    action={<Link to={ROUTES.PARENT.PAYMENTS}>Về danh sách</Link>} />;
  return <>
    <ChildScholarships studentId={studentId} />
    <Card className="border-teal-100" title="Đăng ký chờ thanh toán" loading={payments.isPending}
      extra={<Link to={childPath(studentId, ROUTES.PARENT.REFUND_HISTORY)}>Hồ sơ hoàn học phí</Link>}>
      <List rowKey="id" dataSource={data?.holds ?? []} locale={{ emptyText: "Chưa có đăng ký chờ thanh toán" }}
        renderItem={(hold) => <List.Item>
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div><strong>{hold.className}</strong><div className="text-sm text-slate-500">Giữ chỗ đến {time(hold.holdExpiresAt)}</div></div>
            <Button type="primary" onClick={() => navigate(ROUTES.PARENT.CHECKOUT.replace(":enrollmentId", encodeURIComponent(hold.id)))}>Thanh toán</Button>
          </div>
        </List.Item>} />
    </Card>
    <Card title="Giao dịch học phí" className="border-teal-100">
      <Table rowKey="paymentId" size="middle" scroll={{ x: 680 }} loading={payments.isPending} dataSource={data?.items ?? []}
        locale={{ emptyText: "Chưa có giao dịch học phí" }}
        pagination={{ current: page, pageSize: 10, total: data?.total ?? 0, onChange: setPage, showSizeChanger: false }}
        columns={[
          {
            title: "Lớp học",
            key: "className",
            render: (_: unknown, item) => (
              <div className="space-y-0.5">
                <div>{item.className}</div>
                {item.transferredToClassName && (
                  <Tag color="green" className="text-[11px] border-none">
                    Đã chuyển sang: {item.transferredToClassName}
                  </Tag>
                )}
              </div>
            ),
          },
          { title: "Mã giao dịch", dataIndex: "gatewayReference" },
          { title: "Số tiền", dataIndex: "amount", render: (amount: number) => formatVND(amount) },
          { title: "Trạng thái", key: "status", render: (_, item) =>
            <Tag color={PAYMENT_STATUS_COLORS[item.paymentStatus]}>{PAYMENT_STATUS_LABELS[item.paymentStatus]}</Tag> },
          { title: "Ngày giao dịch", key: "date", render: (_, item) => time(item.paidAt || item.createdAt) },
          ...(can("parent.refund") ? [{ title: "Thao tác", key: "action", render: (_: unknown, item: NonNullable<typeof data>["items"][number]) =>
            item.paymentStatus === "COMPLETED" && ["CONFIRMED", "COMPLETED"].includes(item.effectiveEnrollmentStatus ?? item.enrollmentStatus ?? "") &&
              <Button size="small" onClick={() => setRefundPayment(item.paymentId)}>Đề nghị hoàn học phí</Button> }] : []),
        ]} />
    </Card>
    {refundPayment && <ParentTuitionRefund paymentId={refundPayment} studentId={studentId}
      onCancel={() => setRefundPayment(undefined)} openCase={(id) => navigate(refundPath(id))} />}
  </>;
}

function ChildScholarships({ studentId }: { studentId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...familyKeys, userId, "scholarships", studentId],
    queryFn: () => familyApi.childScholarships(studentId),
    retry: false,
  });
  return <Card title="Học bổng của con" className="border-teal-100" loading={query.isPending}>
    {query.isError ? <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được quyền lợi học bổng.")} /> :
      <List rowKey="id" dataSource={query.data || []} locale={{ emptyText: "Chưa có học bổng được cấp" }}
        renderItem={(item) => <List.Item>
          <div className="w-full space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{item.campaignTitle || "Học bổng Edunity"}</strong>
              <Tag color={item.isUsable ? "green" : "default"}>{item.isUsable ? "Còn sử dụng" : item.status}</Tag>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm text-slate-600">
              <span>Số dư: <strong>{formatVND(item.remainingAmount)}</strong></span>
              <span>Tổng cấp: {formatVND(item.allocatedAmount)}</span>
              <span>Phạm vi: {item.benefitScope === "ALL_COURSES" ? "Tất cả khóa học" : "Theo phạm vi chiến dịch"}</span>
              <span>Hết hạn: {item.expiresAt ? time(item.expiresAt) : "Không thời hạn"}</span>
            </div>
            {item.usageHistory.length > 0 && <div className="border-t pt-2 text-xs text-slate-500">
              {item.usageHistory.map((usage) => <div key={usage.id} className="flex flex-wrap justify-between gap-2 py-1">
                <span>{usage.className || "Lớp học"} · {usage.isReverted ? "Đã hoàn trả" : usage.status === "CONFIRMED" ? "Đã sử dụng" : usage.status}</span>
                <span>{formatVND(usage.amount)} · {time(usage.usedAt)}</span>
              </div>)}
            </div>}
          </div>
        </List.Item>} />}
  </Card>;
}

function ParentTuitionRefund({ paymentId, studentId, onCancel, openCase }: {
  paymentId: string; studentId: string; onCancel: () => void; openCase: (id: string) => void;
}) {
  const client = useQueryClient();
  const userId = useAuthStore((state) => state.user?.userId);
  const preview = useQuery({ queryKey: [...familyKeys, userId, "refund-preview", paymentId],
    queryFn: () => familyApi.tuitionRefundPreview(paymentId), retry: false });
  const submit = useMutation({ mutationFn: ({ reason }: { reason: string }) => familyApi.requestTuitionRefund(paymentId, reason),
    onSuccess: ({ id }) => { void client.invalidateQueries({ queryKey: familyKeys }); openCase(id); } });
  const item = preview.data;
  const error = preview.error || submit.error;
  return <Modal open title="Đề nghị hoàn học phí" footer={null} onCancel={onCancel} loading={preview.isPending}>
    {error && <Alert type="error" showIcon title={getFriendlyErrorMessage(error, "Không thể gửi đề nghị hoàn học phí.")} />}
    {item && <Space orientation="vertical" className="w-full">
      <p>Số tiền đủ điều kiện hoàn <strong>{formatVND(item.eligible)}</strong></p>
      {item.requiresAuthority && <Alert type="warning" title="Cần xác minh quyền hoàn học phí cho học viên này."
        action={<Link to={childPath(studentId, ROUTES.PARENT.REFUND_VERIFICATION)}>Xem hồ sơ xác minh</Link>} />}
      {item.existingId && <Alert title={item.status && REFUND_STATUS_LABELS[item.status]}
        action={<Button size="small" onClick={() => openCase(item.existingId!)}>Xem hồ sơ</Button>} />}
      {item.canSubmit && <Form<{ reason: string }> layout="vertical" onFinish={(values) => submit.mutate(values)}>
        <Form.Item name="reason" label="Lý do đề nghị hoàn học phí" rules={[{ required: true, whitespace: true }]}>
          <Input.TextArea rows={3} maxLength={1000} />
        </Form.Item>
        <Typography.Paragraph type="secondary">Edunity xét duyệt và hoàn về tài khoản của khoản chuyển gốc đã được đối soát.</Typography.Paragraph>
        <Button type="primary" htmlType="submit" loading={submit.isPending}>Gửi Edunity xét duyệt</Button>
      </Form>}
    </Space>}
  </Modal>;
}
