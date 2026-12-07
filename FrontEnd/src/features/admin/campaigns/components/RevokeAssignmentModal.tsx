import React from "react";
import { Modal, Form, Input, Alert, message } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { verificationAssignmentService, assignmentKeys } from "../../../../services/verificationAssignment.service";
import type { VerificationAssignmentItem } from "../../../../types/verificationAssignment";

interface RevokeAssignmentModalProps {
  open: boolean;
  onClose: () => void;
  assignment: VerificationAssignmentItem | null;
  onSuccess?: () => void;
}

export const RevokeAssignmentModal: React.FC<RevokeAssignmentModalProps> = ({
  open,
  onClose,
  assignment,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const queryClient = useQueryClient();

  const revokeMutation = useMutation({
    mutationFn: async (values: any) => {
      if (!assignment) throw new Error("No assignment selected");
      return verificationAssignmentService.revokeAssignment(assignment._id, {
        revocationReason: values.revocationReason,
      });
    },
    onSuccess: () => {
      message.success("Thu hồi phân công hồ sơ thành công! Hồ sơ đã quay lại danh sách chưa phân công.");
      queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
      form.resetFields();
      onSuccess?.();
      onClose();
    },
    onError: (err: any) => {
      message.error(err?.message || "Thu hồi phân công thất bại");
    },
  });

  return (
    <Modal
      open={open}
      onCancel={() => {
        form.resetFields();
        onClose();
      }}
      title={<span className="text-rose-600 font-bold text-base">Thu hồi phân công hồ sơ</span>}
      okText="Xác nhận thu hồi"
      cancelText="Hủy"
      okButtonProps={{
        danger: true,
        loading: revokeMutation.isPending,
      }}
      onOk={() => void form.validateFields().then((vals) => revokeMutation.mutate(vals))}
    >
      <div className="space-y-4 py-2">
        <Alert
          type="error"
          showIcon
          message="Cảnh báo thu hồi"
          description="Đơn vị hiện tại sẽ bị tước quyền truy cập đối với hồ sơ này. Hồ sơ sẽ quay lại hàng đợi chờ phân công của chiến dịch."
        />

        {assignment && (
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
            <div>Mã hồ sơ: <strong>{assignment.applicationCode}</strong></div>
            <div>Học sinh: <strong>{assignment.studentName}</strong></div>
            <div>Địa phương: <strong>{assignment.residenceWardName}, {assignment.residenceProvinceName}</strong></div>
          </div>
        )}

        <Form form={form} layout="vertical">
          <Form.Item
            name="revocationReason"
            label={<span className="font-semibold text-slate-700">Lý do thu hồi</span>}
            rules={[
              { required: true, message: "Vui lòng nhập lý do thu hồi phân công" },
              { min: 5, message: "Lý do phải có ít nhất 5 ký tự" },
            ]}
          >
            <Input.TextArea
              rows={3}
              placeholder="Nhập lý do thu hồi phân công để lưu lịch sử kiểm toán..."
            />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
};
