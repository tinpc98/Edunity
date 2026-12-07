import { useState } from "react";
import { Alert, App as AntdApp, Button, Form, Input, Modal, Select, Space, Table } from "antd";
import { AuditOutlined, EyeOutlined, ReloadOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FetchError } from "../../../api/apiClient";
import { sessionKeys, sessionService } from "../../../services/session.service";
import {
  ATTENDANCE_CORRECTION_OPTIONS,
  ATTENDANCE_CORRECTION_STATUS_LABELS,
  ATTENDANCE_STATUS_LABELS,
} from "../../../types/session";
import type {
  AdminAttendanceCorrection,
  AttendanceCorrectionStatus,
  AttendanceReviewDecision,
  CorrectableAttendanceStatus,
} from "../../../types/session";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import AdminPageHero from "../../../components/admin/AdminPageHero";
import { AdminFilterBar, AdminFilterField, AdminTableCard } from "../../../components/admin/AdminFilterBar";
import AdminStatusBadge from "../../../components/admin/AdminStatusBadge";

type ReviewValues = {
  decision: AttendanceReviewDecision;
  attendanceStatus?: CorrectableAttendanceStatus;
  reviewNote: string;
};

const statusOptions = (Object.keys(ATTENDANCE_CORRECTION_STATUS_LABELS) as AttendanceCorrectionStatus[])
  .map((value) => ({ value, label: ATTENDANCE_CORRECTION_STATUS_LABELS[value] }));

export default function AdminAttendanceCorrectionsPage() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AttendanceCorrectionStatus>("PENDING");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminAttendanceCorrection | null>(null);
  const [form] = Form.useForm<ReviewValues>();
  const decision = Form.useWatch("decision", form);
  const requests = useQuery({
    queryKey: [...sessionKeys.corrections(), status, page],
    queryFn: () => sessionService.listAttendanceCorrections(status, page),
  });
  const review = useMutation({
    mutationFn: (values: ReviewValues) => sessionService.reviewAttendanceCorrection(
      selected!._id, selected!.correctionRequest._id, values
    ),
    onSuccess: async () => {
      setSelected(null);
      message.success("Đã xử lý yêu cầu điểm danh.");
      await queryClient.invalidateQueries({ queryKey: sessionKeys.corrections() });
    },
  });

  const error = review.error instanceof FetchError && review.error.code === "ATTENDANCE_EVIDENCE_INSUFFICIENT"
    ? "Nhật ký LiveKit chưa đủ để tính lại. Hãy đối chiếu lý do và chọn duyệt thủ công hoặc từ chối."
    : getFriendlyErrorMessage(review.error, "Không thể xử lý yêu cầu. Hãy tải lại danh sách và thử lại.");

  const getAttendanceBadgeType = (st?: string) => {
    if (st === "PRESENT") return "success";
    if (st === "ABSENT") return "error";
    if (st === "LATE") return "warning";
    return "neutral";
  };

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<AuditOutlined />}
        title="Điều chỉnh điểm danh"
        crumb="Điều chỉnh điểm danh"
        description="Xem xét và phê duyệt các yêu cầu điều chỉnh trạng thái điểm danh buổi học từ giáo viên."
        extra={
          <Button
            icon={<ReloadOutlined spin={requests.isFetching} />}
            onClick={() => requests.refetch()}
            loading={requests.isFetching}
            className="rounded-xl"
          >
            Làm mới
          </Button>
        }
      />

      {requests.isError && (
        <Alert
          type="error"
          showIcon
          title="Không thể tải yêu cầu điểm danh."
          action={
            <Button size="small" onClick={() => requests.refetch()}>
              Thử lại
            </Button>
          }
          className="rounded-xl"
        />
      )}

      <AdminTableCard>
        <AdminFilterBar
          title="Bộ lọc yêu cầu điểm danh"
          gridClassName="grid-cols-1 sm:grid-cols-[240px_auto]"
          hasFilter={status !== "PENDING"}
          onReset={() => {
            setStatus("PENDING");
            setPage(1);
          }}
          summary={
            requests.data ? (
              <>
                Tổng số{" "}
                <span className="font-semibold text-[#0F766E]">
                  {requests.data.total ?? 0}
                </span>{" "}
                yêu cầu
              </>
            ) : null
          }
        >
          <AdminFilterField label="Trạng thái">
            <Select
              id="attendance-correction-status"
              className="w-full"
              value={status}
              options={statusOptions}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
            />
          </AdminFilterField>
        </AdminFilterBar>

        <div className="overflow-x-auto">
          <Table<AdminAttendanceCorrection>
            rowKey="_id"
            dataSource={requests.data?.items ?? []}
            loading={requests.isPending}
            pagination={{
              current: page,
              pageSize: requests.data?.pageSize ?? 20,
              total: requests.data?.total ?? 0,
              onChange: setPage,
              showSizeChanger: false,
              showTotal: (tot) => `Tổng cộng ${tot} yêu cầu`,
              className: "px-5 pb-4",
            }}
            scroll={{ x: 820 }}
            locale={{ emptyText: "Chưa có yêu cầu ở trạng thái này." }}
            columns={[
              {
                title: "Buổi học",
                key: "session",
                render: (_, item) => (
                  <div className="space-y-0.5">
                    <div className="font-semibold text-[#163B40] text-sm">
                      {item.sessionId?.title || "Buổi học"}
                    </div>
                    {item.classId?.className && (
                      <div className="text-xs text-[#64748B]">{item.classId.className}</div>
                    )}
                  </div>
                ),
              },
              {
                title: "Học viên",
                key: "student",
                render: (_, item) => (
                  <span className="font-medium text-[#163B40]">
                    {item.studentId?.studentProfile?.fullName || "Học viên"}
                  </span>
                ),
              },
              {
                title: "Kết quả hiện tại",
                key: "status",
                render: (_, item) => (
                  <AdminStatusBadge
                    label={ATTENDANCE_STATUS_LABELS[item.attendanceStatus]}
                    type={getAttendanceBadgeType(item.attendanceStatus)}
                  />
                ),
              },
              {
                title: "Đề xuất",
                key: "proposed",
                render: (_, item) => (
                  <AdminStatusBadge
                    label={ATTENDANCE_STATUS_LABELS[item.correctionRequest.requestedStatus]}
                    type="teal"
                  />
                ),
              },
              {
                title: "Thao tác",
                key: "action",
                align: "right",
                width: 150,
                render: (_, item) => (
                  <button
                    type="button"
                    onClick={() => {
                      review.reset();
                      setSelected(item);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0F766E] bg-[#E5F5F1] hover:bg-[#0D9488] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <EyeOutlined className="text-[11px]" />
                    <span>
                      {item.correctionRequest.status === "PENDING" ? "Xem và duyệt" : "Xem kết quả"}
                    </span>
                  </button>
                ),
              },
            ]}
          />
        </div>
      </AdminTableCard>

      <Modal
        open={Boolean(selected)}
        destroyOnHidden
        footer={null}
        title={
          <div className="flex items-center gap-2 text-[#163B40] font-bold text-base">
            <AuditOutlined className="text-[#0F766E]" />
            <span>Yêu cầu điều chỉnh điểm danh</span>
          </div>
        }
        onCancel={() => !review.isPending && setSelected(null)}
        width={600}
      >
        {selected && (
          <div className="space-y-4 pt-2">
            <div className="p-3.5 rounded-xl bg-[#F5FAF9] border border-[#D6E5E2] space-y-2">
              <div className="font-semibold text-sm text-[#163B40]">
                Giáo viên đề xuất:{" "}
                {selected.correctionRequest.requestedBy?.teacherProfile?.fullName || "Giáo viên"}
              </div>
              <div className="text-xs text-[#64748B] whitespace-pre-wrap break-words leading-relaxed">
                {selected.correctionRequest.reason}
              </div>
              <Space wrap className="pt-1">
                {selected.sessionId?.isDemo && (
                  <AdminStatusBadge label="Lớp thử nghiệm" type="info" />
                )}
                <AdminStatusBadge
                  label={`Đang ghi nhận: ${ATTENDANCE_STATUS_LABELS[selected.attendanceStatus]}`}
                  type={getAttendanceBadgeType(selected.attendanceStatus)}
                />
                <AdminStatusBadge
                  label={`Đề xuất: ${ATTENDANCE_STATUS_LABELS[selected.correctionRequest.requestedStatus]}`}
                  type="teal"
                />
                {selected.attendancePercentage != null && (
                  <AdminStatusBadge
                    label={`Thời lượng tham gia: ${selected.attendancePercentage}%`}
                    type="info"
                  />
                )}
                {selected.presenceChecks && (
                  <AdminStatusBadge
                    label={`Xác nhận hiện diện: ${selected.presenceChecks.confirmed}/${selected.presenceChecks.requested}`}
                    type="neutral"
                  />
                )}
              </Space>
              {selected.presenceChecks?.lastConfirmedAt && (
                <div className="text-xs text-[#64748B] pt-1">
                  Xác nhận hiện diện lần cuối lúc{" "}
                  <span className="font-medium text-[#163B40]">
                    {new Date(selected.presenceChecks.lastConfirmedAt).toLocaleString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                    })}
                  </span>
                </div>
              )}
            </div>
            {selected.earlyEndReviewRequired && (
              <Alert
                type="warning"
                showIcon
                className="rounded-xl text-xs"
                title="Học sinh có mặt khi buổi kết thúc sớm"
              />
            )}
            {(selected.correctionHistory ?? []).length > 0 && (
              <details>
                <summary className="cursor-pointer font-medium">Lịch sử xử lý</summary>
                <ul className="mt-2 space-y-2">
                  {selected.correctionHistory?.map((entry) => (
                    <li key={entry._id}>
                      <strong>{ATTENDANCE_CORRECTION_STATUS_LABELS[entry.status]}</strong>
                      {entry.before && entry.after && ` · ${ATTENDANCE_STATUS_LABELS[entry.before.status]} → ${ATTENDANCE_STATUS_LABELS[entry.after.status]}`}
                      {entry.reviewNote && <div className="whitespace-pre-wrap break-words">{entry.reviewNote}</div>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {selected.correctionRequest.status === "PENDING" && (
              <Form<ReviewValues> form={form} layout="vertical" preserve={false} onFinish={(values) => review.mutate(values)}>
                {review.isError && <Alert className="mb-4" type="error" showIcon title={error} />}
                <Form.Item name="decision" label="Quyết định" rules={[{ required: true, message: "Chọn cách xử lý." }]}>
                  <Select options={[
                    { value: "LIVEKIT", label: "Tính lại theo nhật ký LiveKit và duyệt", disabled: selected.earlyEndReviewRequired },
                    { value: "MANUAL", label: "Duyệt thủ công" },
                    { value: "REJECT", label: "Từ chối yêu cầu" },
                  ]} />
                </Form.Item>
                {decision === "MANUAL" && (
                  <Form.Item name="attendanceStatus" label="Kết quả điểm danh" initialValue={selected.correctionRequest.requestedStatus}
                    rules={[{ required: true, message: "Chọn kết quả điểm danh." }]}>
                    <Select options={ATTENDANCE_CORRECTION_OPTIONS} />
                  </Form.Item>
                )}
                <Form.Item name="reviewNote" label="Lý do xử lý" rules={[{ required: true, whitespace: true, max: 1000, message: "Nhập lý do xử lý." }]}>
                  <Input.TextArea rows={3} maxLength={1000} />
                </Form.Item>
                <Button type="primary" htmlType="submit" loading={review.isPending}>Xác nhận</Button>
              </Form>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
