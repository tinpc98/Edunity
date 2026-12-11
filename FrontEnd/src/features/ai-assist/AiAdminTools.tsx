import { useState } from "react";
import { Alert, App as AntdApp, Button, Card, Empty, Modal, Tag } from "antd";
import { RobotOutlined } from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { aiAssistApi, type ClassQualityReview, type TriagedReport } from "./aiAssistApi";

const AI_NOTE = "Kết quả do AI tạo ra để tham khảo, có thể sai. Quyết định cuối cùng thuộc về Admin.";

/** Fills the transparency report's text fields with an AI draft; the Admin edits and saves through the usual form. */
export function AiTransparencyDraftButton({ campaignId, onDraft }: {
  campaignId: string;
  onDraft: (draft: { summaryContent: string; communityMessage: string }) => void;
}) {
  const { message, modal } = AntdApp.useApp();
  const draft = useMutation({
    mutationFn: () => aiAssistApi.transparencyDraft(campaignId),
    onSuccess: (result) => {
      onDraft(result);
      message.success("Đã điền bản nháp. Hãy đọc lại, chỉnh sửa rồi bấm lưu nháp.");
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "AI chưa viết được bản nháp.")),
  });
  const confirm = () =>
    modal.confirm({
      title: "Viết nháp bằng AI?",
      content: "Nội dung tổng kết và lời tri ân đang có trong ô soạn thảo sẽ được thay bằng bản nháp của AI (chưa lưu cho tới khi bạn bấm lưu).",
      okText: "Viết nháp",
      cancelText: "Hủy",
      onOk: () => draft.mutate(),
    });
  return (
    <Button icon={<RobotOutlined />} loading={draft.isPending} onClick={confirm} className="rounded-lg">
      AI viết nháp
    </Button>
  );
}

const QUALITY_LABELS: Record<ClassQualityReview["mucDo"], { text: string; color: string }> = {
  ON_DINH: { text: "Ổn định", color: "green" },
  CAN_THEO_DOI: { text: "Cần theo dõi", color: "gold" },
  CAN_XEM_XET: { text: "Cần xem xét", color: "red" },
};

/** Admin class page: AI reads reviews, incidents, complaints and attendance of this class and flags what to look at. */
export function AiClassQualityCard({ classId }: { classId: string }) {
  const review = useMutation({ mutationFn: () => aiAssistApi.classQuality(classId) });
  const result = review.data;
  return (
    <Card
      className="rounded-2xl border-slate-200/80 shadow-xs"
      title={<span className="font-bold text-slate-800">AI rà soát chất lượng lớp</span>}
      extra={
        <Button icon={<RobotOutlined />} loading={review.isPending} onClick={() => review.mutate()} className="rounded-lg">
          {result ? "Rà soát lại" : "Rà soát"}
        </Button>
      }
    >
      {review.isError && <Alert type="error" showIcon message={getFriendlyErrorMessage(review.error, "AI chưa rà soát được lớp này.")} />}
      {!result && !review.isError && (
        <p className="text-sm text-slate-500">AI đọc đánh giá, sự cố, khiếu nại và điểm danh của lớp để gợi ý điểm cần xem lại. AI không kết luận lỗi.</p>
      )}
      {result && (
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <Tag color={QUALITY_LABELS[result.mucDo].color} className="font-bold">{QUALITY_LABELS[result.mucDo].text}</Tag>
            <span className="text-slate-700">{result.tomTat}</span>
          </div>
          {result.vanDe.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-slate-700">
              {result.vanDe.map((item, index) => (
                <li key={index}><strong>{item.vanDe}</strong>: {item.bangChung}</li>
              ))}
            </ul>
          )}
          <p className="text-xs text-slate-400">{AI_NOTE}</p>
        </div>
      )}
    </Card>
  );
}

const URGENCY: Record<TriagedReport["mucDoKhan"], { text: string; color: string }> = {
  CAO: { text: "Khẩn", color: "red" },
  TRUNG_BINH: { text: "Trung bình", color: "gold" },
  THAP: { text: "Thấp", color: "default" },
};

/** Admin complaints page: orders the open queue (up to 30 oldest) by urgency. Nothing is changed on the complaints. */
export function AiReportTriageButton() {
  const [open, setOpen] = useState(false);
  const triage = useMutation({ mutationFn: () => aiAssistApi.triageReports() });
  const start = () => {
    setOpen(true);
    triage.mutate();
  };
  return (
    <>
      <Button icon={<RobotOutlined />} onClick={start} className="rounded-xl">AI xếp ưu tiên</Button>
      <Modal open={open} title="AI xếp ưu tiên khiếu nại đang mở" onCancel={() => setOpen(false)} footer={null} width={760}>
        <p className="mb-3 text-xs text-slate-500">{AI_NOTE} Tối đa 30 khiếu nại cũ nhất đang mở hoặc đang xử lý.</p>
        {triage.isPending && <p className="text-sm text-slate-500">AI đang đọc hàng chờ…</p>}
        {triage.isError && <Alert type="error" showIcon message={getFriendlyErrorMessage(triage.error, "AI chưa xếp được hàng chờ.")} />}
        {triage.data && triage.data.items.length === 0 && <Empty description="Không có khiếu nại đang mở" />}
        <ol className="space-y-3">
          {triage.data?.items.map((item) => (
            <li key={item.id} className="rounded-xl border border-slate-200 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Tag color={URGENCY[item.mucDoKhan].color} className="font-bold">{URGENCY[item.mucDoKhan].text}</Tag>
                <span className="font-semibold text-slate-800">{item.nhom}</span>
                <span className="text-xs text-slate-400">
                  {item.type} · {new Date(item.createdAt).toLocaleDateString("vi-VN")} · mã {item.id.slice(-6)}
                </span>
              </div>
              {item.excerpt && <p className="mt-1 text-slate-600">“{item.excerpt}”</p>}
              <p className="mt-1 text-xs text-slate-500">Lý do: {item.lyDo}</p>
            </li>
          ))}
        </ol>
      </Modal>
    </>
  );
}
