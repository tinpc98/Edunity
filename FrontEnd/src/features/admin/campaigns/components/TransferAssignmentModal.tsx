import React from "react";
import { Modal, Form, Select, Input, Alert, message } from "antd";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { verificationAssignmentService, assignmentKeys } from "../../../../services/verificationAssignment.service";
import { verificationOrganizationService } from "../../../../services/verificationOrganization.service";
import type { VerificationAssignmentItem } from "../../../../types/verificationAssignment";

interface TransferAssignmentModalProps {
  open: boolean;
  onClose: () => void;
  assignment: VerificationAssignmentItem | null;
  onSuccess?: () => void;
}

export const TransferAssignmentModal: React.FC<TransferAssignmentModalProps> = ({
  open,
  onClose,
  assignment,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const queryClient = useQueryClient();

  const orgsQuery = useQuery({
    queryKey: ["verificationOrganizations", "activeEligible"],
    queryFn: () => verificationOrganizationService.listOrganizations({ status: "ACTIVE", limit: 100 }),
    enabled: open,
  });

  const transferMutation = useMutation({
    mutationFn: async (values: any) => {
      if (!assignment) throw new Error("No assignment selected");
      return verificationAssignmentService.transferAssignment(assignment._id, {
        newOrganizationId: values.newOrganizationId,
        transferReason: values.transferReason,
      });
    },
    onSuccess: () => {
      message.success("Điều chuyển hồ sơ sang đơn vị mới thành công!");
      queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
      form.resetFields();
      onSuccess?.();
      onClose();
    },
    onError: (err: any) => {
      message.error(err?.message || "Điều chuyển hồ sơ thất bại");
    },
  });

  const organizations = (orgsQuery.data?.items || []).filter(
    (o) => String(o._id) !== String((assignment as any)?.organizationId?._id || (assignment as any)?.organizationId)
  );

  return (
    <Modal
      open={open}
      onCancel={() => {
        form.resetFields();
        onClose();
      }}
      title={<span className="text-slate-800 font-bold text-base">Điều chuyển hồ sơ sang đơn vị khác</span>}
      okText="Xác nhận điều chuyển"
      cancelText="Hủy"
      okButtonProps={{
        className: "bg-teal-600 hover:bg-teal-700",
        loading: transferMutation.isPending,
      }}
      onOk={() => void form.validateFields().then((vals) => transferMutation.mutate(vals))}
    >
      <div className="space-y-4 py-2">
        <Alert
          type="warning"
          showIcon
          message="Lưu ý quyền truy cập"
          description="Đơn vị xác minh và nhân sự hiện tại sẽ lập tức bị thu hồi quyền truy cập đối với hồ sơ này. Toàn bộ lịch sử phân công vẫn được lưu lại."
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
            name="newOrganizationId"
            label={<span className="font-semibold text-slate-700">Đơn vị tiếp nhận mới</span>}
            rules={[{ required: true, message: "Vui lòng chọn đơn vị mới" }]}
          >
            <Select
              placeholder="Chọn đối tác xác minh mới"
              loading={orgsQuery.isLoading}
              showSearch
              filterOption={(input, option) =>
                (option?.label as string)?.toLowerCase().includes(input.toLowerCase())
              }
              options={organizations.map((org) => ({
                value: org._id,
                label: `${org.name} (${org.code})`,
              }))}
            />
          </Form.Item>

          <Form.Item
            name="transferReason"
            label={<span className="font-semibold text-slate-700">Lý do điều chuyển</span>}
            rules={[
              { required: true, message: "Vui lòng nhập lý do điều chuyển" },
              { min: 5, message: "Lý do phải có ít nhất 5 ký tự" },
            ]}
          >
            <Input.TextArea
              rows={3}
              placeholder="Ghi rõ lý do điều chuyển (ví dụ: đơn vị cũ quá tải, sai địa bàn, đơn vị cũ tạm đình chỉ...)"
            />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
};
