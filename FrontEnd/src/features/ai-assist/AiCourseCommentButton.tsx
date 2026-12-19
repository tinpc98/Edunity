import { useState } from "react";
import { App as AntdApp, Button, Input, Modal } from "antd";
import { RobotOutlined } from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { aiAssistApi } from "./aiAssistApi";

interface Props {
  classId: string;
  studentId: string;
  studentName: string;
}

/** Teacher's end-of-course comment for one student: optional AI draft, the teacher edits, then it goes to the student and parents once. */
export default function AiCourseCommentButton({ classId, studentId, studentName }: Props) {
  const { message } = AntdApp.useApp();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [text, setText] = useState("");
  const draft = useMutation({
    mutationFn: () => aiAssistApi.commentDraft(classId, studentId, notes),
    onSuccess: (result) => setText([result.academicResult, result.strengths && `Điểm mạnh: ${result.strengths}`, result.improvements && `Cần cải thiện: ${result.improvements}`, result.nextSteps && `Định hướng: ${result.nextSteps}`].filter(Boolean).join("\n\n")),
    onError: (error) => message.error(getFriendlyErrorMessage(error, "AI chưa viết được bản nháp.")),
  });
  const send = useMutation({
    mutationFn: () => aiAssistApi.sendComment(classId, studentId, text.trim()),
    onSuccess: () => {
      message.success(`Đã gửi nhận xét cho ${studentName} và phụ huynh`);
      setOpen(false);
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Chưa gửi được nhận xét.")),
  });

  return (
    <>
      <Button size="small" onClick={() => setOpen(true)} className="rounded-lg text-xs">Nhận xét cuối khóa</Button>
      <Modal
        open={open}
        title={`Nhận xét cuối khóa – ${studentName}`}
        onCancel={() => setOpen(false)}
        width={640}
        footer={[
          <Button key="draft" icon={<RobotOutlined />} onClick={() => draft.mutate()} loading={draft.isPending}>AI tổng hợp nhận xét</Button>,
          <Button key="send" type="primary" onClick={() => send.mutate()} loading={send.isPending} disabled={!text.trim()}>
            Gửi cho học viên và phụ huynh
          </Button>,
        ]}
      >
        <p className="mb-3 text-xs text-slate-500">
          AI chỉ nhận số buổi chuyên cần và ghi chú của bạn, không nhận tên học viên. Đừng ghi thông tin sức khỏe hay hoàn cảnh gia đình vào ghi chú.
        </p>
        <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor={`comment-notes-${studentId}`}>
          Ghi chú của bạn về học viên (không bắt buộc)
        </label>
        <Input.TextArea
          id={`comment-notes-${studentId}`}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          maxLength={2000}
          autoSize={{ minRows: 2, maxRows: 5 }}
          placeholder="Ví dụ: tiến bộ phần đa thức, hay quên làm bài tập, nên luyện thêm đề."
        />
        <label className="mb-1 mt-4 block text-xs font-semibold text-slate-600" htmlFor={`comment-text-${studentId}`}>
          Nội dung gửi đi (mỗi học viên chỉ gửi được một lần)
        </label>
        <Input.TextArea
          id={`comment-text-${studentId}`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={3000}
          autoSize={{ minRows: 5, maxRows: 12 }}
          placeholder="Bấm “AI viết nháp” hoặc tự viết nhận xét."
        />
      </Modal>
    </>
  );
}
