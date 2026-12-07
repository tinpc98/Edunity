import React, { useEffect, useState } from "react";
import { Modal, Form, Select, DatePicker, Button, Table, Alert, Tag, Space, message } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { verificationAssignmentService, assignmentKeys } from "../../../../services/verificationAssignment.service";
import { scholarshipApplicationKeys } from "../../../../services/scholarshipApplication.service";
import CreateVerificationOrganizationModal from "../../verificationOrganizations/CreateVerificationOrganizationModal";
import type { BulkAssignmentPreview, BulkAssignmentResult } from "../../../../types/verificationAssignment";
import dayjs from "dayjs";

interface BulkAssignmentModalProps {
  open: boolean;
  onClose: () => void;
  campaignId: string;
  selectedApplicationIds: string[];
  initialProvinceCode?: string;
  initialProvinceName?: string;
  initialWardCode?: string;
  initialWardName?: string;
  initialSchoolName?: string;
  locationContextText?: string;
  onSuccess?: () => void;
}

export const BulkAssignmentModal: React.FC<BulkAssignmentModalProps> = ({
  open,
  onClose,
  campaignId,
  selectedApplicationIds,
  initialProvinceCode,
  initialProvinceName,
  initialWardCode,
  initialWardName,
  initialSchoolName,
  locationContextText,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const queryClient = useQueryClient();
  const [previewData, setPreviewData] = useState<BulkAssignmentPreview | null>(null);
  const [resultData, setResultData] = useState<BulkAssignmentResult | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);

  // Load ONLY eligible (ACTIVE, qualificationVerified, active MANAGER) & scope-matching organizations
  const suggestionsQuery = useQuery({
    queryKey: assignmentKeys.suggestions(campaignId, {
      applicationIds: selectedApplicationIds,
      provinceCode: initialProvinceCode,
      wardCode: initialWardCode,
    }),
    queryFn: () =>
      verificationAssignmentService.getAssignmentSuggestions(campaignId, {
        applicationIds: selectedApplicationIds,
        provinceCode: initialProvinceCode,
        wardCode: initialWardCode,
      }),
    enabled: open && selectedApplicationIds.length > 0,
  });

  const eligibleMatches = suggestionsQuery.data?.matches || [];
  const ineligibleReasons = suggestionsQuery.data?.ineligibleReasons || [];
  const hasEligibleMatches = eligibleMatches.length > 0;

  // FIX 06: Auto-select when there is exactly 1 eligible matching organization
  useEffect(() => {
    if (!open || suggestionsQuery.isLoading) return;
    if (eligibleMatches.length === 1) {
      const onlyOrgId = String(eligibleMatches[0].id);
      if (!form.getFieldValue("organizationId")) {
        form.setFieldValue("organizationId", onlyOrgId);
      }
    }
  }, [open, suggestionsQuery.isLoading, eligibleMatches, form]);

  const handlePreview = async () => {
    try {
      const values = await form.validateFields();
      setIsPreviewing(true);
      const data = await verificationAssignmentService.previewBulkAssignment(campaignId, {
        applicationIds: selectedApplicationIds,
        organizationId: values.organizationId,
        deadlineAt: values.deadlineAt.endOf("day").toISOString(),
      });
      setPreviewData(data);
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.message || "Không thể xem trước phân công");
    } finally {
      setIsPreviewing(false);
    }
  };

  const executeMutation = useMutation({
    mutationFn: async (values: any) => {
      const idempotencyKey = `ASSIGN-${campaignId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return verificationAssignmentService.executeBulkAssignment(campaignId, {
        applicationIds: selectedApplicationIds,
        organizationId: values.organizationId,
        deadlineAt: values.deadlineAt.endOf("day").toISOString(),
        assignmentMethod: selectedApplicationIds.length === 1 ? "MANUAL" : "BULK_SELECTION",
        idempotencyKey,
      });
    },
    onSuccess: (res) => {
      setResultData(res);
      message.success(`Phân công thành công: ${res.succeededCount}/${res.requestedCount} hồ sơ!`);
      queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
      queryClient.invalidateQueries({ queryKey: scholarshipApplicationKeys.all });
      onSuccess?.();
    },
    onError: (err: any) => {
      message.error(err?.message || "Phân công hồ sơ thất bại");
    },
  });

  const handleClose = () => {
    form.resetFields();
    setPreviewData(null);
    setResultData(null);
    onClose();
  };

  return (
    <>
    <Modal
      open={open}
      onCancel={handleClose}
      title={<span className="text-slate-800 font-bold text-base">Phân công xác minh</span>}
      width={720}
      footer={
        resultData ? (
          <Button type="primary" onClick={handleClose} className="bg-teal-600 hover:bg-teal-700">
            Đóng
          </Button>
        ) : (
          <Space>
            <Button onClick={handleClose}>Hủy</Button>
            <Button onClick={handlePreview} loading={isPreviewing} disabled={!hasEligibleMatches}>
              Xem trước
            </Button>
            <Button
              type="primary"
              className="bg-teal-600 hover:bg-teal-700"
              loading={executeMutation.isPending}
              disabled={!hasEligibleMatches}
              onClick={() =>
                void form
                  .validateFields()
                  .then((vals) => executeMutation.mutate(vals))
                  .catch(() => {})
              }
            >
              Xác nhận phân công
            </Button>
          </Space>
        )
      }
    >
      <div className="space-y-4 py-2">
        <Alert
          type={hasEligibleMatches || suggestionsQuery.isLoading ? "info" : "warning"}
          showIcon
          title={`Số lượng hồ sơ được chọn: ${selectedApplicationIds.length} hồ sơ${locationContextText ? ` · ${locationContextText}` : ""}`}
          description={
            suggestionsQuery.isLoading ? (
              "Đang tìm đơn vị xác minh phù hợp theo địa phương cư trú hoặc trường học..."
            ) : hasEligibleMatches ? (
              eligibleMatches.length === 1
                ? `Hệ thống đã tự động chọn đơn vị phù hợp duy nhất: ${eligibleMatches[0].name} (${eligibleMatches[0].reason}).`
                : `Tìm thấy ${eligibleMatches.length} đơn vị đang hoạt động và có phạm vi phù hợp với địa phương cư trú hoặc trường học của học sinh.`
            ) : (
              <div className="space-y-2">
                <div>
                  Chưa có đơn vị xác minh nào đủ điều kiện và phù hợp với địa phương cư trú / trường học của học sinh. Bạn có thể tạo nhanh đối tác mới ngay tại đây (địa phương sẽ được điền sẵn).
                </div>
                <Button
                  size="small"
                  type="primary"
                  icon={<PlusOutlined />}
                  className="bg-teal-600 hover:bg-teal-700"
                  onClick={() => setCreateOrgOpen(true)}
                >
                  Tạo đối tác mới
                </Button>
              </div>
            )
          }
        />

        {!suggestionsQuery.isLoading && ineligibleReasons.length > 0 && !hasEligibleMatches && (
          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5 text-xs">
            <div className="font-bold text-amber-900">
              Lý do các đơn vị hiện có chưa thể chọn cho hồ sơ này:
            </div>
            <ul className="list-disc pl-4 m-0 space-y-1 text-amber-900">
              {ineligibleReasons.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <strong>{item.name}</strong> ({item.code}): {item.reasons.join("; ")}.
                </li>
              ))}
            </ul>
          </div>
        )}

        <Form form={form} layout="vertical">
          <Form.Item
            name="organizationId"
            label={<span className="font-semibold text-slate-700">Đơn vị xác minh phù hợp</span>}
            rules={[{ required: true, message: "Vui lòng chọn đơn vị xác minh phù hợp" }]}
          >
            <Select
              placeholder={
                hasEligibleMatches
                  ? "Chọn đơn vị xác minh phù hợp địa bàn / trường học"
                  : "Không có đơn vị đủ điều kiện và phạm vi phù hợp"
              }
              loading={suggestionsQuery.isLoading}
              disabled={!hasEligibleMatches}
              showSearch
              filterOption={(input, option) =>
                (option?.label as string)?.toLowerCase().includes(input.toLowerCase())
              }
              options={eligibleMatches.map((m) => ({
                value: String(m.id),
                label: `${m.name} (${m.code}) — ${m.reason} · Đang xử lý: ${m.activeAssignmentsCount} hồ sơ`,
              }))}
            />
          </Form.Item>

          <Form.Item
            name="deadlineAt"
            label={<span className="font-semibold text-slate-700">Hạn hoàn thành thẩm định</span>}
            rules={[
              { required: true, message: "Vui lòng chọn hạn hoàn thành thẩm định" },
              {
                validator: (_, val) => {
                  if (!val) return Promise.resolve();
                  if (val.endOf("day").isBefore(dayjs())) {
                    return Promise.reject(new Error("Hạn hoàn thành phải là ngày hợp lệ từ hôm nay trở đi"));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <DatePicker
              style={{ width: "100%" }}
              format="DD/MM/YYYY"
              placeholder="Chọn hạn hoàn thành thẩm định (bắt buộc)"
              disabledDate={(current) => Boolean(current && current < dayjs().startOf("day"))}
            />
          </Form.Item>
        </Form>

        {previewData && (
          <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-3">
            <div className="flex justify-between items-center text-xs font-semibold text-slate-700">
              <span>Đơn vị: {previewData.organization.name}</span>
              <Space>
                <Tag color="green">Hợp lệ: {previewData.validCount}</Tag>
                <Tag color="orange">Đã giao: {previewData.alreadyAssignedCount}</Tag>
                {previewData.invalidCount > 0 && <Tag color="red">Không hợp lệ: {previewData.invalidCount}</Tag>}
              </Space>
            </div>
            <Table
              size="small"
              scroll={{ x: "max-content" }}
              dataSource={previewData.previewItems}
              rowKey="applicationId"
              pagination={{ pageSize: 5 }}
              columns={[
                { title: "Mã hồ sơ", dataIndex: "applicationCode", key: "code" },
                { title: "Học sinh", dataIndex: "studentName", key: "name" },
                {
                  title: "Trạng thái",
                  key: "status",
                  render: (_, r) => (
                    <Tag color={r.status === "VALID" ? "green" : r.status === "ALREADY_ASSIGNED" ? "orange" : "red"}>
                      {r.status === "VALID" ? "Đủ điều kiện giao" : r.status === "ALREADY_ASSIGNED" ? "Đã được giao" : r.reason || "Không hợp lệ"}
                    </Tag>
                  ),
                },
              ]}
            />
          </div>
        )}

        {resultData && (
          <Alert
            type={resultData.status === "COMPLETED" ? "success" : resultData.status === "PARTIAL" ? "warning" : "error"}
            showIcon
            message={`Mã đợt phân công: ${resultData.batchCode}`}
            description={
              <div>
                <p>Thành công: <strong>{resultData.succeededCount}</strong> / Bỏ qua: <strong>{resultData.skippedCount}</strong> / Thất bại: <strong>{resultData.failedCount}</strong></p>
              </div>
            }
          />
        )}
      </div>
    </Modal>

    <CreateVerificationOrganizationModal
      open={createOrgOpen}
      onClose={() => setCreateOrgOpen(false)}
      initialLocation={{
        scopeType: initialProvinceCode ? "RESIDENCE" : initialSchoolName ? "SCHOOL" : "RESIDENCE",
        provinceCode: initialProvinceCode || suggestionsQuery.data?.targetProvince,
        provinceName: initialProvinceName,
        wardCode: initialWardCode || suggestionsQuery.data?.targetWard,
        wardName: initialWardName,
        schoolName: initialSchoolName || suggestionsQuery.data?.targetSchoolName || undefined,
      }}
      onSuccess={(newOrgId) => {
        setCreateOrgOpen(false);
        void suggestionsQuery.refetch().then(() => {
          if (newOrgId) {
            form.setFieldValue("organizationId", newOrgId);
          }
        });
      }}
    />
    </>
  );
};
