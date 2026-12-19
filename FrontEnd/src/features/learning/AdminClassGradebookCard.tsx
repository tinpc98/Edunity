import { useState } from "react";
import { Alert, App as AntdApp, Button, Card, Collapse, Empty, Input, InputNumber, Modal, Pagination, Space, Tag } from "antd";
import { DownloadOutlined, TrophyOutlined, UnlockOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { downloadGradebookXlsx, gradebookApi, gradebookKeys } from "./gradebookApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

export default function AdminClassGradebookCard({ classId }: { classId: string }) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [hours, setHours] = useState<number>(48);

  const query = useQuery({
    queryKey: [...gradebookKeys, "admin-class", classId],
    queryFn: () => gradebookApi.getClassGradebook(classId, "admin"),
    retry: false,
  });

  const unlockMutation = useMutation({
    mutationFn: () => gradebookApi.adminUnlockEdit(classId, { reason, expiresInHours: hours }),
    onSuccess: async () => {
      message.success("Đã mở quyền chỉnh sửa điểm tạm thời cho giáo viên.");
      setUnlockOpen(false);
      setReason("");
      await queryClient.invalidateQueries({ queryKey: gradebookKeys });
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể mở quyền chỉnh sửa điểm.")),
  });

  if (query.isPending) return <Card loading className="rounded-2xl border-gray-100" />;
  if (query.isError) {
    return (
      <Alert
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Không tải được tình trạng bảng điểm của lớp.")}
      />
    );
  }

  const data = query.data;
  if (!data) return null;

  return (
    <Card
      className="rounded-2xl shadow-sm border-gray-100"
      title={
        <span className="inline-flex items-center gap-2">
          <TrophyOutlined className="text-teal-600" />
          Giám sát bảng điểm & Tổng kết (Chỉ xem)
        </span>
      }
      extra={
        <Space wrap>
          <Button size="small" icon={<DownloadOutlined />} onClick={() => void downloadGradebookXlsx(classId, "admin")
            .catch((error) => message.error(getFriendlyErrorMessage(error, "Không thể xuất bảng điểm.")))}>
            Xuất Excel
          </Button>
          <Button size="small" icon={<UnlockOutlined />} onClick={() => setUnlockOpen(true)}>
            Mở quyền sửa điểm
          </Button>
        </Space>
      }
    >
      <div className="flex flex-wrap gap-2 text-xs">
        <Tag color="teal">
          Trọng số: Bài tập {data.config.assignmentWeight}% / Kiểm tra {data.config.testWeight}%
        </Tag>
        <Tag color="green">
          Đã tổng kết: {data.summary.finalizedStudents}/{data.summary.totalStudents} học viên
        </Tag>
        <Tag color="blue">Sẵn sàng tổng kết: {data.summary.readyToFinalizeStudents}</Tag>
        {data.summary.needsUpdateStudents > 0 && (
          <Tag color="orange">Cần cập nhật lại: {data.summary.needsUpdateStudents}</Tag>
        )}
        {data.config.editUnlockUntil && dayjs(data.config.editUnlockUntil).isAfter(dayjs()) && (
          <Tag color="purple">
            Đang mở quyền sửa đến: {dayjs(data.config.editUnlockUntil).format("DD/MM/YYYY HH:mm")}
          </Tag>
        )}
      </div>
      <Collapse className="mt-4" items={[{ key: "history", label: "Lịch sử chỉnh sửa điểm", children: <GradeHistoryList classId={classId} /> }]} />

      <Modal
        open={unlockOpen}
        title="Mở quyền chỉnh sửa điểm tạm thời cho giáo viên"
        onCancel={() => setUnlockOpen(false)}
        onOk={() => unlockMutation.mutate()}
        okText="Xác nhận mở quyền"
        cancelText="Hủy"
        confirmLoading={unlockMutation.isPending}
        okButtonProps={{ className: "bg-teal-600" }}
      >
        <div className="space-y-3">
          <Alert
            type="info"
            showIcon
            title="Quản trị viên chỉ mở quyền chỉnh sửa có thời hạn để giáo viên tự điều chỉnh điểm kèm lịch sử; Quản trị viên không trực tiếp sửa điểm."
          />
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Thời hạn mở quyền (giờ, 1–168)</label>
            <InputNumber min={1} max={168} className="w-full" value={hours} onChange={(v) => setHours(Number(v ?? 48))} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do mở quyền (bắt buộc)</label>
            <Input.TextArea
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: Giáo viên đề nghị phúc khảo bài kiểm tra cuối khóa sau thời hạn 7 ngày"
            />
          </div>
        </div>
      </Modal>
    </Card>
  );
}

const actionNames: Record<string, string> = {
  INITIAL_PUBLISH: "Công bố lần đầu", SCORE_UPDATED: "Cập nhật điểm", WEIGHT_CHANGED: "Đổi trọng số",
  FINAL_SUMMARY_ADJUSTED: "Cập nhật tổng kết", PERIODIC_REVIEW_REVISED: "Sửa nhận xét định kỳ", ADMIN_EDIT_UNLOCKED: "Mở quyền sửa điểm",
};

function GradeHistoryList({ classId }: { classId: string }) {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: [...gradebookKeys, "admin-history", classId, page],
    queryFn: () => gradebookApi.getGradeHistory(classId, "admin", page), retry: false });
  if (query.isPending) return <Card loading />;
  if (query.isError) return <Alert type="error" title={getFriendlyErrorMessage(query.error, "Không tải được lịch sử điểm.")} />;
  if (!query.data.items.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có lần chỉnh sửa nào." />;
  return <div className="space-y-3">
    <ul className="m-0 list-none divide-y divide-slate-100 p-0 text-sm">{query.data.items.map((row) => <li key={row.id} className="space-y-1 py-2">
      <div className="flex flex-wrap gap-x-2"><strong>{actionNames[row.action] || "Thay đổi kết quả"}</strong><span>{row.studentName}</span></div>
      <div className="text-xs text-slate-600">{row.actorName || "Tài khoản đã lưu trữ"} · {dayjs(row.createdAt).format("DD/MM/YYYY HH:mm")}</div>
      {row.reason && <p className="m-0 text-sm text-slate-700">{row.reason}</p>}
    </li>)}</ul>
    {query.data.total > 20 && <Pagination current={page} pageSize={20} total={query.data.total} showSizeChanger={false} onChange={setPage} />}
  </div>;
}
