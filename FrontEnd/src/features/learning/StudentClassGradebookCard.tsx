import { Alert, Card, Empty, Tag } from "antd";
import { CheckCircleOutlined, TrophyOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { gradebookApi, gradebookKeys } from "./gradebookApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { useAuthStore } from "../../stores/auth.store";

export default function StudentClassGradebookCard({ classId }: { classId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...gradebookKeys, "student-class", userId, classId],
    queryFn: () => gradebookApi.getStudentClassGrades(classId),
    retry: false,
  });

  if (query.isPending) return <Card loading className="rounded-2xl border border-slate-200/80" />;
  if (query.isError) {
    return (
      <Alert
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Không tải được kết quả học tập của lớp.")}
      />
    );
  }

  const data = query.data;
  if (!data) return null;

  return (
    <Card
      id="bao-cao-cuoi-khoa"
      className="rounded-2xl border border-slate-200/80 shadow-2xs"
      title={
        <span className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
          <TrophyOutlined className="text-teal-600" />
          Kết quả học tập & Tổng kết
        </span>
      }
      extra={
        data.isFinalized ? (
          <Tag color="green" icon={<CheckCircleOutlined />}>
            Kết quả chính thức
          </Tag>
        ) : (
          <Tag color="gold">Kết quả tạm tính</Tag>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Tag color="teal">
            TB Bài tập ({data.weights.assignmentWeight}%): {data.assignmentAverage10 ?? "—"}
          </Tag>
          <Tag color="blue">
            TB Kiểm tra ({data.weights.testWeight}%): {data.testAverage10 ?? "—"}
          </Tag>
          <Tag color="green" className="font-bold">
            Điểm tổng hợp: {data.finalScore10 !== null ? `${data.finalScore10}/10` : "Chưa đủ nhóm"}
          </Tag>
          <Tag>
            Chuyên cần: {data.attendance.attendanceRate !== null ? `${data.attendance.attendanceRate}%` : "Chưa có dữ liệu"}
          </Tag>
          <Tag>Bài tập hoàn thành: {data.assignmentCompletion.completed}/{data.assignmentCompletion.total}</Tag>
          <Tag>Kiểm tra hoàn thành: {data.assessmentCompletion.completed}/{data.assessmentCompletion.total}</Tag>
        </div>

        {data.provisionalReason && !data.isFinalized && (
          <Alert type="info" showIcon title={data.provisionalReason} />
        )}

        {data.items.length === 0 ? (
          <Empty description="Chưa có bài tập hoặc bài kiểm tra nào trong bảng điểm." />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {data.items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <Tag color={item.kind === "ASSIGNMENT" ? "teal" : "blue"} className="mb-1">
                    {item.kind === "ASSIGNMENT" ? "Bài tập" : "Kiểm tra"}
                  </Tag>
                  <div className="font-semibold text-slate-800 truncate">{item.title}</div>
                </div>
                <div className="shrink-0 text-right">
                  {item.normalizedScore10 !== null && item.normalizedScore10 !== undefined ? (
                    <span className="font-bold text-teal-800 text-sm">{item.normalizedScore10}/10</span>
                  ) : (
                    <span className="text-slate-500">{item.stateLabel}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {data.finalReview && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-1.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-emerald-900">Nhận xét tổng kết khóa học</strong>
              {data.finalReview.publishedAt && (
                <span className="text-xs text-slate-500">
                  Công bố: {dayjs(data.finalReview.publishedAt).format("DD/MM/YYYY HH:mm")}
                </span>
              )}
            </div>
            <p className="m-0 text-slate-800 whitespace-pre-wrap">{data.finalReview.teacherComment}</p>
            {[["Đánh giá kết quả", data.finalReview.academicKnowledge], ["Hoàn thành nhiệm vụ", data.finalReview.taskCompletion], ["Thái độ học tập", data.finalReview.studyAttitude], ["Định hướng", data.finalReview.practicePlan]].map(([label, text]) => text && <p key={label} className="m-0 whitespace-pre-wrap"><strong>{label}:</strong> {text}</p>)}
            {data.finalReview.strengths.length > 0 && <p className="m-0"><strong>Điểm mạnh:</strong> {data.finalReview.strengths.join(", ")}</p>}
            {data.finalReview.areasToImprove.length > 0 && <p className="m-0"><strong>Cần cải thiện:</strong> {data.finalReview.areasToImprove.join(", ")}</p>}
            {data.finalReview.practicePlan && (
              <div className="text-xs text-slate-700 pt-1">
                <strong>Đề xuất ôn luyện:</strong> {data.finalReview.practicePlan}
              </div>
            )}
            {data.finalReview.metricsSnapshot && <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
              <span>Bài tập: {data.finalReview.metricsSnapshot.completedAssignments}/{data.finalReview.metricsSnapshot.totalAssignments} · TB {data.finalReview.metricsSnapshot.assignmentAverage10 ?? "Chưa có dữ liệu"}</span>
              <span>Kiểm tra: {data.finalReview.metricsSnapshot.completedAssessments}/{data.finalReview.metricsSnapshot.totalAssessments} · TB {data.finalReview.metricsSnapshot.testAverage10 ?? "Chưa có dữ liệu"}</span>
              <span>Chuyên cần: {data.finalReview.metricsSnapshot.attendanceRate ?? "Chưa có dữ liệu"}%</span>
            </div>}
          </div>
        )}

        {data.periodicReviews.length > 0 && (
          <div className="space-y-2">
            <strong className="text-xs uppercase tracking-wider text-slate-500">Nhận xét định kỳ</strong>
            {data.periodicReviews.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-100 bg-white p-3 text-xs space-y-1">
                <div className="flex justify-between gap-2">
                  <strong className="text-slate-800">{r.periodLabel}</strong>
                  {r.publishedAt && <span className="text-slate-400">{dayjs(r.publishedAt).format("DD/MM/YYYY")}</span>}
                </div>
                <p className="m-0 text-slate-700 whitespace-pre-wrap">{r.teacherComment}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
