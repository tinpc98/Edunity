import { Alert, Card, Tag } from "antd";
import { CheckCircleOutlined, TrophyOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { gradebookApi, gradebookKeys } from "./gradebookApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { useAuthStore } from "../../stores/auth.store";

export default function ParentClassGradebookCard({
  studentId,
  classId,
}: {
  studentId: string;
  classId: string;
}) {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...gradebookKeys, "parent-class", userId, studentId, classId],
    queryFn: () => gradebookApi.getParentChildClassGrades(studentId, classId),
    retry: false,
    refetchInterval: 10_000,
  });

  if (query.isPending) return <Card loading size="small" className="rounded-xl mt-3" />;
  if (query.isError) {
    return (
      <Alert
        type="warning"
        showIcon
        className="mt-3"
        title={getFriendlyErrorMessage(query.error, "Không tải được bảng điểm lớp của con.")}
      />
    );
  }

  const data = query.data;
  if (!data) return null;

  return (
    <Card
      id="bao-cao-cuoi-khoa"
      size="small"
      className="rounded-xl border-teal-100 bg-teal-50/30 mt-3"
      title={
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-900">
          <TrophyOutlined className="text-teal-600" />
          Bảng điểm & Tổng kết lớp
        </span>
      }
      extra={
        data.isFinalized ? (
          <Tag color="green" icon={<CheckCircleOutlined />}>
            Đã tổng kết
          </Tag>
        ) : (
          <Tag color="gold">Tạm tính</Tag>
        )
      }
    >
      <div className="space-y-2.5 text-xs">
        <div className="flex flex-wrap gap-1.5">
          <Tag color="teal">
            TB Bài tập ({data.weights.assignmentWeight}%): {data.assignmentAverage10 ?? "—"}
          </Tag>
          <Tag color="blue">
            TB Kiểm tra ({data.weights.testWeight}%): {data.testAverage10 ?? "—"}
          </Tag>
          <Tag color="green" className="font-bold">
            Tổng hợp: {data.finalScore10 !== null ? `${data.finalScore10}/10` : "Chưa đủ nhóm"}
          </Tag>
          <Tag>
            Chuyên cần: {data.attendance.attendanceRate !== null ? `${data.attendance.attendanceRate}%` : "—"}
          </Tag>
          <Tag>Bài tập hoàn thành: {data.assignmentCompletion.completed}/{data.assignmentCompletion.total}</Tag>
          <Tag>Kiểm tra hoàn thành: {data.assessmentCompletion.completed}/{data.assessmentCompletion.total}</Tag>
        </div>

        {data.provisionalReason && !data.isFinalized && <Alert type="info" title={data.provisionalReason} />}

        {data.finalReview && (
          <div className="rounded-lg bg-white border border-emerald-200 p-2.5 space-y-1">
            <div className="flex justify-between gap-2">
              <strong className="text-emerald-900">Tổng kết khóa học</strong>
              {data.finalReview.publishedAt && (
                <span className="text-slate-400">
                  {dayjs(data.finalReview.publishedAt).format("DD/MM/YYYY")}
                </span>
              )}
            </div>
            <p className="m-0 text-slate-800 whitespace-pre-wrap">{data.finalReview.teacherComment}</p>
            {[["Đánh giá kết quả", data.finalReview.academicKnowledge], ["Hoàn thành nhiệm vụ", data.finalReview.taskCompletion], ["Thái độ học tập", data.finalReview.studyAttitude], ["Định hướng", data.finalReview.practicePlan]].map(([label, text]) => text && <p key={label} className="m-0 whitespace-pre-wrap"><strong>{label}:</strong> {text}</p>)}
            {data.finalReview.strengths.length > 0 && <p className="m-0"><strong>Điểm mạnh:</strong> {data.finalReview.strengths.join(", ")}</p>}
            {data.finalReview.areasToImprove.length > 0 && <p className="m-0"><strong>Cần cải thiện:</strong> {data.finalReview.areasToImprove.join(", ")}</p>}
            {data.finalReview.practicePlan && (
              <div className="text-slate-600">
                <strong>Đề xuất ôn luyện:</strong> {data.finalReview.practicePlan}
              </div>
            )}
            {data.finalReview.metricsSnapshot && <div className="grid gap-1 text-xs text-slate-600">
              <span>Bài tập: {data.finalReview.metricsSnapshot.completedAssignments}/{data.finalReview.metricsSnapshot.totalAssignments} · TB {data.finalReview.metricsSnapshot.assignmentAverage10 ?? "Chưa có dữ liệu"}</span>
              <span>Kiểm tra: {data.finalReview.metricsSnapshot.completedAssessments}/{data.finalReview.metricsSnapshot.totalAssessments} · TB {data.finalReview.metricsSnapshot.testAverage10 ?? "Chưa có dữ liệu"}</span>
              <span>Chuyên cần: {data.finalReview.metricsSnapshot.attendanceRate ?? "Chưa có dữ liệu"}%</span>
            </div>}
          </div>
        )}
        {data.periodicReviews.length > 0 && (
          <div className="space-y-2">
            <strong className="text-slate-700">Nhận xét định kỳ</strong>
            {data.periodicReviews.map((review) => (
              <div key={review.id} className="space-y-1 rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="flex justify-between gap-2">
                  <strong>{review.periodLabel}</strong>
                  {review.publishedAt && <span className="text-slate-500">{dayjs(review.publishedAt).format("DD/MM/YYYY")}</span>}
                </div>
                <p className="m-0 whitespace-pre-wrap">{review.teacherComment}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
