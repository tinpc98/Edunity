import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Collapse, Descriptions, Modal, Space } from "antd";
import dayjs from "dayjs";
import { studentClassPolicy, type ScheduleConfirmation } from "../../../services/studentClassPolicy.service";
import { enrollmentKeys } from "../../../services/enrollment.service";
import { classKeys } from "../../../services/class.service";
import { sessionKeys } from "../../../services/session.service";
import { formatVND } from "../../../types/payment";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

const time = (value: string) => dayjs(value).format("HH:mm DD/MM/YYYY");

export default function StudentScheduleConfirmations() {
  const queryClient = useQueryClient();
  const { message, modal } = App.useApp();
  const [selected, setSelected] = useState<ScheduleConfirmation | null>(null);
  const { data = [], isError, refetch } = useQuery({
    queryKey: ["student-schedule-confirmations"], queryFn: studentClassPolicy.confirmations,
  });
  const respond = useMutation({
    mutationFn: ({ confirmation, decision }: { confirmation: ScheduleConfirmation; decision: "ACCEPTED" | "DECLINED" }) =>
      studentClassPolicy.respond(confirmation.id, confirmation.version, decision),
    onSuccess: (_, { decision }) => {
      setSelected(null);
      message.success(decision === "ACCEPTED" ? "Đã đồng ý lịch mới." : "Đã hủy đăng ký theo yêu cầu.");
      for (const key of [["student-schedule-confirmations"], ["student-refunds"], enrollmentKeys.all, classKeys.all, sessionKeys.all]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
    onError: (error) => {
      message.error(getFriendlyErrorMessage(error, "Không lưu được phản hồi lịch học."));
      void refetch();
    },
  });
  if (isError) return <Alert type="error" showIcon title="Không tải được yêu cầu xác nhận lịch" action={<Button onClick={() => refetch()}>Thử lại</Button>} />;
  if (!data.length) return null;

  return (
    <Card title="Lịch khai giảng cần xác nhận">
      <Space orientation="vertical" className="w-full">
        {data.map((confirmation) => (
          <div key={confirmation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
            <div>
              <strong>{confirmation.className}</strong>
              <p className="m-0 text-slate-600">Phản hồi trước {time(confirmation.respondBy)}</p>
            </div>
            <Button onClick={() => setSelected(confirmation)}>Xem và phản hồi</Button>
          </div>
        ))}
      </Space>
      <Modal open={!!selected} onCancel={() => setSelected(null)} title={selected?.className} width={760}
        footer={selected && [
          <Button key="decline" danger disabled={respond.isPending} onClick={() => modal.confirm({
            title: "Từ chối lịch mới và hủy đăng ký?",
            content: selected.eligible > 0
              ? `Khoản học phí còn đủ điều kiện hoàn dự kiến là ${formatVND(selected.eligible)}.`
              : "Chỗ đã đăng ký sẽ được giải phóng.",
            okText: "Từ chối lịch mới", cancelText: "Quay lại",
            onOk: () => respond.mutateAsync({ confirmation: selected, decision: "DECLINED" }),
          })}>Từ chối và nhận hoàn học phí</Button>,
          <Button key="accept" type="primary" loading={respond.isPending}
            onClick={() => respond.mutate({ confirmation: selected, decision: "ACCEPTED" })}>Đồng ý lịch học mới</Button>,
        ]}>
        {selected && <>
          <Descriptions column={{ xs: 1, sm: 2 }} items={[
            { key: "reason", label: "Lý do", children: selected.reason, span: 2 },
            { key: "old", label: "Khai giảng cũ", children: time(selected.previousFirstSessionAt) },
            { key: "new", label: "Khai giảng mới", children: time(selected.firstSessionAt) },
            { key: "paid", label: "Học phí đã trả", children: formatVND(selected.paid) },
            { key: "refund", label: "Dự kiến được hoàn nếu từ chối", children: formatVND(selected.eligible) },
            { key: "end", label: "Hạn xác nhận", children: time(selected.respondBy), span: 2 },
          ]} />
          <Collapse items={[{ key: "schedule", label: "Các buổi học thay đổi", children: (
            <ul className="m-0 space-y-2">
              {selected.sessions.map((session) => <li key={session.sessionId}>
                <strong>{session.title}</strong>
                <div>{time(session.previousStart)} – {dayjs(session.previousEnd).format("HH:mm")} → {time(session.nextStart)} – {dayjs(session.nextEnd).format("HH:mm")}</div>
              </li>)}
            </ul>
          ) }]} />
          <p className="mt-3">Khi hết hạn mà bạn chưa phản hồi, đăng ký sẽ được hủy và học phí đủ điều kiện sẽ được đưa vào quy trình hoàn tiền.</p>
        </>}
      </Modal>
    </Card>
  );
}
