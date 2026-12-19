import { useState } from "react";
import { Alert, App, Button, Card, Descriptions, Input, List, Modal } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, familyKeys, time, type SessionChange } from "./familyApi";

export default function StudentSessionChanges() {
  const client = useQueryClient();
  const userId = useAuthStore((state) => state.user?.userId);
  const { message } = App.useApp();
  const [selected, setSelected] = useState<SessionChange>();
  const [note, setNote] = useState("");
  const query = useQuery({ queryKey: [...familyKeys, userId, "session-changes"], queryFn: familyApi.sessionChanges });
  const respond = useMutation({ mutationFn: (status: "ACCEPTED" | "CANNOT_ATTEND") => familyApi.respondSession(selected!, status, note),
    onSuccess: (data) => {
      setSelected(undefined);
      void message.success(!data.refundRequest ? "Đã đồng ý lịch mới." : data.refundRequest.status === "APPROVED"
        ? "Đã gửi yêu cầu hoàn tiền theo buổi." : "Đã gửi yêu cầu và giữ nguyên đăng ký lớp.");
      void client.invalidateQueries({ queryKey: familyKeys });
    }, onError: (error) => { void message.error(getFriendlyErrorMessage(error, "Không thể lưu phản hồi.")); void query.refetch(); } });
  if (query.isError) return <Alert showIcon type="error" title="Không tải được lịch dời từng buổi." action={<Button onClick={() => query.refetch()}>Thử lại</Button>} />;
  if (!query.data?.length) return null;
  return <Card title="Buổi học đổi lịch cần phản hồi">
    <List dataSource={query.data} rowKey="id" renderItem={(item) => <List.Item actions={[
      <Button key="open" onClick={() => { setSelected(item); setNote(""); }}>Xem lịch và phản hồi</Button>,
    ]}><List.Item.Meta title={`${item.className} · ${item.title}`} description={time(item.newStart)} /></List.Item>} />
    <Modal open={Boolean(selected)} onCancel={() => setSelected(undefined)} title={selected?.title} footer={[
      <Button key="decline" danger disabled={respond.isPending} onClick={() => respond.mutate("CANNOT_ATTEND")}>Yêu cầu nghỉ buổi và hoàn tiền</Button>,
      <Button key="accept" type="primary" loading={respond.isPending} onClick={() => respond.mutate("ACCEPTED")}>Đồng ý lịch mới</Button>,
    ]}>
      {selected && <>
        <Descriptions column={1} size="small" items={[
          { label: "Lịch cũ", children: `${time(selected.oldStart)} – ${time(selected.oldEnd)}` },
          { label: "Lịch mới", children: `${time(selected.newStart)} – ${time(selected.newEnd)}` },
          { label: "Lý do đổi lịch", children: selected.reason },
          { label: "Phạm vi nghỉ", children: "Chỉ buổi này. Đăng ký cả lớp và các buổi còn lại được giữ." },
        ]} />
        <Input.TextArea className="mt-3" aria-label="Lý do không thể tham gia" placeholder="Lý do không thể tham gia (nếu có)" maxLength={1000}
          value={note} onChange={(event) => setNote(event.target.value)} />
      </>}
    </Modal>
  </Card>;
}
