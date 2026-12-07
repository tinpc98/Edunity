import React from "react";
import { Modal, Descriptions, Tag, Alert, Button, Spin, Space } from "antd";
import { CheckOutlined } from "@ant-design/icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  verificationAssignmentService,
  assignmentKeys,
} from "../../../services/verificationAssignment.service";
import {
  VERIFICATION_ASSIGNMENT_STATUS_LABELS,
  VERIFICATION_ASSIGNMENT_STATUS_COLORS,
  formatGradeLevelVN,
} from "../../../types/verificationAssignment";
import dayjs from "dayjs";

const RELATIONSHIP_LABELS: Record<string, string> = {
  FATHER: "Cha",
  MOTHER: "Mẹ",
  GRANDFATHER: "Ông",
  GRANDMOTHER: "Bà",
  SIBLING: "Anh/Chị",
  LEGAL_GUARDIAN: "Người giám hộ hợp pháp",
  OTHER: "Khác",
};

interface AssignmentDetailModalProps {
  open: boolean;
  onClose: () => void;
  assignmentId: string | null;
  onSuccess?: () => void;
}

export const AssignmentDetailModal: React.FC<AssignmentDetailModalProps> = ({
  open,
  onClose,
  assignmentId,
  onSuccess,
}) => {
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: assignmentKeys.verifierDetail(assignmentId || ""),
    queryFn: () => verificationAssignmentService.verifierGetAssignmentDetail(assignmentId!),
    enabled: Boolean(open && assignmentId),
  });

  const receiveMutation = useMutation({
    mutationFn: () => verificationAssignmentService.verifierReceiveAssignment(assignmentId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
      detailQuery.refetch();
      onSuccess?.();
    },
  });

  const data = detailQuery.data;
  const app = data?.application;
  const isUnreceived =
    data?.status === "ASSIGNED_TO_ORGANIZATION" || data?.status === "ASSIGNED_TO_STAFF";

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={<span className="text-slate-800 font-bold text-base">Chi tiết hồ sơ học bổng được phân công</span>}
      width={720}
      footer={
        <Space>
          {isUnreceived && (
            <Button
              type="primary"
              icon={<CheckOutlined />}
              className="bg-teal-600 hover:bg-teal-700"
              loading={receiveMutation.isPending}
              onClick={() => receiveMutation.mutate()}
            >
              Tiếp nhận hồ sơ
            </Button>
          )}
          <Button onClick={onClose}>Đóng</Button>
        </Space>
      }
    >
      {detailQuery.isLoading ? (
        <div className="py-12 text-center">
          <Spin />
        </div>
      ) : detailQuery.isError ? (
        <Alert
          type="error"
          message="Không thể tải chi tiết hồ sơ"
          description={(detailQuery.error as any)?.message || "Bạn không có quyền truy cập hồ sơ này."}
        />
      ) : data ? (
        <div className="space-y-4 py-2">
          {/* Status banner */}
          <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div>
              <span className="text-xs text-slate-500">Mã hồ sơ: </span>
              <span className="font-bold text-slate-800">{app?.applicationCode}</span>
            </div>
            <Tag color={VERIFICATION_ASSIGNMENT_STATUS_COLORS[data.status as keyof typeof VERIFICATION_ASSIGNMENT_STATUS_COLORS] || "default"}>
              {VERIFICATION_ASSIGNMENT_STATUS_LABELS[data.status as keyof typeof VERIFICATION_ASSIGNMENT_STATUS_LABELS] || data.status}
            </Tag>
          </div>

          <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
            <Descriptions.Item label="Chiến dịch" span={2}>
              <span className="font-semibold text-teal-800">{data.campaign?.title}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Họ và tên học sinh">
              <span className="font-medium text-slate-900">{app?.applicantInfo?.fullName || "—"}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Số điện thoại">
              {app?.applicantInfo?.phone || "Chưa có"}
            </Descriptions.Item>
            <Descriptions.Item label="Email">
              {app?.applicantInfo?.email || "Chưa có"}
            </Descriptions.Item>
            <Descriptions.Item label="Địa phương cư trú">
              {app?.applicantInfo?.residenceWardName
                ? `${app.applicantInfo.residenceWardName}, `
                : ""}
              {app?.applicantInfo?.residenceProvinceName || "Chưa xác định"}
            </Descriptions.Item>
            <Descriptions.Item label="Trường đang học">
              {app?.schoolInfo?.schoolName || "—"}
            </Descriptions.Item>
            <Descriptions.Item label="Khối / Lớp">
              {formatGradeLevelVN(app?.schoolInfo?.gradeLevel)}
              {app?.schoolInfo?.className ? ` — Lớp ${app.schoolInfo.className}` : ""}
            </Descriptions.Item>
            {app?.guardianInfo && (
              <>
                <Descriptions.Item label="Người giám hộ">
                  {app.guardianInfo.fullName || "—"} (
                  {RELATIONSHIP_LABELS[app.guardianInfo.relationship] ||
                    app.guardianInfo.relationship ||
                    "Người giám hộ"}
                  )
                </Descriptions.Item>
                <Descriptions.Item label="SĐT giám hộ">
                  {app.guardianInfo.phone || "—"}
                </Descriptions.Item>
              </>
            )}
            <Descriptions.Item label="Nhân sự phụ trách">
              {data.assignedStaff ? (
                <Tag color="cyan">{data.assignedStaff.fullName}</Tag>
              ) : (
                <span className="text-slate-400 italic">Chưa giao nhân sự cụ thể</span>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Hạn xử lý">
              {data.deadlineAt ? (
                <Space size={6}>
                  <span>{dayjs(data.deadlineAt).format("DD/MM/YYYY")}</span>
                  {data.isOverdue && <Tag color="red">Quá hạn</Tag>}
                </Space>
              ) : (
                "Không giới hạn"
              )}
            </Descriptions.Item>
          </Descriptions>

          {/* Statement */}
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
            <div className="text-xs font-semibold text-slate-600">Nguyện vọng & hoàn cảnh tự trình bày:</div>
            <div className="text-sm text-slate-700 italic">
              {app?.statement || "Không có nội dung trình bày thêm."}
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
};
