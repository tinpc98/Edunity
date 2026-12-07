import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Input, Modal, Select, Table, Tag } from "antd";
import dayjs from "dayjs";
import { apiClient } from "../../../api/apiClient";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

const statusLabels = { NOT_REQUIRED: "Đã ghi nhận", PENDING: "Cần xem xét", REVIEWED: "Đã xem xét" };
type ReviewStatus = keyof typeof statusLabels;
type Entry = {
  _id: string;
  teacherName?: string;
  teacherId: string;
  className: string;
  sessionTitle: string;
  scheduledEndAt: string;
  actualEndAt: string;
  earlyByMs: number;
  reason?: string;
  notifiedStudentCount: number;
  notifiedAdminCount: number;
  reviewStatus: ReviewStatus;
  reviewedAt?: string;
  reviewedBy?: { email?: string };
  reviewNote?: string;
};
const dateTime = (value: string) => dayjs(value).format("HH:mm:ss DD/MM/YYYY");

export default function SessionEarlyEndHistory() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ReviewStatus | "ALL">("ALL");
  const [selected, setSelected] = useState<Entry | null>(null);
  const [note, setNote] = useState("");
  const query = useQuery({
    queryKey: ["admin-session-early-ends", page, status],
    queryFn: () => apiClient<{ items: Entry[]; total: number; pageSize: number }>(
      `/admin/session-early-ends?page=${page}${status === "ALL" ? "" : `&status=${status}`}`
    ),
  });
  const review = useMutation({
    mutationFn: (id: string) => apiClient(`/admin/session-early-ends/${id}/review`, {
      method: "POST", body: JSON.stringify({ reviewNote: note }),
    }),
    onSuccess: () => {
      setSelected(null);
      message.success("Đã lưu kết quả xem xét.");
      void queryClient.invalidateQueries({ queryKey: ["admin-session-early-ends"] });
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Không lưu được kết quả xem xét.")),
  });

  return (
    <section className="space-y-4 rounded-2xl bg-white p-5">
      <Select aria-label="Trạng thái xem xét" value={status} onChange={(value) => { setStatus(value); setPage(1); }}
        options={[{ value: "ALL", label: "Tất cả bản ghi" }, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))]} />
      {query.isError && <Alert type="error" title="Không tải được lịch sử kết thúc sớm"
        action={<Button onClick={() => query.refetch()}>Thử lại</Button>} />}
      <Table<Entry> rowKey="_id" dataSource={query.data?.items ?? []} loading={query.isLoading}
        scroll={{ x: 850 }} pagination={{ current: page, pageSize: query.data?.pageSize, total: query.data?.total, onChange: setPage }}
        columns={[
          { title: "Giáo viên", render: (_, row) => row.teacherName || row.teacherId },
          { title: "Lớp và buổi học", render: (_, row) => <>{row.className}<br />{row.sessionTitle}</> },
          { title: "Giờ kết thúc", render: (_, row) => <>Theo lịch {dateTime(row.scheduledEndAt)}<br />Thực tế {dateTime(row.actualEndAt)}</> },
          { title: "Kết thúc sớm", render: (_, row) => `${Math.floor(row.earlyByMs / 60_000)} phút ${Math.floor(row.earlyByMs / 1000) % 60} giây` },
          { title: "Trạng thái", render: (_, row) => <Tag color={row.reviewStatus === "PENDING" ? "warning" : "default"}>{statusLabels[row.reviewStatus]}</Tag> },
          { title: "", render: (_, row) => <Button onClick={() => { setSelected(row); setNote(""); }}>
            {row.reviewStatus === "PENDING" ? "Xem xét" : "Chi tiết"}
          </Button> },
        ]} />
      {selected && <Modal open title={selected.sessionTitle} onCancel={() => !review.isPending && setSelected(null)}
        onOk={() => review.mutate(selected._id)} confirmLoading={review.isPending} okText="Lưu kết quả xem xét"
        okButtonProps={{ disabled: !note.trim() }} footer={selected.reviewStatus === "PENDING" ? undefined : null}>
        <p><strong>Lý do giáo viên</strong><br />{selected.reason || "Không ghi lý do"}</p>
        <p>Đã thông báo {selected.notifiedStudentCount} học viên và {selected.notifiedAdminCount} Admin.</p>
        {selected.reviewedAt && <p><strong>Kết quả xem xét</strong><br />{selected.reviewNote}<br />
          {selected.reviewedBy?.email} · {dateTime(selected.reviewedAt)}</p>}
        {selected.reviewStatus === "PENDING" && <label>
          Ghi chú xem xét
          <Input.TextArea value={note} maxLength={1000} rows={4} onChange={(event) => setNote(event.target.value)} />
        </label>}
      </Modal>}
    </section>
  );
}
