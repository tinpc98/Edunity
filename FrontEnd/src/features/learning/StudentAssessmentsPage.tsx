import { Typography } from "antd";
import { Link, useSearchParams } from "react-router-dom";
import { ROUTES } from "../../routes/routePaths";
import { StudentAssessmentsPanel } from "./StudentAssessmentsPanel";

export default function StudentAssessmentsPage() {
  const [params] = useSearchParams();
  const selectedId = params.get("assessmentId") || undefined;
  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-10">
      <div>
        <Typography.Title level={2} className="!mb-1 text-slate-900">
          Bài kiểm tra trực tuyến
        </Typography.Title>
        <Typography.Text className="text-slate-600">
          Tổng hợp các bài kiểm tra đang mở, đang làm dở, chờ chấm và kết quả đã công bố từ tất cả các lớp học của bạn.
        </Typography.Text>
      </div>
      {selectedId && <Link className="font-semibold text-teal-800" to={ROUTES.STUDENT.ASSESSMENTS}>Xem tất cả bài kiểm tra</Link>}
      <StudentAssessmentsPanel key={selectedId ?? "all"} assessmentId={selectedId} title={selectedId ? "Chi tiết bài kiểm tra" : "Danh sách bài kiểm tra"} showFilters={!selectedId} />
    </div>
  );
}
