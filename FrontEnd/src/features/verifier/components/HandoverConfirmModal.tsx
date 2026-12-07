import { Alert, Checkbox, Form, Input, Modal, Table } from "antd";
import { AdminStatusBadge } from "../../../components/admin";
import type { VerificationAssignmentItem } from "../../../types/verificationAssignment";
import { CONCLUSION_BADGE_MAP } from "../utils/verifierLabels";

const { TextArea } = Input;

export interface HandoverTargetItem {
  assignment: VerificationAssignmentItem;
  reportId: string;
}

interface HandoverConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  targets: HandoverTargetItem[];
  skippedCount?: number;
  loading?: boolean;
  onConfirm: (submissionNote?: string) => void;
}

export default function HandoverConfirmModal({
  open,
  onCancel,
  targets,
  skippedCount = 0,
  loading = false,
  onConfirm,
}: HandoverConfirmModalProps) {
  const [form] = Form.useForm();

  return (
    <Modal
      title="Xác nhận bàn giao kết quả về Edunity"
      open={open}
      onCancel={() => {
        form.resetFields();
        onCancel();
      }}
      onOk={() => void form.validateFields().then((vals) => onConfirm(vals.submissionNote))}
      confirmLoading={loading}
      width={720}
      okText={`Gửi về Edunity (${targets.length} hồ sơ)`}
      cancelText="Hủy"
      okButtonProps={{ className: "rounded-xl font-semibold" }}
      cancelButtonProps={{ className: "rounded-xl" }}
    >
      <div className="space-y-4 py-1">
        <Alert
          type="info"
          showIcon
          className="text-xs rounded-xl"
          title={`Hệ thống sẽ chốt danh sách và gửi ${targets.length} hồ sơ đã hoàn tất thẩm định về Edunity.`}
          description={
            skippedCount > 0
              ? `Lưu ý: Có ${skippedCount} hồ sơ đã chọn chưa phê duyệt hoàn tất hoặc đã gửi trước đó nên sẽ không nằm trong đợt bàn giao này.`
              : "Sau khi gửi, hồ sơ sẽ chuyển sang trạng thái Đã gửi Edunity và chỉ mở chỉnh sửa nếu Edunity yêu cầu điều chỉnh."
          }
        />

        <Table
          size="small"
          scroll={{ x: 640 }}
          pagination={targets.length > 5 ? { pageSize: 5 } : false}
          dataSource={targets}
          rowKey={(item) => item.assignment._id}
          columns={[
            {
              title: "Mã hồ sơ",
              key: "code",
              render: (_, item) => (
                <span className="font-mono text-xs font-bold text-[#0F766E]">
                  {item.assignment.applicationCode || "—"}
                </span>
              ),
            },
            {
              title: "Học sinh",
              key: "student",
              render: (_, item) => (
                <span className="font-medium text-[#163B40] text-xs">
                  {item.assignment.studentName}
                </span>
              ),
            },
            {
              title: "Chiến dịch",
              key: "campaign",
              render: (_, item) => (
                <span className="text-xs text-[#64748B]">
                  {item.assignment.campaignTitle || "—"}
                </span>
              ),
            },
            {
              title: "Kết luận",
              key: "conclusion",
              render: (_, item) => {
                const c = item.assignment.approvedConclusion || item.assignment.proposedConclusion;
                const badge = c ? CONCLUSION_BADGE_MAP[c] : null;
                return badge ? (
                  <AdminStatusBadge label={badge.label} type={badge.type} />
                ) : (
                  <AdminStatusBadge label="Chưa rõ" type="neutral" />
                );
              },
            },
            {
              title: "Điểm",
              key: "score",
              align: "right",
              render: (_, item) => (
                <span className="font-bold text-[#0F766E] text-xs">
                  {item.assignment.approvedPriorityScore ?? 0} đ
                </span>
              ),
            },
          ]}
        />

        <Form form={form} layout="vertical">
          <Form.Item
            name="isConfirmed"
            valuePropName="checked"
            rules={[
              {
                validator: (_, value) =>
                  value
                    ? Promise.resolve()
                    : Promise.reject(new Error("Vui lòng tích xác nhận trách nhiệm đơn vị")),
              },
            ]}
          >
            <Checkbox className="text-xs">
              Tôi xác nhận kết quả đã được kiểm tra trung thực theo quy chế chiến dịch và chịu trách nhiệm đối với nội dung bàn giao.
            </Checkbox>
          </Form.Item>
          <Form.Item name="submissionNote" label="Ghi chú gửi kèm Edunity (không bắt buộc)">
            <TextArea rows={2} placeholder="Nhập ghi chú bàn giao (nếu có)..." />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
}
