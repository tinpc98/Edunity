import { useState } from "react";
import { Alert, Button, Card, Empty, Segmented, Spin, Tag, Typography } from "antd";
import { ClockCircleOutlined, FileTextOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import dayjs from "dayjs";
import {
  DISPLAY_STATE_COLOR,
  assignmentApi,
  assignmentKeys,
} from "./assignmentApi";
import { StudentAssignmentModal } from "./StudentAssignmentsPanel";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Title, Text } = Typography;

export default function StudentAssignmentsPage() {
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const selectedId = openedId || params.get("assignmentId");
  const closeAssignment = () => {
    setOpenedId(null);
    if (params.has("assignmentId")) setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("assignmentId");
      return next;
    }, { replace: true });
  };

  const query = useQuery({
    queryKey: [...assignmentKeys, "student", "all", statusFilter],
    queryFn: () => assignmentApi.listStudentAssignments({ statusFilter, pageSize: 50 }),
  });

  const summary = query.data?.summary;
  const items = query.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title level={2} className="!mb-1 !text-slate-900">
            Bài tập của tôi
          </Title>
          <Text className="text-slate-500">
            Tổng hợp bài tập cần hoàn thành, bài đang chờ chấm và kết quả đã trả từ các lớp bạn đang tham gia.
          </Text>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card size="small" className="rounded-2xl border-slate-200/80">
            <div className="text-xs text-slate-500">Cần hoàn thành</div>
            <div className="text-2xl font-bold text-teal-700">{summary.todo}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-slate-200/80">
            <div className="text-xs text-slate-500">Quá hạn chưa nộp</div>
            <div className="text-2xl font-bold text-rose-600">{summary.overdue}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-slate-200/80">
            <div className="text-xs text-slate-500">Đang chờ chấm</div>
            <div className="text-2xl font-bold text-blue-600">{summary.pendingGrade}</div>
          </Card>
          <Card size="small" className="rounded-2xl border-slate-200/80">
            <div className="text-xs text-slate-500">Đã trả bài</div>
            <div className="text-2xl font-bold text-emerald-600">{summary.published}</div>
          </Card>
        </div>
      )}

      <Segmented
        value={statusFilter}
        onChange={(v) => setStatusFilter(String(v))}
        options={[
          { label: "Tất cả", value: "ALL" },
          { label: "Cần làm", value: "TODO" },
          { label: "Quá hạn", value: "OVERDUE" },
          { label: "Chờ chấm", value: "PENDING_GRADE" },
          { label: "Đã trả bài", value: "PUBLISHED" },
        ]}
      />

      {query.isPending ? (
        <div className="py-12 text-center">
          <Spin />
        </div>
      ) : query.isError ? (
        <Alert
          type="error"
          showIcon
          title={getFriendlyErrorMessage(query.error, "Không tải được danh sách bài tập.")}
        />
      ) : items.length === 0 ? (
        <Card className="rounded-2xl border-slate-100">
          <Empty description="Không có bài tập nào trong mục này." />
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map(({ assignment, myDisplayState, myScoreIfPublished }) => (
            <Card key={assignment.id} className="rounded-2xl border border-slate-200/80 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileTextOutlined className="text-teal-600" />
                    <span className="font-semibold text-slate-900">{assignment.title}</span>
                    <Tag color={DISPLAY_STATE_COLOR[myDisplayState.code]}>{myDisplayState.label}</Tag>
                    {myScoreIfPublished !== null && (
                      <Tag color="green">
                        Điểm: {myScoreIfPublished}/{assignment.maxScore}
                      </Tag>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    {assignment.className && <span>Lớp: <strong>{assignment.className}</strong></span>}
                    <span className="inline-flex items-center gap-1">
                      <ClockCircleOutlined /> Hạn nộp: <strong>{dayjs(assignment.dueAt).format("DD/MM/YYYY HH:mm")}</strong>
                    </span>
                    <span>Điểm tối đa: {assignment.maxScore}</span>
                  </div>
                </div>
                <Button
                  type="primary"
                  className="bg-teal-600 border-none rounded-xl"
                  onClick={() => setOpenedId(assignment.id)}
                >
                  {myDisplayState.code === "PUBLISHED" ? "Xem kết quả" : "Làm / Nộp bài"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {selectedId && <StudentAssignmentModal assignmentId={selectedId} onClose={closeAssignment} />}
    </div>
  );
}
