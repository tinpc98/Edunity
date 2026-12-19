import { useState } from "react";
import { App as AntdApp, Button, Input, Modal } from "antd";
import { RobotOutlined, SendOutlined } from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { aiAssistApi } from "./aiAssistApi";

interface Props {
  sessionId: string;
  sessionLabel: string;
  completed: boolean;
}

/** Teacher's AI helper for one session: once the session ended, draft and send a summary for families. */
export default function AiSessionTools({ sessionId, sessionLabel, completed }: Props) {
  const { message } = AntdApp.useApp();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [summary, setSummary] = useState("");

  const summaryDraft = useMutation({
    mutationFn: () => aiAssistApi.summaryDraft(sessionId, notes),
    onSuccess: (draft) => setSummary(draft.tomTat),
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Chưa viết được tóm tắt, vui lòng thử lại.")),
  });
  const send = useMutation({
    mutationFn: () => aiAssistApi.sendSummary(sessionId, summary),
    onSuccess: ({ sentTo }) => {
      message.success(`Đã gửi tóm tắt cho ${sentTo} học viên và phụ huynh đã liên kết.`);
      setSummaryOpen(false);
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Chưa gửi được tóm tắt.")),
  });

  if (!completed) return null;

  return (
    <>
      <Button size="small" icon={<SendOutlined />} onClick={() => setSummaryOpen(true)} className="rounded-lg text-xs" aria-label={`Gửi tóm tắt ${sessionLabel}`}>
        Gửi tóm tắt
      </Button>

      <Modal
        open={summaryOpen}
        title={`Tóm tắt buổi học – ${sessionLabel}`}
        onCancel={() => setSummaryOpen(false)}
        width={640}
        footer={[
          <Button key="draft" icon={<RobotOutlined />} onClick={() => summaryDraft.mutate()} loading={summaryDraft.isPending}>
            AI viết nháp
          </Button>,
          <Button key="send" type="primary" onClick={() => send.mutate()} loading={send.isPending} disabled={!summary.trim()}>
            Gửi cho học viên và phụ huynh
          </Button>,
        ]}
      >
        <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor={`notes-${sessionId}`}>
          Ghi chú của bạn về buổi học (không bắt buộc)
        </label>
        <Input.TextArea
          id={`notes-${sessionId}`}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          maxLength={2000}
          autoSize={{ minRows: 2, maxRows: 5 }}
          placeholder="Ví dụ: đã học xong phần phân tích đa thức, cần ôn hằng đẳng thức, bài tập trang 15."
        />
        <label className="mb-1 mt-4 block text-xs font-semibold text-slate-600" htmlFor={`summary-${sessionId}`}>
          Nội dung gửi đi (mỗi buổi chỉ gửi được một lần)
        </label>
        <Input.TextArea
          id={`summary-${sessionId}`}
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          maxLength={3000}
          autoSize={{ minRows: 5, maxRows: 12 }}
          placeholder="Bấm “AI viết nháp” hoặc tự viết tóm tắt."
        />
      </Modal>
    </>
  );
}
