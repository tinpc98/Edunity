import { Alert, Card, Empty, Tag, Typography } from "antd";
import { FormOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  ASSESSMENT_STATUS_COLORS,
  ASSESSMENT_STATUS_LABELS,
  ASSESSMENT_TYPE_LABELS,
  assessmentApi,
  assessmentKeys,
} from "./assessmentApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Text } = Typography;

export default function AdminClassAssessmentsCard({ classId }: { classId: string }) {
  const query = useQuery({
    queryKey: [...assessmentKeys, "admin-class", classId],
    queryFn: () => assessmentApi.listClassAssessments(classId, { pageSize: 20 }, "admin"),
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
        title={getFriendlyErrorMessage(query.error, "Không tải được tình hình kiểm tra của lớp.")}
      />
    );
  }

  const items = query.data?.items ?? [];
  const summary = query.data?.summary;

  return (
    <Card
      className="rounded-2xl shadow-sm border-gray-100"
      title={
        <span className="inline-flex items-center gap-2">
          <FormOutlined className="text-teal-600" />
          Giám sát bài kiểm tra trực tuyến (Chỉ xem)
        </span>
      }
      extra={
        summary && (
          <div className="flex flex-wrap gap-1.5">
            <Tag color="teal">Tổng đề: {summary.totalAssessments}</Tag>
            <Tag color="green">Đã công bố: {summary.publishedAssessments}</Tag>
            <Tag>Nháp: {summary.draftAssessments}</Tag>
          </div>
        )
      }
    >
      {items.length === 0 ? (
        <Empty description="Lớp chưa có bài kiểm tra nào." />
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm text-slate-900">{item.title}</strong>
                  <Tag color={ASSESSMENT_STATUS_COLORS[item.status]}>
                    {ASSESSMENT_STATUS_LABELS[item.status]}
                  </Tag>
                  <Tag color="cyan">{ASSESSMENT_TYPE_LABELS[item.assessmentType] || "Kiểm tra"}</Tag>
                  <Tag>{item.questionCount} câu · {item.totalPoints}đ</Tag>
                </div>
                <Text className="text-xs text-slate-500">
                  Mở: {dayjs(item.openAt).format("DD/MM/YYYY HH:mm")} · Đóng: {dayjs(item.closeAt).format("DD/MM/YYYY HH:mm")}
                </Text>
              </div>
              {item.stats && (
                <div className="flex flex-wrap gap-1.5">
                  <Tag color="blue">
                    Đã làm: {item.stats.attemptedStudents}/{item.stats.totalStudents}
                  </Tag>
                  <Tag color="orange">Chờ chấm: {item.stats.pendingManualCount}</Tag>
                  <Tag color="green">Đã công bố: {item.stats.publishedCount}</Tag>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
