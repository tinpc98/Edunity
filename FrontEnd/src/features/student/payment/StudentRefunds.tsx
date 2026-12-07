import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Descriptions, Form, Input, Modal, Table, Tag, Timeline } from "antd";
import dayjs from "dayjs";
import { studentClassPolicy, type Beneficiary, type StudentRefund } from "../../../services/studentClassPolicy.service";
import { formatVND, REFUND_REASON_LABELS, REFUND_STATUS_COLORS, REFUND_STATUS_LABELS } from "../../../types/payment";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

const events: Record<string, string> = {
  CREATED: "Đã tạo hồ sơ", IN_REVIEW: "Đang kiểm tra", APPROVED: "Đã phê duyệt",
  PROOF_SUBMITTED: "Đã chuyển khoản, đang đối soát", VERIFIED_COMPLETED: "Đã xác nhận hoàn tiền",
  PROOF_VERIFIED_COMPLETED: "Đã xác nhận hoàn tiền", REJECTED: "Đã từ chối",
  BENEFICIARY_REQUESTED: "Yêu cầu bổ sung tài khoản", BENEFICIARY_SUPPLIED: "Đã cung cấp tài khoản",
  TRANSFER_FAILED: "Chuyển khoản cần xử lý lại", TRANSFER_RETRY: "Đã đưa lại vào hàng chờ chuyển khoản",
  TRANSFER_STARTED: "Đang thực hiện chuyển khoản",
};
const dateTime = (value: string) => dayjs(value).format("HH:mm DD/MM/YYYY");

export default function StudentRefunds() {
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form] = Form.useForm<Beneficiary>();
  const { message } = App.useApp();
  const query = useQueryClient();
  const list = useQuery({ queryKey: ["student-refunds", page], queryFn: () => studentClassPolicy.refunds(page) });
  const detail = useQuery({ queryKey: ["student-refunds", "detail", selectedId],
    queryFn: () => studentClassPolicy.refund(selectedId!), enabled: Boolean(selectedId) });
  const update = useMutation({
    mutationFn: (values: Beneficiary) => studentClassPolicy.beneficiary(selectedId!, values),
    onSuccess: () => {
      message.success("Đã lưu thông tin nhận hoàn tiền.");
      setEditing(false);
      void query.invalidateQueries({ queryKey: ["student-refunds"] });
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Không lưu được tài khoản nhận tiền.")),
  });
  const refund = detail.data;
  return (
    <Card title="Hồ sơ hoàn học phí">
      {list.isError && <Alert type="error" showIcon title="Không tải được hồ sơ hoàn tiền" action={<Button onClick={() => list.refetch()}>Thử lại</Button>} />}
      <Table<StudentRefund> rowKey="id" loading={list.isLoading} dataSource={list.data?.items ?? []} scroll={{ x: 620 }}
        pagination={{ current: page, pageSize: list.data?.pageSize ?? 10, total: list.data?.total, onChange: setPage }}
        columns={[
          { title: "Mã hồ sơ", dataIndex: "caseNumber" },
          { title: "Lớp học", dataIndex: "className" },
          { title: "Số tiền hoàn", render: (_, item) => formatVND(item.approvedAmount ?? item.eligibleAmount) },
          { title: "Trạng thái", render: (_, item) => <Tag color={REFUND_STATUS_COLORS[item.status]}>{REFUND_STATUS_LABELS[item.status]}</Tag> },
          { title: "", render: (_, item) => <Button onClick={() => { setSelectedId(item.id); setEditing(false); }}>Chi tiết</Button> },
        ]} />
      <Modal open={Boolean(selectedId)} title={refund?.caseNumber ?? "Chi tiết hoàn tiền"} footer={null}
        onCancel={() => !update.isPending && setSelectedId(null)} loading={detail.isLoading}>
        {detail.isError && <Alert type="error" title="Không tải được chi tiết hồ sơ" />}
        {refund && <>
          <Descriptions column={1} items={[
            { key: "class", label: "Lớp học", children: refund.className || "—" },
            { key: "reason", label: "Lý do", children: REFUND_REASON_LABELS[refund.reason] ?? refund.reason },
            { key: "paid", label: "Học phí thực thu", children: formatVND(refund.originalAmount) },
            { key: "refund", label: "Số tiền hoàn", children: formatVND(refund.approvedAmount ?? refund.eligibleAmount) },
            { key: "status", label: "Trạng thái", children: REFUND_STATUS_LABELS[refund.status] },
            { key: "bank", label: "Nhận qua chuyển khoản", children: refund.beneficiary ? `${refund.beneficiary.bankName} • ${refund.beneficiary.accountNumberMasked}` : "Chưa có thông tin" },
            { key: "time", label: "Cập nhật lần cuối", children: dateTime(refund.updatedAt) },
          ]} />
          {refund.canSupplyBeneficiary && !editing && <Alert className="my-3" showIcon type={refund.beneficiary ? "info" : "warning"}
            title={refund.beneficiary ? "Tài khoản nhận tiền đang chờ kiểm tra" : "Cần bổ sung tài khoản nhận học phí"}
            action={<Button onClick={() => { form.resetFields(); setEditing(true); }}>{refund.beneficiary ? "Cập nhật" : "Bổ sung"}</Button>} />}
          {editing && <Form form={form} layout="vertical" onFinish={(values) => update.mutate(values)}>
            <Form.Item name="bankName" label="Ngân hàng" rules={[{ required: true, whitespace: true }]}><Input maxLength={120} /></Form.Item>
            <Form.Item name="accountNumber" label="Số tài khoản" rules={[{ required: true, whitespace: true }]}><Input maxLength={120} /></Form.Item>
            <Form.Item name="accountHolderName" label="Tên chủ tài khoản" rules={[{ required: true, whitespace: true }]}><Input maxLength={120} /></Form.Item>
            <Button type="primary" htmlType="submit" loading={update.isPending}>Lưu thông tin nhận tiền</Button>
          </Form>}
          {refund.status === "TRANSFER_FAILED" && <Alert type="warning" showIcon title="Admin đang đối soát để xử lý lại khoản chuyển." />}
          <Timeline className="mt-5" items={refund.timeline.map(({ action, timestamp }) => ({
            content: <span>{events[action] || action} · {dateTime(timestamp)}</span>,
          }))} />
        </>}
      </Modal>
    </Card>
  );
}
