import { Alert, Card, Empty, Tag, Typography } from "antd";
import { CommentOutlined, ExclamationCircleOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { evaluationKeys, sessionEvaluationApi } from "./sessionEvaluationApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Text } = Typography;

export default function AdminClassEvaluationsCard({ classId }: { classId: string }) {
  const query = useQuery({
    queryKey: [...evaluationKeys, "admin-summary", classId],
    queryFn: () => sessionEvaluationApi.getClassSummary(classId, "admin"),
    retry: false,
  });

  if (query.isPending) {
    return <Card loading className="rounded-2xl border-gray-100" />;
  }
  if (query.isError) {
    return (
      <Alert
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Không tải được tình hình đánh giá buổi học của lớp.")}
      />
    );
  }

  const summary = query.data?.summary;
  const sessions = query.data?.sessions ?? [];

  return (
    <Card
      className="rounded-2xl shadow-sm border-gray-100"
      title={
        <span className="inline-flex items-center gap-2">
          <CommentOutlined className="text-teal-600" />
          Giám sát đánh giá sau buổi học (Chỉ xem)
        </span>
      }
      extra={
        summary && (
          <div className="flex flex-wrap gap-1.5">
            <Tag color="teal">Tỷ lệ hoàn thành: {summary.completionRate}%</Tag>
            <Tag color="green">Đã công bố: {summary.totalPublished}/{summary.totalEligible}</Tag>
            {summary.totalMissing > 0 && <Tag color="gold">Còn thiếu: {summary.totalMissing}</Tag>}
            {summary.overdueSessionsCount > 0 && (
              <Tag color="red" icon={<ExclamationCircleOutlined />}>
                Quá hạn 24h: {summary.overdueSessionsCount} buổi
              </Tag>
            )}
          </div>
        )
      }
    >
      {sessions.length === 0 ? (
        <Empty description="Lớp chưa có buổi học kết thúc nào cần đánh giá." />
      ) : (
        <div className="space-y-2">
          {sessions.map((s) => (
            <div
              key={s.sessionId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3"
            >
              <div>
                <strong className="text-sm text-slate-900">
                  {s.sessionNumber ? `Buổi ${s.sessionNumber}: ` : ""}
                  {s.title}
                </strong>
                <div>
                  <Text className="text-xs text-slate-500">
                    Kết thúc: {s.endedAt ? dayjs(s.endedAt).format("DD/MM/YYYY HH:mm") : "—"}
                  </Text>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Tag color="green">
                  Đã công bố: {s.evaluatedCount}/{s.eligibleCount}
                </Tag>
                {s.missingCount > 0 && <Tag color="gold">Thiếu: {s.missingCount}</Tag>}
                {s.overdue24h && <Tag color="red">Quá hạn 24 giờ</Tag>}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
