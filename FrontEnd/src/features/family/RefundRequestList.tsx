import type { ReactNode } from "react";
import { Card, List, Space, Tag } from "antd";
import { formatVND } from "../../types/payment";
import { time, type Items, type RefundRequest } from "./familyApi";

const labels: Record<string, string> = {
  WAITING_LINK: "Chờ liên kết phụ huynh", WAITING_VERIFICATION: "Chờ xác minh quyền hoàn tiền", WAITING_PARENT: "Chờ phụ huynh quyết định",
  STALE: "Lịch đã đổi · Cần gửi lại yêu cầu", DECLINED: "Đã từ chối", APPROVED: "Đã xác nhận yêu cầu",
};

export function RefundState({ status, refundStatus, parentDecision }: { status: string; refundStatus?: string; parentDecision?: boolean }) {
  const finance = refundStatus === "COMPLETED" ? "Đã hoàn tiền" : refundStatus === "REJECTED" ? "Edunity đã từ chối" :
    refundStatus === "WAITING_SOURCE_ACCOUNT" ? "Chờ đối soát tài khoản chuyển tiền" : refundStatus === "WAITING_PARENT" ? "Chờ phụ huynh xác nhận" :
    refundStatus === "CANCELLED" ? "Hồ sơ đã hủy" : refundStatus === "NEEDS_REVIEW" ? "Chờ Edunity xét duyệt" : refundStatus ? "Edunity đang xử lý" : null;
  return <Space wrap>
    {(status !== "APPROVED" || parentDecision || !finance) && <Tag color={status === "APPROVED" ? "teal" : status === "DECLINED" ? "default" : "warning"}>
      {status === "APPROVED" && parentDecision ? "Phụ huynh đã đồng ý" : status === "DECLINED" && parentDecision ? "Phụ huynh đã từ chối" : labels[status] ?? status}</Tag>}
    {finance && <Tag color={refundStatus === "COMPLETED" ? "success" : "processing"}>{finance}</Tag>}
  </Space>;
}

export default function RefundRequestList({ title, data, loading, page, onPage, action, showStudent }: {
  title: string; data?: Items<RefundRequest>; loading?: boolean; page: number; onPage: (page: number) => void;
  action?: (item: RefundRequest) => ReactNode; showStudent?: boolean;
}) {
  return <Card title={title}>
    <List rowKey="id" dataSource={data?.items ?? []} loading={loading} locale={{ emptyText: "Chưa có yêu cầu" }}
      pagination={{ current: page, total: data?.total, pageSize: 20, onChange: onPage, hideOnSinglePage: true }}
      renderItem={(item) => <List.Item actions={action ? [action(item)] : []}>
        <div className="space-y-1">
          <p className="m-0 font-semibold">{showStudent && `${item.studentName} · `}{item.className}</p>
          <p className="m-0 text-slate-600">{item.scope === "CLASS" ? "Rút khỏi cả lớp" : "Nghỉ một buổi"} · {time(item.newStart)} · {item.eligible == null ? "Chờ xác định" : formatVND(item.eligible)}</p>
          <RefundState status={item.status} refundStatus={item.refund?.status} parentDecision={item.parentDecision} />
          {item.decisionAt && <p className="m-0 text-slate-500">Phản hồi lúc {time(item.decisionAt)}</p>}
        </div>
      </List.Item>} />
  </Card>;
}
