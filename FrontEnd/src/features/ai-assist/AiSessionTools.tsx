import { useState } from "react";
import { App as AntdApp, Button, Input, Modal } from "antd";
import { RobotOutlined, SendOutlined } from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { aiAssistApi, lessonDraftToText } from "./aiAssistApi";

interface Props {
  sessionId: string;
  sessionLabel: string;
  completed: boolean;
}

/** Teacher's AI helpers for one session: a lesson plan draft and, once the session ended, a summary for families. */
export default function AiSessionTools({ sessionId, sessionLabel, completed }: Props) {
  const { message } = AntdApp.useApp();
  const [lessonOpen, setLessonOpen] = useState(false);
  const [lessonText, setLessonText] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [summary, setSummary] = useState("");

  const lesson = useMutation({
    mutationFn: () => aiAssistApi.lessonDraft(sessionId),
    onSuccess: (draft) => setLessonText(lessonDraftToText(draft)),
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Chưa soạn được giáo án, vui lòng thử lại.")),
  });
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

  const openLesson = () => {
    setLessonOpen(true);
    if (!lessonText) lesson.mutate();
  };
  const copyLesson = async () => {
    try {
      await navigator.clipboard.writeText(lessonText);
      message.success("Đã sao chép giáo án.");
    } catch {
      message.error("Trình duyệt không cho sao chép, hãy chọn và sao chép thủ công.");
    }
  };

  return (
    <>
      <Button size="small" icon={<RobotOutlined />} onClick={openLesson} className="rounded-lg text-xs" aria-label={`AI soạn giáo án ${sessionLabel}`}>
        AI soạn giáo án
      </Button>
      {completed && (
        <Button size="small" icon={<SendOutlined />} onClick={() => setSummaryOpen(true)} className="rounded-lg text-xs" aria-label={`Gửi tóm tắt ${sessionLabel}`}>
          Gửi tóm tắt
        </Button>
      )}

      <Modal
        open={lessonOpen}
        title={`Bản nháp giáo án – ${sessionLabel}`}
        onCancel={() => setLessonOpen(false)}
        width={720}
        footer={[
          <Button key="again" onClick={() => lesson.mutate()} loading={lesson.isPending}>Soạn lại</Button>,
          <Button key="copy" type="primary" onClick={copyLesson} disabled={!lessonText}>Sao chép</Button>,
        ]}
      >
        <p className="mb-2 text-xs text-slate-500">
          Bản nháp do AI soạn từ giáo trình đã duyệt. Hãy kiểm tra và chỉnh sửa trước khi dùng; nội dung này không được lưu trên hệ thống.
        </p>
        <Input.TextArea
          value={lessonText}
          onChange={(event) => setLessonText(event.target.value)}
          autoSize={{ minRows: 12, maxRows: 24 }}
          placeholder={lesson.isPending ? "AI đang soạn giáo án…" : ""}
          disabled={lesson.isPending}
          aria-label="Nội dung giáo án"
        />
      </Modal>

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
