import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, Descriptions, Modal, Table, Tag, Timeline } from "antd";
import dayjs from "dayjs";
import { studentClassPolicy, type StudentRefund } from "../../../services/studentClassPolicy.service";
import { formatVND, REFUND_REASON_LABELS, REFUND_STATUS_COLORS, REFUND_STATUS_LABELS } from "../../../types/payment";

const events: Record<string, string> = {
  CREATED: "Đã tạo hồ sơ", IN_REVIEW: "Đang kiểm tra", APPROVED: "Đã phê duyệt",
  PROOF_SUBMITTED: "Đã chuyển khoản, đang đối soát", VERIFIED_COMPLETED: "Đã xác nhận hoàn tiền",
  PROOF_VERIFIED_COMPLETED: "Đã xác nhận hoàn tiền", REJECTED: "Đã từ chối",
  BENEFICIARY_REQUESTED: "Yêu cầu bổ sung tài khoản", BENEFICIARY_SUPPLIED: "Đã cung cấp tài khoản",
  PARENT_APPROVED: "Phụ huynh đã đồng ý",
  PARENT_DECLINED: "Phụ huynh đã từ chối",
  SOURCE_ACCOUNT_RECONCILED: "Đã đối soát tài khoản chuyển tiền",
  TRANSFER_FAILED: "Chuyển khoản cần xử lý lại", TRANSFER_RETRY: "Đã đưa lại vào hàng chờ chuyển khoản",
  TRANSFER_STARTED: "Đang thực hiện chuyển khoản",
};
const dateTime = (value: string) => dayjs(value).format("HH:mm DD/MM/YYYY");

export default function StudentRefunds({ selectedId, select }: { selectedId: string | null; select: (id?: string) => void }) {
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["student-refunds", page], queryFn: () => studentClassPolicy.refunds(page) });
  const detail = useQuery({ queryKey: ["student-refunds", "detail", selectedId],
    queryFn: () => studentClassPolicy.refund(selectedId!), enabled: Boolean(selectedId) });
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
          { title: "", render: (_, item) => <Button onClick={() => select(item.id)}>Chi tiết</Button> },
        ]} />
      <Modal open={Boolean(selectedId)} title={refund?.caseNumber ?? "Chi tiết hoàn tiền"} footer={null}
        onCancel={() => select()} loading={detail.isLoading}>
        {detail.isError && <Alert type="error" title="Không tải được chi tiết hồ sơ" />}
        {refund && <>
          <Descriptions column={1} items={[
            { key: "class", label: "Lớp học", children: refund.className || "—" },
            { key: "reason", label: "Lý do", children: refund.reasonDetails || REFUND_REASON_LABELS[refund.reason] || refund.reason },
            { key: "paid", label: "Học phí thực thu", children: formatVND(refund.originalAmount) },
            { key: "refund", label: "Số tiền hoàn", children: formatVND(refund.approvedAmount ?? refund.eligibleAmount) },
            { key: "status", label: "Trạng thái", children: REFUND_STATUS_LABELS[refund.status] },
            { key: "bank", label: "Tài khoản đã chuyển tiền", children: refund.beneficiary ? `${refund.beneficiary.bankName} · ${refund.beneficiary.accountNumberMasked}` : "Chờ đối soát" },
            { key: "time", label: "Cập nhật lần cuối", children: dateTime(refund.updatedAt) },
          ]} />
          {refund.status === "TRANSFER_FAILED" && <Alert type="warning" showIcon title="Admin đang đối soát để xử lý lại khoản chuyển." />}
          <Timeline className="mt-5" items={refund.timeline.map(({ action, timestamp }) => ({
            content: <span>{events[action] || action} · {dateTime(timestamp)}</span>,
          }))} />
        </>}
      </Modal>
    </Card>
  );
}
