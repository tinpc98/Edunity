import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  App as AntdApp,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  AuditOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  LockOutlined,
  ReloadOutlined,
  SendOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  verificationReviewKeys,
  verificationReviewService,
} from "../../../services/verificationReview.service";
import { assignmentKeys } from "../../../services/verificationAssignment.service";
import {
  AdminFilterBar,
  AdminFilterField,
  AdminKpiCard,
  AdminStatusBadge,
  AdminTableCard,
} from "../../../components/admin";
import { ROUTES } from "../../../routes/routePaths";
import type { VerificationBatchStatus } from "../../../types/dossierVerification";
import {
  BATCH_STATUS_BADGE_MAP,
  CONCLUSION_BADGE_MAP,
} from "../utils/verifierLabels";

const { TextArea } = Input;

export interface VerifierCampaignOption {
  id: string;
  title: string;
}

interface VerifierHandoverTabProps {
  campaigns: VerifierCampaignOption[];
  initialCampaignId?: string;
  readyCountByCampaign?: Map<string, number>;
}

export default function VerifierHandoverTab({
  campaigns,
  initialCampaignId,
  readyCountByCampaign,
}: VerifierHandoverTabProps) {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  const [selectedCampaignId, setSelectedCampaignId] = useState<string | undefined>(undefined);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isQuickSendOpen, setIsQuickSendOpen] = useState(false);
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [submitForm] = Form.useForm();
  const [lockForm] = Form.useForm();
  const [quickSendForm] = Form.useForm();

  const activeCampaignId =
    selectedCampaignId || initialCampaignId || (campaigns.length > 0 ? campaigns[0].id : undefined);

  const {
    data: summaryData,
    isLoading: isSummaryLoading,
    isFetching,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: verificationReviewKeys.batchSummary(activeCampaignId || ""),
    queryFn: () => verificationReviewService.getBatchSummary(activeCampaignId || ""),
    enabled: Boolean(activeCampaignId),
  });

  const { data: previewData, isLoading: isPreviewLoading } = useQuery({
    queryKey: verificationReviewKeys.batchPreview(activeCampaignId || ""),
    queryFn: () => verificationReviewService.previewBatch(activeCampaignId || ""),
    enabled: Boolean(activeCampaignId && isPreviewOpen),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
    queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
    refetchSummary();
  };

  const lockBatchMutation = useMutation({
    mutationFn: (values: any) =>
      verificationReviewService.createAndLockBatch(activeCampaignId || "", {
        submissionNote: values.submissionNote,
        idempotencyKey: crypto.randomUUID(),
        readyOnly: true,
      }),
    onSuccess: (newBatch) => {
      message.success(`Đã chốt danh sách ${newBatch.batchCode} thành công!`);
      setIsPreviewOpen(false);
      lockForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => {
      message.error(err?.message || "Lỗi khi chốt danh sách");
    },
  });

  const submitBatchMutation = useMutation({
    mutationFn: (values: any) =>
      verificationReviewService.submitBatch(selectedBatchId || "", values),
    onSuccess: () => {
      message.success("Đã gửi danh sách kết quả chính thức về Edunity!");
      setIsSubmitModalOpen(false);
      submitForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => {
      message.error(err?.message || "Lỗi khi gửi kết quả về Edunity");
    },
  });

  const quickLockAndSubmitMutation = useMutation({
    mutationFn: async (values: any) => {
      const batch = await verificationReviewService.createAndLockBatch(
        activeCampaignId || "",
        {
          submissionNote:
            values.submissionNote || "Chốt và bàn giao kết quả xác minh về Edunity",
          idempotencyKey: crypto.randomUUID(),
          readyOnly: true,
        }
      );
      await verificationReviewService.submitBatch(batch._id, {
        isConfirmed: true,
        submissionNote:
          values.submissionNote || "Bàn giao kết quả xác minh chính thức về Edunity",
      });
      return batch;
    },
    onSuccess: (batch) => {
      message.success(`Đã chốt và gửi kết quả (${batch.batchCode}) về Edunity!`);
      setIsQuickSendOpen(false);
      quickSendForm.resetFields();
      invalidateAll();
    },
    onError: (err: any) => {
      message.error(err?.message || "Lỗi khi chốt và gửi kết quả về Edunity");
    },
  });

  const counts = summaryData?.counts;
  const readyToSendCount = activeCampaignId
    ? readyCountByCampaign
      ? (readyCountByCampaign.get(activeCampaignId) ?? 0)
      : (counts?.approvedCount ?? 0)
    : 0;
  const totalApprovedCount = counts?.approvedCount ?? 0;
  const batches = summaryData?.existingBatches || [];

  const waitingReviewCount =
    (counts?.statusCounts?.READY_FOR_REVIEW ?? 0) +
    (counts?.statusCounts?.REVISION_REQUIRED ?? 0);
  const inProgressCount =
    (counts?.statusCounts?.IN_PROGRESS ?? 0) +
    (counts?.statusCounts?.NOT_STARTED ?? 0) +
    (counts?.statusCounts?.NEEDS_SUPPLEMENT ?? 0);

  const batchColumns: ColumnsType<any> = [
    {
      title: "Mã đợt bàn giao",
      dataIndex: "batchCode",
      key: "batchCode",
      render: (code: string, r: any) => (
        <div className="min-w-[140px]">
          <Link
            to={ROUTES.VERIFIER.BATCH_DETAIL.replace(":batchId", String(r._id))}
            className="font-mono font-bold text-[#0F766E] hover:underline text-xs"
          >
            {code}
          </Link>
          <span className="text-xs text-[#64748B] block mt-0.5">Đợt {r.version}</span>
        </div>
      ),
    },
    {
      title: "Số lượng",
      dataIndex: "totalIncludedCount",
      key: "totalIncludedCount",
      width: 95,
      render: (count: number) => (
        <span className="font-bold text-[#163B40] whitespace-nowrap">{count} hồ sơ</span>
      ),
    },
    {
      title: "Phân loại kết quả",
      key: "breakdown",
      render: (_, r) => (
        <div className="flex flex-wrap gap-1">
          <Tag color="success" className="m-0 text-[11px]">Đủ ĐK: {r.eligibleCount || 0}</Tag>
          <Tag color="error" className="m-0 text-[11px]">Không đủ: {r.ineligibleCount || 0}</Tag>
          <Tag color="warning" className="m-0 text-[11px]">Chưa rõ: {r.unableToVerifyCount || 0}</Tag>
        </div>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      width: 170,
      render: (st: VerificationBatchStatus) => {
        const badge = BATCH_STATUS_BADGE_MAP[st] || {
          label: "Đang xử lý",
          type: "neutral" as const,
        };
        return <AdminStatusBadge label={badge.label} type={badge.type} pulse={badge.pulse} />;
      },
    },
    {
      title: "Ngày chốt",
      dataIndex: "lockedAt",
      key: "lockedAt",
      width: 105,
      render: (d: string) =>
        d ? (
          <span className="text-xs text-[#64748B] font-medium whitespace-nowrap">
            {dayjs(d).format("DD/MM/YYYY")}
          </span>
        ) : (
          "—"
        ),
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 165,
      align: "right" as const,
      render: (_, record) => (
        <Space size="small" className="whitespace-nowrap">
          <Link to={ROUTES.VERIFIER.BATCH_DETAIL.replace(":batchId", String(record._id))}>
            <Button size="small" icon={<EyeOutlined />} className="rounded-lg">
              Chi tiết
            </Button>
          </Link>
          {record.status === "LOCKED" && (
            <Button
              type="primary"
              size="small"
              icon={<SendOutlined />}
              className="rounded-lg font-semibold"
              onClick={() => {
                setSelectedBatchId(record._id);
                setIsSubmitModalOpen(true);
              }}
            >
              Gửi Edunity
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <AdminTableCard>
        <AdminFilterBar
          title="Chọn chiến dịch bàn giao kết quả"
          gridClassName="md:grid-cols-[minmax(0,380px)_auto]"
          summary={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Theo dõi số liệu hồ sơ đã duyệt và các đợt bàn giao theo từng chiến dịch.
              </span>
              <Button
                size="small"
                icon={<ReloadOutlined spin={isFetching} />}
                onClick={() => refetchSummary()}
                disabled={!activeCampaignId}
                className="rounded-lg"
              >
                Làm mới
              </Button>
            </div>
          }
        >
          <AdminFilterField label="Chiến dịch học bổng">
            <Select
              placeholder="Chọn chiến dịch"
              value={activeCampaignId}
              onChange={(v) => setSelectedCampaignId(v)}
              options={campaigns.map((c) => ({ value: c.id, label: c.title }))}
            />
          </AdminFilterField>
        </AdminFilterBar>
      </AdminTableCard>

      {!activeCampaignId ? (
        <div className="bg-white rounded-2xl border border-[#D6E5E2] p-8">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Đơn vị chưa có chiến dịch nào được phân công để bàn giao kết quả."
          />
        </div>
      ) : isSummaryLoading ? (
        <div className="bg-white rounded-2xl border border-[#D6E5E2] p-12 flex justify-center">
          <Spin size="large" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <AdminKpiCard
              title="Hồ sơ đang phụ trách"
              value={(counts?.currentActiveAssigned ?? 0).toLocaleString("vi-VN")}
              icon={<AuditOutlined />}
              variant="teal"
              detail={`Tổng lịch sử: ${counts?.totalAssignedHistory ?? 0} hồ sơ`}
            />
            <AdminKpiCard
              title="Đã duyệt chờ gửi"
              value={readyToSendCount.toLocaleString("vi-VN")}
              icon={<CheckCircleOutlined />}
              variant="mint"
              detail={
                readyToSendCount > 0
                  ? "Đủ điều kiện chốt bàn giao"
                  : totalApprovedCount > 0
                  ? `${totalApprovedCount} hồ sơ đã gửi Edunity`
                  : "Chưa có hồ sơ chờ bàn giao"
              }
            />
            <AdminKpiCard
              title="Chờ duyệt / Cần sửa"
              value={waitingReviewCount.toLocaleString("vi-VN")}
              icon={<ClockCircleOutlined />}
              variant="amber"
              detail="Hồ sơ đang ở bước kiểm duyệt"
            />
            <AdminKpiCard
              title="Đang thẩm định"
              value={inProgressCount.toLocaleString("vi-VN")}
              icon={<ClockCircleOutlined />}
              variant="rose"
              detail="Chưa hoàn tất thẩm định"
            />
          </div>

          {readyToSendCount > 0 ? (
            <Alert
              type="info"
              showIcon
              className="rounded-2xl border-[#D6E5E2]"
              title={
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-[#163B40] text-sm sm:text-base">
                      {`Có ${readyToSendCount} hồ sơ đã hoàn tất thẩm định sẵn sàng gửi Edunity`}
                    </span>
                    <p className="text-xs text-[#64748B] m-0 mt-1">
                      Đủ điều kiện: {counts?.conclusionCounts?.ELIGIBLE || 0} · Không đủ điều kiện:{" "}
                      {counts?.conclusionCounts?.INELIGIBLE || 0} · Chưa đủ căn cứ:{" "}
                      {counts?.conclusionCounts?.UNABLE_TO_VERIFY || 0}. Các hồ sơ đang xác minh sẽ
                      vẫn được giữ lại tiếp tục xử lý.
                    </p>
                  </div>
                  <Space wrap className="shrink-0">
                    <Button
                      icon={<LockOutlined />}
                      onClick={() => setIsPreviewOpen(true)}
                      className="rounded-xl font-semibold"
                    >
                      Xem trước & Chốt
                    </Button>
                    <Button
                      type="primary"
                      icon={<SendOutlined />}
                      onClick={() => setIsQuickSendOpen(true)}
                      className="rounded-xl font-semibold"
                    >
                      Gửi kết quả về Edunity
                    </Button>
                  </Space>
                </div>
              }
            />
          ) : totalApprovedCount > 0 ? (
            <Alert
              type="success"
              showIcon
              className="rounded-2xl"
              title={`Đã hoàn tất bàn giao (${totalApprovedCount} hồ sơ)`}
              description="Tất cả hồ sơ đã phê duyệt kết quả của chiến dịch này đều đã được chốt và gửi về Edunity."
            />
          ) : (
            <Alert
              type="info"
              showIcon
              className="rounded-2xl"
              title="Hiện không có hồ sơ đã duyệt nào đang chờ gửi Edunity"
              description={`Chờ kiểm duyệt: ${
                counts?.statusCounts?.READY_FOR_REVIEW || 0
              } · Yêu cầu chỉnh sửa: ${
                counts?.statusCounts?.REVISION_REQUIRED || 0
              } · Đang thẩm định: ${inProgressCount}.`}
            />
          )}

          <AdminTableCard>
            <div className="p-4 sm:p-5 bg-[#F0F8F6] border-b border-[#D6E5E2] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="font-bold text-[#163B40] text-sm sm:text-base">
                  Các đợt bàn giao kết quả của đơn vị
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#0F766E] border border-[#99F6E4] text-xs font-bold">
                  {batches.length} đợt
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <Table
                columns={batchColumns}
                dataSource={batches}
                rowKey="_id"
                pagination={false}
                scroll={{ x: 860 }}
                locale={{
                  emptyText: (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="Đơn vị chưa có đợt bàn giao nào cho chiến dịch này"
                    />
                  ),
                }}
              />
            </div>
          </AdminTableCard>
        </>
      )}

      {/* Modal: Preview & Lock */}
      <Modal
        title="Xem trước & Chốt danh sách bàn giao kết quả"
        open={isPreviewOpen}
        onCancel={() => setIsPreviewOpen(false)}
        width={880}
        footer={[
          <Button key="cancel" onClick={() => setIsPreviewOpen(false)} className="rounded-xl">
            Hủy
          </Button>,
          <Button
            key="lock"
            type="primary"
            className="rounded-xl font-semibold"
            loading={lockBatchMutation.isPending}
            onClick={() => lockForm.submit()}
            disabled={!((previewData as any)?.canSubmitReadyOnly ?? previewData?.canFinalize)}
          >
            Khóa & Chốt danh sách (
            {(previewData?.counts as any)?.readyToHandover ?? previewData?.counts?.total ?? 0})
          </Button>,
        ]}
      >
        {isPreviewLoading ? (
          <div className="flex justify-center p-8">
            <Spin />
          </div>
        ) : (
          <div className="space-y-4">
            <Alert
              type="info"
              showIcon
              className="text-xs rounded-xl"
              title="Nguyên tắc bàn giao kết quả"
              description="Toàn bộ hồ sơ Đủ điều kiện, Không đủ điều kiện và Chưa đủ căn cứ đã được phê duyệt sẽ được chuyển về Edunity để đối chiếu tập trung."
            />

            <div className="flex flex-wrap gap-4 bg-[#F5FAF9] border border-[#D6E5E2] p-3 rounded-xl text-xs">
              <div>
                Tổng hồ sơ: <strong>{previewData?.counts?.total ?? 0}</strong>
              </div>
              <div>
                Đủ ĐK: <strong className="text-[#15803D]">{previewData?.counts?.eligible ?? 0}</strong>
              </div>
              <div>
                Không đủ ĐK:{" "}
                <strong className="text-[#DC2626]">{previewData?.counts?.ineligible ?? 0}</strong>
              </div>
              <div>
                Chưa đủ căn cứ:{" "}
                <strong className="text-[#D97706]">
                  {previewData?.counts?.unableToVerify ?? 0}
                </strong>
              </div>
            </div>

            <div className="overflow-x-auto">
              <Table
                size="small"
                scroll={{ x: 680 }}
                pagination={{ pageSize: 5 }}
                dataSource={previewData?.items || []}
              rowKey="assignmentId"
              columns={[
                { title: "STT", dataIndex: "stt", key: "stt", width: 55 },
                { title: "Mã hồ sơ", dataIndex: "applicationCode", key: "applicationCode" },
                { title: "Học sinh", dataIndex: "studentName", key: "studentName" },
                { title: "Trường học", dataIndex: "schoolName", key: "schoolName" },
                {
                  title: "Kết luận",
                  dataIndex: "approvedConclusion",
                  key: "approvedConclusion",
                  render: (conc: string) => {
                    const b = conc ? CONCLUSION_BADGE_MAP[conc] : null;
                    return b ? (
                      <AdminStatusBadge label={b.label} type={b.type} />
                    ) : (
                      <AdminStatusBadge label="Chưa kết luận" type="neutral" />
                    );
                  },
                },
                {
                  title: "Điểm",
                  dataIndex: "approvedPriorityScore",
                  key: "approvedPriorityScore",
                  render: (s: number) => (
                    <span className="font-bold text-[#0F766E]">{s ?? 0} đ</span>
                  ),
                },
              ]}
            />
            </div>

            <Form form={lockForm} layout="vertical" onFinish={(val) => lockBatchMutation.mutate(val)}>
              <Form.Item name="submissionNote" label="Ghi chú đợt chốt danh sách">
                <TextArea rows={2} placeholder="Nhập ghi chú bàn giao của đơn vị (nếu có)..." />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      {/* Modal: Submit Locked Batch */}
      <Modal
        title="Gửi kết quả chính thức về Edunity"
        open={isSubmitModalOpen}
        onCancel={() => setIsSubmitModalOpen(false)}
        onOk={() => submitForm.submit()}
        confirmLoading={submitBatchMutation.isPending}
        okText="Gửi kết quả ngay"
        cancelText="Hủy"
      >
        <Alert
          type="warning"
          showIcon
          className="mb-4 rounded-xl"
          title="Xác nhận trách nhiệm đơn vị"
          description="Sau khi gửi, kết quả sẽ chuyển cho Edunity kiểm tra. Đơn vị không thể chỉnh sửa trừ khi Edunity yêu cầu điều chỉnh."
        />
        <Form form={submitForm} layout="vertical" onFinish={(val) => submitBatchMutation.mutate(val)}>
          <Form.Item
            name="isConfirmed"
            valuePropName="checked"
            rules={[
              {
                validator: (_, value) =>
                  value ? Promise.resolve() : Promise.reject(new Error("Vui lòng tích xác nhận")),
              },
            ]}
          >
            <Checkbox className="text-xs">
              Tôi xác nhận kết quả đã được kiểm tra đúng quy chế chiến dịch và chịu trách nhiệm đối với nội dung bàn giao.
            </Checkbox>
          </Form.Item>
          <Form.Item name="submissionNote" label="Ghi chú gửi kèm">
            <TextArea rows={2} placeholder="Ý kiến gửi kèm Edunity..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Quick 1-step Lock & Send */}
      <Modal
        title="Chốt & Gửi kết quả về Edunity"
        open={isQuickSendOpen}
        onCancel={() => setIsQuickSendOpen(false)}
        onOk={() => quickSendForm.submit()}
        confirmLoading={quickLockAndSubmitMutation.isPending}
        okText="Xác nhận gửi về Edunity"
        cancelText="Hủy"
      >
        <Alert
          type="info"
          showIcon
          className="mb-4 text-xs rounded-xl"
          title={`Hệ thống sẽ chốt toàn bộ ${readyToSendCount || counts?.approvedCount || 0} hồ sơ đã hoàn tất thẩm định và bàn giao trực tiếp về Edunity để nghiệm thu.`}
        />
        <Form
          form={quickSendForm}
          layout="vertical"
          onFinish={(val) => quickLockAndSubmitMutation.mutate(val)}
        >
          <Form.Item
            name="isConfirmed"
            valuePropName="checked"
            rules={[
              {
                validator: (_, value) =>
                  value ? Promise.resolve() : Promise.reject(new Error("Vui lòng tích xác nhận")),
              },
            ]}
          >
            <Checkbox className="text-xs">
              Tôi xác nhận kết quả xác minh trung thực theo đúng quy chế và chịu trách nhiệm đối với nội dung bàn giao về Edunity.
            </Checkbox>
          </Form.Item>
          <Form.Item name="submissionNote" label="Ghi chú gửi kèm (không bắt buộc)">
            <TextArea rows={2} placeholder="Ghi chú bàn giao..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
