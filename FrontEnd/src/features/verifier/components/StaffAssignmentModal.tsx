import React from "react";
import { Modal, Form, Select, DatePicker, Alert, message } from "antd";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  verificationAssignmentService,
  assignmentKeys,
} from "../../../services/verificationAssignment.service";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../../services/verificationOrganization.service";
import dayjs from "dayjs";

interface StaffAssignmentModalProps {
  open: boolean;
  onClose: () => void;
  selectedAssignmentIds: string[];
  onSuccess?: () => void;
}

export const StaffAssignmentModal: React.FC<StaffAssignmentModalProps> = ({
  open,
  onClose,
  selectedAssignmentIds,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const queryClient = useQueryClient();

  // Load internal members of the active organization (MANAGER access)
  const membersQuery = useQuery({
    queryKey: verificationOrgKeys.verifierMembers(),
    queryFn: () => verificationOrganizationService.getVerifierMembers(),
    enabled: open,
  });

  const assignMutation = useMutation({
    mutationFn: async (values: any) => {
      return verificationAssignmentService.verifierBulkAssignStaff({
        assignmentIds: selectedAssignmentIds,
        staffMembershipId: values.staffMembershipId,
        deadlineAt: values.deadlineAt ? values.deadlineAt.toISOString() : undefined,
      });
    },
    onSuccess: (res) => {
      message.success(`Đã phân công thành công ${res.updatedCount} hồ sơ cho nhân sự!`);
      queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
      form.resetFields();
      onSuccess?.();
      onClose();
    },
    onError: (err: any) => {
      message.error(err?.message || "Phân công nhân sự thất bại");
    },
  });

  const staffMembers = (membersQuery.data?.items || []).filter(
    (m: any) => m.status === "ACTIVE"
  );

  return (
    <Modal
      open={open}
      onCancel={() => {
        form.resetFields();
        onClose();
      }}
      title={<span className="text-slate-800 font-bold text-base">Phân công hồ sơ cho nhân sự nội bộ</span>}
      okText="Xác nhận giao việc"
      cancelText="Hủy"
      okButtonProps={{
        className: "bg-teal-600 hover:bg-teal-700",
        loading: assignMutation.isPending,
      }}
      onOk={() => void form.validateFields().then((vals) => assignMutation.mutate(vals))}
    >
      <div className="space-y-4 py-2">
        <Alert
          type="info"
          showIcon
          message={`Số lượng hồ sơ đã chọn: ${selectedAssignmentIds.length} hồ sơ`}
          description="Nhân sự được phân công sẽ có quyền xem và tiếp nhận xử lý các hồ sơ này trên cổng làm việc của họ."
        />

        <Form form={form} layout="vertical">
          <Form.Item
            name="staffMembershipId"
            label={<span className="font-semibold text-slate-700">Chọn nhân sự phụ trách</span>}
            rules={[{ required: true, message: "Vui lòng chọn nhân sự" }]}
          >
            <Select
              placeholder="Chọn cán bộ/nhân sự thuộc đơn vị"
              loading={membersQuery.isLoading}
              showSearch
              filterOption={(input, option) =>
                (option?.label as string)?.toLowerCase().includes(input.toLowerCase())
              }
              options={staffMembers.map((m: any) => {
                const name =
                  m.fullName ||
                  m.user?.verifierProfile?.fullName ||
                  m.user?.name ||
                  m.email ||
                  m.user?.email ||
                  "Nhân sự";
                const email = m.email || m.user?.email || "";
                const role = m.memberRole === "MANAGER" ? "Trưởng nhóm" : "Chuyên viên";
                return {
                  value: m.id || m._id,
                  label: `${name} (${role})${email ? ` — ${email}` : ""}`,
                };
              })}
            />
          </Form.Item>

          <Form.Item
            name="deadlineAt"
            label={<span className="font-semibold text-slate-700">Hạn hoàn thành xử lý (Tùy chọn)</span>}
          >
            <DatePicker
              style={{ width: "100%" }}
              placeholder="Chọn ngày hết hạn xử lý"
              disabledDate={(current) => current && current < dayjs().startOf("day")}
            />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
};
