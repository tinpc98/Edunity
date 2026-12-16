import { Alert, Card, Empty, Tag } from "antd";
import {
  BookOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  CompassOutlined,
  FileDoneOutlined,
  RiseOutlined,
  StarOutlined,
  TrophyOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { gradebookApi, gradebookKeys } from "./gradebookApi";
import { getPublishedFinalReview, resolveFinalRatingLabel } from "./reviewHelpers";

export default function FinalReviewReportCard({ classId, studentId }: { classId: string; studentId?: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...gradebookKeys, "published-final-review", viewerId, studentId, classId],
    queryFn: () =>
      studentId
        ? gradebookApi.getParentChildClassGrades(studentId, classId)
        : gradebookApi.getStudentClassGrades(classId),
    retry: false,
  });

  if (query.isPending) {
    return <Card loading className="rounded-2xl border-slate-200/80" />;
  }

  if (query.isError) {
    return (
      <Alert
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Không tải được đánh giá cuối khóa.")}
      />
    );
  }

  const data = query.data;
  const review = getPublishedFinalReview(data?.finalReview);

  if (!review) {
    return (
      <Card
        className="rounded-2xl border-slate-200/90 shadow-2xs"
        title={
          <span className="inline-flex items-center gap-2 text-base font-bold text-slate-900">
            <TrophyOutlined className="text-teal-600" />
            Đánh giá cuối khóa
          </span>
        }
        extra={<Tag color="default">Chưa có dữ liệu</Tag>}
      >
        <div className="py-4">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Giáo viên chưa công bố đánh giá cuối khóa"
          />
        </div>
      </Card>
    );
  }

  const snapshot = review.metricsSnapshot;
  const attendanceRate = snapshot?.attendanceRate ?? data.attendance?.attendanceRate ?? null;
  const assignmentAvg = snapshot?.assignmentAverage10 ?? data.assignmentAverage10 ?? null;
  const testAvg = snapshot?.testAverage10 ?? data.testAverage10 ?? null;
  const finalScore = snapshot?.finalScore10 ?? data.finalScore10 ?? null;
  const ratingBadge = resolveFinalRatingLabel(finalScore);

  const summaryHighlights = [
    { label: "Kiến thức & học lực", text: review.academicKnowledge },
    { label: "Mức độ hoàn thành nhiệm vụ", text: review.taskCompletion },
    { label: "Ý thức & thái độ học tập", text: review.studyAttitude },
  ].filter((item) => Boolean(item.text && item.text.trim()));

  return (
    <Card
      className="rounded-2xl border-slate-200/90 shadow-2xs overflow-hidden"
      title={
        <span className="inline-flex items-center gap-2 text-base font-bold text-slate-900">
          <TrophyOutlined className="text-teal-600" />
          Đánh giá cuối khóa
        </span>
      }
      extra={
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag color="green" icon={<CheckCircleOutlined />} className="!m-0 rounded-full px-2.5 font-medium">
            Đã công bố
          </Tag>
          {review.publishedAt && (
            <Tag icon={<CalendarOutlined />} className="!m-0 rounded-full px-2.5 text-slate-600">
              {dayjs(review.publishedAt).format("DD/MM/YYYY HH:mm")}
            </Tag>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {/* Course / Class Header */}
        <div className="rounded-xl border border-teal-100 bg-teal-50/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="m-0 text-base font-bold text-slate-900">{data.classInfo.className}</h3>
            {data.classInfo.courseTitle && (
              <p className="m-0 mt-0.5 text-xs sm:text-sm text-slate-600">{data.classInfo.courseTitle}</p>
            )}
          </div>
          {review.periodLabel && (
            <Tag color="teal" className="!m-0 rounded-full px-3 font-medium">
              {review.periodLabel}
            </Tag>
          )}
        </div>

        {/* Snapshot Stats Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Chuyên cần</div>
            <div className="text-lg font-extrabold text-slate-900 tabular-nums">
              {attendanceRate !== null ? `${attendanceRate}%` : "Chưa có dữ liệu"}
            </div>
            {snapshot && (snapshot.sessionsCompleted ?? 0) > 0 && (
              <div className="text-[11px] text-slate-500">
                Có mặt {(snapshot.sessionsPresent ?? 0) + (snapshot.sessionsLate ?? 0)}/{snapshot.sessionsCompleted ?? 0} buổi
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Điểm bài tập</div>
            <div className="text-lg font-extrabold text-teal-700 tabular-nums">
              {assignmentAvg !== null ? `${assignmentAvg}/10` : "Chưa có dữ liệu"}
            </div>
            {snapshot && (
              <div className="text-[11px] text-slate-500">
                Hoàn thành {snapshot.completedAssignments}/{snapshot.totalAssignments} bài
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Điểm kiểm tra</div>
            <div className="text-lg font-extrabold text-sky-700 tabular-nums">
              {testAvg !== null ? `${testAvg}/10` : "Chưa có dữ liệu"}
            </div>
            {snapshot && (
              <div className="text-[11px] text-slate-500">
                Hoàn thành {snapshot.completedAssessments}/{snapshot.totalAssessments} bài
              </div>
            )}
          </div>

          <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3.5 space-y-1">
            <div className="text-xs font-medium text-teal-800">Kết quả tổng hợp</div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-lg font-extrabold text-teal-900 tabular-nums">
                {finalScore !== null ? `${finalScore}/10` : "Chưa có dữ liệu"}
              </span>
              {ratingBadge && (
                <Tag color={ratingBadge.color} className="!m-0 rounded-full font-semibold text-[11px]">
                  {ratingBadge.label}
                </Tag>
              )}
            </div>
            <div className="text-[11px] text-teal-700">
              {data.isFinalized ? "Điểm tổng kết chính thức" : "Theo snapshot công bố"}
            </div>
          </div>
        </div>

        {review.needsUpdate && (
          <Alert
            type="info"
            showIcon
            title="Đây là đánh giá cuối khóa đã công bố gần nhất; giáo viên đang rà soát cập nhật theo thay đổi điểm."
          />
        )}

        {/* 4 Structured Review Sections */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. Tổng kết kết quả học tập */}
          <section className="rounded-xl border border-teal-100 bg-white p-4 space-y-2.5 md:col-span-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-teal-800">
              <FileDoneOutlined />
              <span>Tổng kết kết quả học tập</span>
            </div>
            <p className="m-0 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
              {review.teacherComment || "Chưa có nội dung nhận xét tổng kết."}
            </p>
            {summaryHighlights.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
                {summaryHighlights.map((item) => (
                  <div key={item.label} className="rounded-lg bg-slate-50/80 border border-slate-100 p-2.5">
                    <div className="text-[11px] font-semibold text-teal-800 mb-0.5">{item.label}</div>
                    <p className="m-0 text-xs text-slate-600 leading-relaxed">{item.text}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2. Điểm mạnh / tiến bộ nổi bật */}
          <section className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-800">
              <StarOutlined />
              <span>Điểm mạnh / tiến bộ nổi bật</span>
            </div>
            {review.progressSummary && (
              <p className="m-0 text-sm text-emerald-950 leading-relaxed flex items-start gap-1.5">
                <RiseOutlined className="mt-1 text-emerald-600 shrink-0" />
                <span>{review.progressSummary}</span>
              </p>
            )}
            {review.strengths.length > 0 ? (
              <ul className="m-0 pl-4 space-y-1 text-sm text-emerald-950 list-disc">
                {review.strengths.map((item, idx) => (
                  <li key={`${item}-${idx}`}>{item}</li>
                ))}
              </ul>
            ) : !review.progressSummary ? (
              <p className="m-0 text-xs text-slate-500">Chưa có ghi nhận riêng.</p>
            ) : null}
          </section>

          {/* 3. Nội dung cần cải thiện */}
          <section className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-800">
              <WarningOutlined />
              <span>Nội dung cần cải thiện</span>
            </div>
            {review.areasToImprove.length > 0 ? (
              <ul className="m-0 pl-4 space-y-1 text-sm text-amber-950 list-disc">
                {review.areasToImprove.map((item, idx) => (
                  <li key={`${item}-${idx}`}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-xs text-slate-500">Không có nội dung cần lưu ý thêm.</p>
            )}
          </section>

          {/* 4. Định hướng / gợi ý học tiếp */}
          <section className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 space-y-2 md:col-span-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-teal-800">
              <CompassOutlined />
              <span>Định hướng / gợi ý học tiếp</span>
            </div>
            <p className="m-0 text-sm leading-relaxed text-teal-950 whitespace-pre-wrap flex items-start gap-2">
              <BookOutlined className="mt-1 text-teal-600 shrink-0" />
              <span>{review.practicePlan || "Tiếp tục duy trì thói quen tự học và ôn tập đều đặn."}</span>
            </p>
          </section>
        </div>
      </div>
    </Card>
  );
}
