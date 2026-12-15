import { Alert, Card, Empty, Tag, Typography } from "antd";
import { FormOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useAuthStore } from "../../stores/auth.store";
import {
  ASSESSMENT_TYPE_LABELS,
  ATTEMPT_DISPLAY_COLORS,
  assessmentApi,
  assessmentKeys,
} from "./assessmentApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Text } = Typography;

export default function ParentAssessmentsSection({ studentId, classId, sessionId }: { studentId: string; classId?: string; sessionId?: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...assessmentKeys, "parent", studentId, classId, sessionId, viewerId],
    queryFn: () => assessmentApi.listParentChildAssessments(studentId, { classId, sessionId, pageSize: 50 }),
    retry: false,
    refetchInterval: 10_000,
  });

  if (query.isPending) {
    return <Card loading className="rounded-2xl border border-slate-200/80" />;
  }
  if (query.isError) {
    return (
      <Alert
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Không tải được tình trạng bài kiểm tra của con.")}
      />
    );
  }

  const summary = query.data?.summary;
  const items = query.data?.items ?? [];

  return (
    <Card
      className="rounded-2xl border border-slate-200/80 shadow-2xs"
      title={
        <span className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
          <FormOutlined className="text-teal-600" />
          Bài kiểm tra và kết quả đã công bố của con
        </span>
      }
    >
      {summary && (
        <div className="flex flex-wrap gap-2 mb-4">
          <Tag color="default">Tổng số đề: {summary.total}</Tag>
          <Tag color="blue">Đã hoàn thành: {summary.completed}</Tag>
          <Tag color="gold">Chưa làm: {summary.notStarted}</Tag>
          <Tag color="green">Đã có điểm: {summary.published}</Tag>
        </div>
      )}

      {items.length === 0 ? (
        <Empty description={sessionId ? "Buổi này chưa có bài kiểm tra được công bố." : "Con chưa có bài kiểm tra nào trong các lớp hiện tại."} />
      ) : (
        <div className="space-y-3">
          {items.map(({ assessment, displayState, officialResult }) => (
            <div key={assessment.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm text-slate-900">{assessment.title}</strong>
                  {!sessionId && (
                    <Tag color={assessment.sessionId ? "teal" : "purple"} className="!m-0">
                      {assessment.sessionId
                        ? assessment.sessionNumber
                          ? `Buổi ${assessment.sessionNumber}`
                          : assessment.sessionTitle || "Theo buổi"
                        : "Toàn khóa"}
                    </Tag>
                  )}
                  <Tag color="cyan">{ASSESSMENT_TYPE_LABELS[assessment.assessmentType] || "Kiểm tra"}</Tag>
                  <Tag color={ATTEMPT_DISPLAY_COLORS[displayState.code]}>{displayState.label}</Tag>
                  {officialResult && (
                    <Tag color="green">
                      Điểm: {officialResult.score}/{officialResult.maxScore} (Thang 10:{" "}
                      {officialResult.normalizedScore10})
                    </Tag>
                  )}
                </div>
                <Text className="text-xs text-slate-500">
                  Mở: {dayjs(assessment.openAt).format("DD/MM HH:mm")} · Đóng: {dayjs(assessment.closeAt).format("DD/MM/YYYY HH:mm")}
                </Text>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                {assessment.className && (
                  <span>
                    Lớp: <strong>{assessment.className}</strong>
                  </span>
                )}
                <span>{assessment.questionCount} câu · {assessment.durationMinutes} phút · Tối đa {assessment.maxAttempts} lượt</span>
              </div>
              {officialResult?.teacherFeedback && (
                <div className="text-xs text-slate-700 bg-white rounded-lg p-2 border border-slate-100">
                  <strong>Nhận xét của giáo viên:</strong> {officialResult.teacherFeedback}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
