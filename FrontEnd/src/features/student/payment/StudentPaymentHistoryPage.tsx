import { Alert, Card, Typography } from "antd";
import { Link } from "react-router-dom";
import { ROUTES } from "../../../routes/routePaths";
import { useState } from "react";
import { Button, Table, Tag } from "antd";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../../stores/auth.store";
import { gatewayPaymentService, paymentKeys } from "../../../services/gatewayPayment.service";
import { formatVND, PAYMENT_STATUS_COLORS, PAYMENT_STATUS_LABELS } from "../../../types/payment";
import { familyApi, familyKeys, time } from "../../family/familyApi";

export default function StudentPaymentHistoryPage() {
  const userId = useAuthStore((state) => state.user?.userId) ?? "";
  const [page, setPage] = useState(1);
  const flow = useQuery({ queryKey: [...familyKeys, userId, "flow"], queryFn: familyApi.flow });
  const history = useQuery({ queryKey: paymentKeys.myPaymentPage(userId, page), queryFn: () => gatewayPaymentService.getMyPaymentPage(page, 10),
    enabled: Boolean(userId && flow.data?.v4), retry: false });
  return <div className="mx-auto max-w-3xl space-y-4">
    <Typography.Title level={2}>Thanh toán &amp; Hoàn tiền</Typography.Title>
    <Card>
      <Alert type="info" showIcon title="Phụ huynh quản lý học phí"
        description="Học sinh từ đủ 16 tuổi có thể tự thanh toán. Với học sinh chưa đủ 16 tuổi, phụ huynh đã liên kết xác nhận và thanh toán lớp có phí. Phụ huynh có thể đề nghị hoàn học phí trong cổng phụ huynh."
        action={<Link to={ROUTES.STUDENT.FAMILY}>Xem liên kết phụ huynh</Link>} />
    </Card>
    {flow.data?.v4 && <Card title="Lịch sử thanh toán" className="border-teal-100">
      {history.error ? <Alert showIcon type="error" title="Lỗi tải dữ liệu"
        action={<Button onClick={() => void history.refetch()}>Thử lại</Button>} /> :
      <Table rowKey="id" scroll={{ x: 590 }} loading={history.isPending} dataSource={history.data?.items ?? []}
        pagination={{ current: page, pageSize: 10, total: history.data?.total, onChange: setPage, showSizeChanger: false }}
        locale={{ emptyText: "Chưa có giao dịch nào" }} columns={[
          { title: "Mã giao dịch", dataIndex: "gatewayReference", render: (value: string | null) => value || "—" },
          { title: "Lớp học", dataIndex: "className" },
          { title: "Số tiền", render: (_, row) => formatVND(row.amount) },
          { title: "Trạng thái", render: (_, row) => <Tag color={PAYMENT_STATUS_COLORS[row.paymentStatus]}>{PAYMENT_STATUS_LABELS[row.paymentStatus]}</Tag> },
          { title: "Thời điểm", render: (_, row) => time(row.paidAt || row.createdAt) },
        ]} />}
    </Card>}
  </div>;
}
