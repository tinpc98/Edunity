import { Alert, Card, Empty, Spin, Tag } from "antd";
import { FileTextOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  ASSIGNMENT_STATUS_META,
  assignmentApi,
  assignmentKeys,
  type AssignmentStatus,
} from "./assignmentApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { AttachmentList } from "../../components/common/DocumentPreviewModal";

export default function AdminClassAssignmentsCard({ classId }: { classId: string }) {
  const query = useQuery({
    queryKey: [...assignmentKeys, "admin", classId],
    queryFn: () => assignmentApi.adminListClassAssignments(classId, { pageSize: 20 }),
  });

  return (
    <Card
      className="rounded-2xl border border-slate-200/80 shadow-2xs"
      title={
        <span className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
          <FileTextOutlined className="text-teal-600" />
          Giám sát bài tập lớp học (Chỉ đọc)
        </span>
      }
    >
      {query.isPending ? (
        <div className="py-4 text-center">
          <Spin size="small" />
        </div>
      ) : query.isError ? (
        <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được danh sách bài tập.")} />
      ) : (
        <div className="space-y-3">
          {query.data?.summary && (
            <div className="flex flex-wrap gap-2">
              <Tag color="blue">Tổng bài tập: {query.data.summary.totalAssignments}</Tag>
              <Tag color="green">Đang công bố: {query.data.summary.publishedAssignments}</Tag>
              <Tag color="default">Nháp: {query.data.summary.draftAssignments}</Tag>
              <Tag color="cyan">Học viên ghi danh: {query.data.summary.enrolledStudents}</Tag>
            </div>
          )}
          {(query.data?.items ?? []).length === 0 ? (
            <Empty description="Giáo viên chưa tạo bài tập nào trong lớp này." />
          ) : (
            <div className="space-y-2">
              {query.data!.items.map((item) => {
                const statusMeta = ASSIGNMENT_STATUS_META[item.status as AssignmentStatus] || {
                  label: item.status,
                  color: "default",
                };
                return (
                  <div key={item.id} className="space-y-2 rounded-xl border border-slate-100 p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-900 mr-2">{item.title}</span>
                        <Tag color={statusMeta.color}>{statusMeta.label}</Tag>
                        <span className="text-slate-500">Hạn nộp: {dayjs(item.dueAt).format("DD/MM/YYYY HH:mm")}</span>
                      </div>
                      {item.stats && (
                        <div className="flex flex-wrap gap-1.5">
                          <Tag color="blue">Đã nộp: {item.stats.submittedCount}/{item.stats.totalStudents}</Tag>
                          <Tag color="green">Đã trả bài: {item.stats.publishedCount}</Tag>
                        </div>
                      )}
                    </div>
                    {item.attachments && item.attachments.length > 0 && (
                      <AttachmentList files={item.attachments} labelPrefix="Đề bài: " compact onAccessError={() => void query.refetch()} />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
