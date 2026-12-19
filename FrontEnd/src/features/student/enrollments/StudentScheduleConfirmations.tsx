import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Collapse, Descriptions, Input, Modal, Space } from "antd";
import { studentClassPolicy, type ScheduleConfirmation } from "../../../services/studentClassPolicy.service";
import { enrollmentKeys } from "../../../services/enrollment.service";
import { classKeys } from "../../../services/class.service";
import { sessionKeys } from "../../../services/session.service";
import { formatVND } from "../../../types/payment";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import { classScheduleInstant } from "../../../utils/classForm";
import { familyKeys } from "../../family/familyApi";

const time = (value: string) => classScheduleInstant(value).format("HH:mm DD/MM/YYYY");

export default function StudentScheduleConfirmations() {
  const queryClient = useQueryClient();
  const { message, modal } = App.useApp();
  const [selected, setSelected] = useState<ScheduleConfirmation | null>(null);
  const [note, setNote] = useState("");
  const { data = [], isError, refetch } = useQuery({
    queryKey: ["student-schedule-confirmations"], queryFn: studentClassPolicy.confirmations,
  });
  const respond = useMutation({
    mutationFn: ({ confirmation, decision }: { confirmation: ScheduleConfirmation; decision: "ACCEPTED" | "DECLINED" }) =>
      studentClassPolicy.respond(confirmation.id, confirmation.version, decision, decision === "DECLINED" ? note : undefined),
    onSuccess: (result, { decision }) => {
      setSelected(null);
      message.success(decision === "ACCEPTED" ? "Đã đồng ý lịch mới." : result.status === "APPROVED" ? "Đã ghi nhận rút khỏi lớp." : "Đã gửi yêu cầu và giữ đăng ký trong thời gian chờ phụ huynh.");
      for (const key of [["student-schedule-confirmations"], ["student-refunds"], enrollmentKeys.all, classKeys.all, sessionKeys.all, familyKeys]) {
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
            <Button onClick={() => { setSelected(confirmation); setNote(""); }}>Xem và phản hồi</Button>
          </div>
        ))}
      </Space>
      <Modal open={!!selected} onCancel={() => setSelected(null)} title={selected?.className} width={760}
        footer={selected && [
          <Button key="decline" danger disabled={respond.isPending} onClick={() => modal.confirm({
            title: "Gửi yêu cầu rút khỏi cả lớp?",
            content: selected.requiresParent ? "Chỗ và quyền học được giữ trong thời gian chờ quyết định của phụ huynh." :
              "Đăng ký sẽ được hủy khi yêu cầu đủ điều kiện xử lý.",
            okText: "Gửi yêu cầu", cancelText: "Quay lại",
            onOk: () => respond.mutateAsync({ confirmation: selected, decision: "DECLINED" }),
          })}>Yêu cầu rút lớp và hoàn học phí</Button>,
          <Button key="accept" type="primary" loading={respond.isPending}
            onClick={() => respond.mutate({ confirmation: selected, decision: "ACCEPTED" })}>Đồng ý lịch học mới</Button>,
        ]}>
        {selected && <>
          <Descriptions column={{ xs: 1, sm: 2 }} items={[
            { key: "reason", label: "Lý do", children: selected.reason, span: 2 },
            { key: "old", label: "Khai giảng cũ", children: time(selected.previousFirstSessionAt) },
            { key: "new", label: "Khai giảng mới", children: time(selected.firstSessionAt) },
            { key: "paid", label: "Học phí đã trả", children: selected.paid == null ? "Chờ xác định" : formatVND(selected.paid) },
            { key: "refund", label: "Dự kiến hoàn", children: selected.eligible == null ? "Chờ xác định" : formatVND(selected.eligible) },
            { key: "end", label: "Hạn xác nhận", children: time(selected.respondBy), span: 2 },
          ]} />
          <Collapse items={[{ key: "schedule", label: "Các buổi học thay đổi", children: (
            <ul className="m-0 space-y-2">
              {selected.sessions.map((session) => <li key={session.sessionId}>
                <strong>{session.title}</strong>
                <div>{time(session.previousStart)} – {classScheduleInstant(session.previousEnd).format("HH:mm")} → {time(session.nextStart)} – {classScheduleInstant(session.nextEnd).format("HH:mm")}</div>
              </li>)}
            </ul>
          ) }]} />
          <Input.TextArea className="mt-3" aria-label="Lý do không thể tham gia lịch mới" placeholder="Lý do không thể tham gia (nếu có)"
            maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          <p className="mt-3">
            {selected.requiresParent && "Yêu cầu rút cả lớp cần phụ huynh đã xác minh quyết định. "}
            Khi hết hạn mà bạn chưa phản hồi, bạn vẫn giữ đăng ký theo lịch mới.
          </p>
        </>}
      </Modal>
    </Card>
  );
}
