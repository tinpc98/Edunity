import { useState } from "react";
import { Alert, Button, Card, Collapse, Empty, Progress, Skeleton, Space, Tag } from "antd";
import { ArrowLeftOutlined, CheckCircleOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AdminPageHero } from "../../components/admin";
import { AttendanceDonutSvg } from "../family/ParentChildDashboard";
import ParentChildScoreBySessionChart, { type SessionScorePoint } from "../family/ParentChildScoreBySessionChart";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { gradebookApi, gradebookKeys, type ClassGradebookResponse, type ProgressReviewItem } from "./gradebookApi";
import { ProgressReviewEditor } from "./TeacherGradebookTab";
import { evaluationKeys, sessionEvaluationApi } from "./sessionEvaluationApi";

function getSessionScorePoints(data: ClassGradebookResponse): SessionScorePoint[] {
  return data.columns.flatMap((column) => {
    const scores = data.rows
      .map((row) => row.cells[column.id])
      .filter((cell) => cell?.state === "PUBLISHED" && cell.normalizedScore10 != null)
      .map((cell) => Number(cell.normalizedScore10));
    if (!scores.length) return [];
    return [{
      sessionId: column.sessionId,
      sessionNumber: column.sessionNumber,
      title: column.title,
      kind: column.kind,
      score: Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10,
    }];
  });
}

function sumAttendance(data: ClassGradebookResponse) {
  return data.rows.reduce((total, row) => ({
    present: total.present + row.attendance.present,
    late: total.late + row.attendance.late,
    partial: total.partial + row.attendance.partial,
    absent: total.absent + row.attendance.absent,
    excused: total.excused + row.attendance.excused,
    unrecorded: total.unrecorded + row.attendance.unrecorded,
  }), { present: 0, late: 0, partial: 0, absent: 0, excused: 0, unrecorded: 0 });
}

export function TeacherFinalReviewTab({ classId }: { classId: string }) {
  const [sessionReviewsExpanded, setSessionReviewsExpanded] = useState(false);
  const query = useQuery({
    queryKey: [...gradebookKeys, "teacher-final-review-list", classId],
    queryFn: () => gradebookApi.getClassGradebook(classId, "teacher"),
  });
  const sessionReviewsQuery = useQuery({
    queryKey: [...evaluationKeys, "teacher-final-review-reference", classId],
    queryFn: async () => {
      const summary = await sessionEvaluationApi.getClassSummary(classId, "teacher");
      const sessions = summary.sessions.filter((session) => session.completed && session.evaluatedCount > 0);
      const workspaces = await Promise.all(sessions.map((session) => sessionEvaluationApi.getSessionWorkspace(session.sessionId, "teacher")));
      return workspaces.flatMap((workspace) => workspace.items
        .filter((item) => item.evaluation.status === "PUBLISHED")
        .map((item) => ({ session: workspace.session, row: item })));
    },
    enabled: sessionReviewsExpanded,
    retry: false,
  });

  if (query.isPending) return <Card loading className="rounded-2xl" />;
  if (query.isError) return <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được tiến độ nhận xét.")} />;

  const data = query.data;
  const { rows, classInfo, finalReviewReadiness } = data;
  const published = rows.filter((row) => row.finalSummary?.isFinalized).length;
  const drafts = rows.filter((row) => row.finalSummary?.status === "DRAFT" || row.finalSummary?.draftRevision).length;
  const readiness = finalReviewReadiness || { canReview: false, completedCount: 0, totalCount: 0, pendingCount: 0, reason: "Chưa có dữ liệu tiến độ buổi học." };
  const reportPath = (studentId: string) => `/teacher/classes/${encodeURIComponent(classInfo.id)}/students/${encodeURIComponent(studentId)}/final-review`;
  const attendance = sumAttendance(data);
  const scorePoints = getSessionScorePoints(data);
  const progressPercent = rows.length ? Math.round((published / rows.length) * 100) : 0;

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-4">
      {[
        ["Tiến độ khóa học", `${readiness.completedCount}/${readiness.totalCount} buổi`],
        ["Tổng học viên", rows.length],
        ["Đã công bố", published],
        ["Bản nháp", drafts],
      ].map(([label, value]) => <Card key={String(label)} size="small" className="rounded-xl border-teal-100"><div className="text-xs text-slate-500">{label}</div><strong className="text-xl text-teal-900">{value}</strong></Card>)}
    </div>
    <Card size="small" className="rounded-xl border-teal-100" title="Tiến độ công bố">
      <div className="flex items-center gap-3"><Progress percent={progressPercent} strokeColor="#0f766e" /><span className="shrink-0 text-xs text-slate-600">{published}/{rows.length} học viên</span></div>
    </Card>
    {!readiness.canReview && <Alert type="info" showIcon title="Chưa thể tạo hoặc công bố nhận xét cuối khóa." description={`Tiến độ: ${readiness.completedCount}/${readiness.totalCount} buổi đã hoàn thành. ${readiness.reason || ""}`} />}
    <Card className="rounded-2xl border-teal-100" title="Nhận xét cuối khóa">
      {rows.length === 0 ? <Empty description="Lớp chưa có học viên." /> : <div className="divide-y divide-slate-100">{rows.map((row) => {
        const review = row.finalSummary as ProgressReviewItem | null;
        const isPublished = Boolean(review?.isFinalized || review?.status === "PUBLISHED" || review?.status === "REVISED");
        const isDraft = Boolean(review && !isPublished && (review.status === "DRAFT" || review.draftRevision));
        const state = isPublished ? "Đã công bố" : isDraft ? "Bản nháp" : "Chưa nhận xét";
        const label = isPublished ? "Xem nhận xét" : isDraft ? "Tiếp tục bản nháp" : "Đánh giá";
        return <div key={row.student.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div><strong>{row.student.fullName}</strong><div className="text-xs text-slate-500">{row.finalScore10 == null ? "Chưa có điểm tổng hợp" : `Điểm ${row.finalScore10}/10`} · {row.attendance.attendanceRate == null ? "Chưa có chuyên cần" : `Chuyên cần ${row.attendance.attendanceRate}%`}</div></div>
          <Space><Tag color={isPublished ? "green" : isDraft ? "gold" : "default"}>{state}</Tag><Link to={reportPath(row.student.id)}><Button type={isPublished ? "default" : "primary"} disabled={!readiness.canReview && !isPublished}>{label}</Button></Link></Space>
        </div>;
      })}</div>}
    </Card>
    <Collapse
      onChange={(keys) => setSessionReviewsExpanded(Array.isArray(keys) ? keys.includes("reference") : keys === "reference")}
      items={[{
        key: "reference",
        label: "Biểu đồ và nhận xét từng buổi để tham khảo",
        children: <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <ParentChildScoreBySessionChart classes={[{ id: classInfo.id, name: classInfo.className }]} defaultClassId={classInfo.id} points={scorePoints} />
            <Card className="rounded-2xl border-[#D6E5E2] shadow-2xs" title="Chuyên cần toàn lớp">
              <AttendanceDonutSvg {...attendance} />
            </Card>
          </div>
          <Card size="small" className="rounded-xl border-teal-100" title="Đánh giá sau từng buổi">
            {sessionReviewsQuery.isPending ? <Skeleton active paragraph={{ rows: 3 }} /> : sessionReviewsQuery.isError ?
              <Alert type="warning" showIcon title={getFriendlyErrorMessage(sessionReviewsQuery.error, "Không tải được nhận xét từng buổi.")} /> :
              sessionReviewsQuery.data?.length ? <div className="space-y-2">{sessionReviewsQuery.data.map(({ session, row }) => <div key={`${session.id}-${row.student.id}`} className="rounded-xl border border-slate-100 bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><strong>{session.sessionNumber ? `Buổi ${session.sessionNumber} · ` : ""}{session.title}</strong><span className="text-xs text-slate-500">{row.student.fullName}</span></div>
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-600">{row.evaluation.masteryLabel && <Tag>{row.evaluation.masteryLabel}</Tag>}{row.evaluation.attitudeLabel && <Tag color="blue">{row.evaluation.attitudeLabel}</Tag>}</div>
                {row.evaluation.personalComment && <p className="mb-0 mt-2 whitespace-pre-wrap">{row.evaluation.personalComment}</p>}
                {row.evaluation.skillsAchieved.length > 0 && <p className="mb-0 mt-1 text-xs"><strong>Điểm mạnh:</strong> {row.evaluation.skillsAchieved.map((skill) => skill.name).join(", ")}</p>}
                {row.evaluation.improvementAreas.length > 0 && <p className="mb-0 mt-1 text-xs"><strong>Cần cải thiện:</strong> {row.evaluation.improvementAreas.join(", ")}</p>}
                {row.evaluation.nextPracticeContent && <p className="mb-0 mt-1 text-xs"><strong>Định hướng:</strong> {row.evaluation.nextPracticeContent}</p>}
              </div>)}</div> : <Empty description="Chưa có nhận xét từng buổi đã công bố." image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
        </div>,
      }]}
    />
  </div>;
}

export default function TeacherFinalReviewPage() {
  const { classId = "", studentId = "" } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...gradebookKeys, "teacher-final-review", classId, studentId],
    queryFn: () => gradebookApi.getClassGradebook(classId, "teacher"),
    enabled: Boolean(classId && studentId),
  });
  if (query.isPending) return <Skeleton active />;
  if (query.isError) return <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được báo cáo cuối khóa.")} />;
  const row = query.data.rows.find((item) => item.student.id === studentId);
  if (!row) return <Alert type="error" showIcon title="Học sinh không thuộc lớp này hoặc bạn không có quyền xem." />;
  const existing = row.finalSummary;
  const published = Boolean(existing?.isFinalized);
  const readiness = query.data.finalReviewReadiness;

  return <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
    <AdminPageHero title="Đánh giá cuối khóa" icon={<CheckCircleOutlined />} extra={<Button icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>Quay lại danh sách</Button>} />
    {!readiness?.canReview && <Alert type="info" showIcon title="Chưa thể tạo, lưu hoặc cập nhật nhận xét cuối khóa." description={`Tiến độ: ${readiness?.completedCount ?? 0}/${readiness?.totalCount ?? 0} buổi đã hoàn thành. ${readiness?.reason || ""}`} />}
    <Card className="rounded-2xl border-teal-100" title="Thông tin học sinh và lớp học">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="m-0 text-xl text-teal-950">{row.student.fullName}</h2><p className="mb-0 mt-1 text-sm text-slate-600">{query.data.classInfo.className} · {query.data.classInfo.courseTitle}</p></div>
        <Space><Tag color={published ? "green" : "gold"}>{published ? "Đã công bố" : existing ? "Bản nháp" : "Chưa nhận xét"}</Tag><Tag>Điểm tổng kết: {row.finalScore10 ?? "Chưa đủ dữ liệu"}{row.finalScore10 !== null ? "/10" : ""}</Tag></Space>
      </div>
    </Card>
    <Card className="rounded-2xl border-teal-100" title="Báo cáo và nhận xét">
      {readiness?.canReview ? <ProgressReviewEditor classId={classId} row={row} mode="FINAL_SUMMARY" existing={existing}
        onClose={() => navigate(-1)} onSaved={async () => { await client.invalidateQueries({ queryKey: gradebookKeys }); await query.refetch(); }} /> : existing ? <div className="space-y-2 text-sm">
          <p className="m-0 whitespace-pre-wrap"><strong>Đánh giá kết quả học tập:</strong> {existing.teacherComment || "Chưa có nội dung."}</p>
          <p className="m-0"><strong>Điểm mạnh:</strong> {existing.strengths.join(", ") || "Chưa có nội dung."}</p>
          <p className="m-0"><strong>Cần cải thiện:</strong> {existing.areasToImprove.join(", ") || "Chưa có nội dung."}</p>
          <p className="m-0 whitespace-pre-wrap"><strong>Định hướng:</strong> {existing.practicePlan || "Chưa có nội dung."}</p>
        </div> : <Empty description="Nhận xét sẽ mở khi lớp hoàn thành toàn bộ chương trình." />}
    </Card>
  </div>;
}
