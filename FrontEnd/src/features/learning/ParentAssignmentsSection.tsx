import { Alert, Card, Empty, Tag, Typography } from "antd";
import { FileTextOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useAuthStore } from "../../stores/auth.store";
import {
  DISPLAY_STATE_COLOR,
  assignmentApi,
  assignmentKeys,
} from "./assignmentApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { AttachmentList } from "../../components/common/DocumentPreviewModal";

const { Text } = Typography;

export default function ParentAssignmentsSection({ studentId, classId, sessionId }: { studentId: string; classId?: string; sessionId?: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...assignmentKeys, "parent", studentId, classId, sessionId, viewerId],
    queryFn: () => assignmentApi.listParentChildAssignments(studentId, { classId, sessionId, pageSize: 50, compact: true }),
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
        title={getFriendlyErrorMessage(query.error, "Không tải được tình trạng bài tập của con.")}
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
          <FileTextOutlined className="text-teal-600" />
          Bài tập và kết quả đã công bố của con
        </span>
      }
    >
      {summary && (
        <div className="flex flex-wrap gap-2 mb-4">
          <Tag color="default">Được giao: {summary.total}</Tag>
          <Tag color="blue">Đã nộp: {summary.submitted}</Tag>
          <Tag color="gold">Chưa nộp: {summary.notSubmitted}</Tag>
          <Tag color="red">Quá hạn: {summary.overdue}</Tag>
          <Tag color="green">Đã có điểm: {summary.published}</Tag>
        </div>
      )}

      {items.length === 0 ? (
        <Empty description={sessionId ? "Buổi này chưa có bài tập được giao." : "Con chưa có bài tập nào được giao trong các lớp hiện tại."} />
      ) : (
        <div className="space-y-3">
          {items.map(({ assignment, displayState, submission }) => {
            const count = submission ? (submission.submissionCount ?? submission.versions.length) : 0;
            return (
            <div key={assignment.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm text-slate-900">{assignment.title}</strong>
                  <Tag color={DISPLAY_STATE_COLOR[displayState.code]}>{displayState.label}</Tag>
                  {count > 0 && <Tag color="blue">Đã nộp {count} lần</Tag>}
                  {displayState.code === "PUBLISHED" && submission && submission.score !== null && (
                    <Tag color="green">
                      Điểm: {submission.score}/{submission.maxScoreSnapshot} (Thang 10: {submission.normalizedScore10 ?? "—"})
                    </Tag>
                  )}
                </div>
                <Text className="text-xs text-slate-500">
                  Hạn nộp: {dayjs(assignment.dueAt).format("DD/MM/YYYY HH:mm")}
                </Text>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                {assignment.className && (
                  <span>Lớp: <strong>{assignment.className}</strong></span>
                )}
                {submission?.latestSubmittedAt && (
                  <span>Nộp gần nhất: <strong>{dayjs(submission.latestSubmittedAt).format("DD/MM/YYYY HH:mm")}</strong></span>
                )}
              </div>
              {displayState.code === "RETURNED_FOR_REVISION" && submission && (
                <div className="text-xs text-amber-800 bg-amber-50 rounded-lg p-2 border border-amber-100">
                  <strong>Yêu cầu làm lại:</strong> {submission.returnReason}
                  {submission.resubmitDueAt && ` · Hạn nộp lại: ${dayjs(submission.resubmitDueAt).format("DD/MM/YYYY HH:mm")}`}
                </div>
              )}
              {displayState.code === "PUBLISHED" && submission?.teacherFeedback && (
                <div className="text-xs text-slate-700 bg-white rounded-lg p-2 border border-slate-100">
                  <strong>Nhận xét của giáo viên:</strong> {submission.teacherFeedback}
                </div>
              )}
              {submission && submission.versions.length > 0 && (
                <div className="pt-1 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Lịch sử nộp bài ({submission.versions.length} lần)
                  </div>
                  {submission.versions.slice().reverse().map((v) => (
                    <div key={v.versionNumber} className="rounded-lg bg-white p-2 text-xs border border-slate-100 space-y-1">
                      <div className="flex flex-wrap justify-between gap-2 text-slate-600 font-medium">
                        <span>
                          Lần #{v.versionNumber} · {v.isLate ? `Nộp muộn ${v.lateMinutes} phút` : "Đúng hạn"}
                        </span>
                        <span>{dayjs(v.submittedAt).format("DD/MM/YYYY HH:mm")}</span>
                      </div>
                      {v.attachments.length > 0 && (
                        <AttachmentList files={v.attachments} compact onAccessError={() => void query.refetch()} />
                      )}
                    </div>
                  ))}
                </div>
              )}
              {assignment.attachments.length > 0 && (
                <div className="pt-1">
                  <AttachmentList files={assignment.attachments} labelPrefix="Đề bài: " compact onAccessError={() => void query.refetch()} />
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
