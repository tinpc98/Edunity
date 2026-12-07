import { useState } from "react";
import { Alert, Button, Collapse, Pagination, Tag } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../../../api/apiClient";
import type { PagedResult } from "../../../types/catalog";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

interface Round {
  _id: string;
  openedAt: string;
  closedAt: string | null;
  recipients: Array<{
    studentId: { _id: string; studentProfile?: { fullName?: string } } | null;
    confirmedAt: string | null;
  }>;
}

interface ActiveCheck {
  id: string;
  openedAt: string;
  confirmedAt: string | null;
}

const time = (value: string) => new Date(value).toLocaleTimeString("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

export function TeacherPresenceChecks({ sessionId, canOpen }: { sessionId: string; canOpen: boolean }) {
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const base = `/teacher/sessions/${sessionId}/presence-checks`;
  const key = ["presence-checks", sessionId];
  const query = useQuery({
    queryKey: [...key, page],
    queryFn: () => apiClient<PagedResult<Round>>(`${base}?page=${page}&pageSize=5`),
    refetchInterval: canOpen ? 3_000 : false,
  });
  const action = useMutation({
    mutationFn: (id?: string) => apiClient<Round>(id ? `${base}/${id}/close` : base, { method: "POST" }),
    onSuccess: async () => {
      setPage(1);
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const latestOpen = page === 1 && query.data?.items.find((round) => !round.closedAt);
  const error = action.error || query.error;
  return (
    <section className="mb-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <strong>Kiểm tra hiện diện</strong>
        {canOpen && (latestOpen ? (
          <Button onClick={() => action.mutate(latestOpen._id)} loading={action.isPending}>Đóng lượt xác nhận</Button>
        ) : (
          <Button type="primary" onClick={() => action.mutate(undefined)} loading={action.isPending}
            disabled={query.isPending || page > 1}>Gửi yêu cầu xác nhận</Button>
        ))}
      </div>
      {error && <Alert type="error" showIcon title={getFriendlyErrorMessage(error, "Không thể cập nhật lượt kiểm tra hiện diện.")} />}
      {!!query.data?.items.length && <Collapse size="small" items={query.data.items.map((round) => ({
        key: round._id,
        label: <span>{time(round.openedAt)} · {round.recipients.filter((student) => student.confirmedAt).length}/{round.recipients.length} đã xác nhận</span>,
        extra: <Tag color={round.closedAt ? "default" : "processing"}>{round.closedAt ? "Đã đóng" : "Đang mở"}</Tag>,
        children: <ul className="space-y-1">{round.recipients.map((row, index) => <li key={row.studentId?._id ?? index} className="flex justify-between gap-2">
          <span>{row.studentId?.studentProfile?.fullName || "Học sinh"}</span>
          <Tag color={row.confirmedAt ? "success" : "default"}>{row.confirmedAt ? `Đã xác nhận lúc ${time(row.confirmedAt)}` : "Chưa xác nhận"}</Tag>
        </li>)}</ul>,
      }))} />}
      {!!query.data && query.data.total > 5 && <Pagination size="small" current={page} pageSize={5} total={query.data.total}
        onChange={setPage} showSizeChanger={false} />}
    </section>
  );
}

export function StudentPresenceCheck({ sessionId }: { sessionId: string }) {
  const client = useQueryClient();
  const base = `/student/sessions/${sessionId}/presence-checks`;
  const key = ["active-presence-check", sessionId];
  const { data } = useQuery({
    queryKey: key, queryFn: () => apiClient<ActiveCheck | null>(`${base}/active`),
    refetchInterval: 3_000, refetchIntervalInBackground: true,
  });
  const confirmation = useMutation({
    mutationFn: (id: string) => apiClient<ActiveCheck>(`${base}/${id}/confirm`, { method: "POST" }),
    onSuccess: async (check) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, check);
    },
    onError: () => client.invalidateQueries({ queryKey: key }),
  });
  if (!data) return null;
  return <Alert type={data.confirmedAt ? "success" : "info"} showIcon
    title={data.confirmedAt ? "Đã xác nhận hiện diện" : "Giáo viên đang kiểm tra hiện diện"}
    description={confirmation.isError && confirmation.variables === data.id
      ? getFriendlyErrorMessage(confirmation.error, "Không thể xác nhận hiện diện. Hãy thử lại.") : undefined}
    action={!data.confirmedAt && <Button type="primary" size="small" loading={confirmation.isPending}
      onClick={() => confirmation.mutate(data.id)}>Tôi đang có mặt</Button>} />;
}
