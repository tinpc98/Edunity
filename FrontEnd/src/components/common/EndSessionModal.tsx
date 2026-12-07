import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Input, Modal, Skeleton } from "antd";
import dayjs from "dayjs";
import { useNow } from "../../hooks/useNow";
import { sessionService } from "../../services/session.service";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

export default function EndSessionModal({ sessionId, saving, onClose, onConfirm }: {
  sessionId: string;
  saving: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void;
}) {
  const [reason, setReason] = useState("");
  const now = useNow(1000);
  const preview = useQuery({
    queryKey: ["session-end-preview", sessionId],
    queryFn: () => sessionService.getEndPreview(sessionId),
    gcTime: 0,
  });
  const data = preview.data;
  const remaining = data ? Math.max(0, data.earlyByMs - Math.max(0, now - preview.dataUpdatedAt)) : 0;
  const label = `${Math.floor(remaining / 60_000)} phút ${Math.floor(remaining / 1000) % 60} giây`;
  const requiresReason = !!data && remaining >= data.thresholds.reason * 60_000;
  const notify = !!data && remaining >= data.thresholds.notify * 60_000;
  const review = !!data && remaining >= data.thresholds.review * 60_000;

  return (
    <Modal open title="Kết thúc buổi học" okText="Xác nhận kết thúc" cancelText="Tiếp tục buổi học"
      onCancel={() => !saving && onClose()} maskClosable={false}
      onOk={() => onConfirm(reason.trim() || undefined)} confirmLoading={saving}
      okButtonProps={{ danger: true, disabled: preview.isFetching || preview.isError || !data || (requiresReason && !reason.trim()) }}>
      {preview.isLoading && <Skeleton active paragraph={{ rows: 2 }} />}
      {preview.isError && <Alert type="error" showIcon title={getFriendlyErrorMessage(preview.error, "Không kiểm tra được giờ kết thúc.")}
        action={<Button onClick={() => preview.refetch()}>Thử lại</Button>} />}
      {data && !preview.isError && <>
        <p>Giờ kết thúc theo lịch là <strong>{dayjs(data.scheduledEndAt).format("HH:mm DD/MM/YYYY")}</strong>.</p>
        {remaining > 0 && <Alert showIcon type="warning" title={`Buổi học còn ${label}`}
          description={review ? "Admin và học viên sẽ nhận thông báo. Buổi học sẽ được chuyển Admin xem xét."
            : notify ? "Admin và học viên sẽ nhận thông báo kết thúc sớm." : "Xác nhận sẽ kết thúc buổi học trước giờ đã công bố."} />}
        <p className="mt-3">Buổi học sẽ kết thúc cho mọi người và hệ thống sẽ chốt điểm danh.</p>
        {requiresReason && <label className="block font-medium">
          Lý do kết thúc sớm
          <Input.TextArea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500}
            showCount rows={3} disabled={saving} placeholder="Nhập lý do kết thúc buổi học sớm" />
        </label>}
      </>}
    </Modal>
  );
}
