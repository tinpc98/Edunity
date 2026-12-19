import { useState } from "react";
import { Alert, Button, Modal, Space } from "antd";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { familyApi, familyKeys, type RefundRequest } from "./familyApi";
import { RefundDetails } from "./ParentPortal";
import RefundRequestList from "./RefundRequestList";

export default function ScheduleRefundPanel({ admin = false, openCase }: { admin?: boolean; openCase?: (id: string) => void }) {
  const userId = useAuthStore((state) => state.user?.userId);

  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<RefundRequest>();
  const query = useQuery({ queryKey: [...familyKeys, userId, admin ? "admin-refunds" : "student-refunds", page],
    queryFn: () => (admin ? familyApi.adminRefunds : familyApi.studentRefunds)(page), refetchInterval: 10_000 });
  const selectedItem = selected && (query.data?.items.find((item) => item.id === selected.id) ?? selected);
  if (query.isError) return <Alert type="error" showIcon title="Không tải được yêu cầu hoàn tiền theo lịch." />;
  if (!query.isPending && !query.data?.total) return null;
  return <>
    <RefundRequestList title="Yêu cầu hoàn tiền do đổi lịch" data={query.data} page={page} onPage={setPage} showStudent={admin} loading={query.isPending}
      action={(item) => <Space key={item.id} wrap>
        {!admin && (item.status === "WAITING_LINK" || item.status === "WAITING_VERIFICATION") && <Link to={ROUTES.STUDENT.FAMILY}>Xem liên kết phụ huynh</Link>}
        {!admin && item.status === "STALE" && <Link to={ROUTES.STUDENT.ENROLLMENTS}>Xem lịch mới</Link>}
        <Button size="small" onClick={() => setSelected(item)}>Chi tiết yêu cầu</Button>
        {openCase && item.refund && <Button size="small" type="primary" onClick={() => openCase(item.refund!.id)}>Mở hồ sơ {item.refund.caseNumber}</Button>}
      </Space>} />
    <Modal open={Boolean(selected)} title="Chi tiết yêu cầu hoàn tiền" onCancel={() => setSelected(undefined)} footer={null} width={720}>
      {selectedItem && <RefundDetails item={selectedItem} />}
    </Modal>
  </>;
}
