import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Card,
  Row,
  Col,
  Statistic,
  Select,
  Button,
  Tag,
  Alert,
  Table,
  Modal,
  Form,
  Input,
  Checkbox,
  message,
  Breadcrumb,
  Empty,
  Spin,
  Space,
} from "antd";
import {
  AuditOutlined,
  SendOutlined,
  LockOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  ClockCircleOutlined,
} from "@ant-design/icons";
import {
  verificationReviewService,
  verificationReviewKeys,
} from "../../services/verificationReview.service";
import { campaignService, campaignKeys } from "../../services/campaign.service";
import {
  BATCH_STATUS_LABELS,
  BATCH_STATUS_COLORS,
  CONCLUSION_LABELS,
  type VerificationBatchStatus,
} from "../../types/dossierVerification";
import type { ColumnsType } from "antd/es/table";

const { TextArea } = Input;

export default function VerifierBatchesPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const urlCampaignId = searchParams.get("campaignId") || undefined;

  const [selectedCampaignId, setSelectedCampaignId] = useState<string | undefined>(urlCampaignId);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isQuickSendOpen, setIsQuickSendOpen] = useState(false);
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [submitForm] = Form.useForm();
  const [lockForm] = Form.useForm();
  const [quickSendForm] = Form.useForm();

  // Load campaigns
  const { data: campaignsData } = useQuery({
    queryKey: campaignKeys.all,
    queryFn: () => campaignService.listCampaigns({ pageSize: 100 }),
  });
  const campaigns = campaignsData?.items || [];

  // Auto-select first campaign if none selected
  const activeCampaignId = selectedCampaignId || (campaigns.length > 0 ? campaigns[0].id : undefined);

  // Load summary for selected campaign
  const { data: summaryData, isLoading: isSummaryLoading, refetch: refetchSummary } = useQuery({
    queryKey: verificationReviewKeys.batchSummary(activeCampaignId || ""),
    queryFn: () => verificationReviewService.getBatchSummary(activeCampaignId || ""),
    enabled: Boolean(activeCampaignId),
  });

  // Preview mutation/query
  const {
    data: previewData,
    isLoading: isPreviewLoading,
  } = useQuery({
    queryKey: verificationReviewKeys.batchPreview(activeCampaignId || ""),
    queryFn: () => verificationReviewService.previewBatch(activeCampaignId || ""),
    enabled: Boolean(activeCampaignId && isPreviewOpen),
  });

  // Create & Lock Batch Mutation (selective readyOnly avoids losing unfinished dossiers or duplicating submitted ones)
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
      queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
      refetchSummary();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi chốt danh sách");
    },
  });

  // Submit to Admin Mutation
  const submitBatchMutation = useMutation({
    mutationFn: (values: any) =>
      verificationReviewService.submitBatch(selectedBatchId || "", values),
    onSuccess: () => {
      message.success("Đã gửi danh sách kết quả chính thức về Edunity!");
      setIsSubmitModalOpen(false);
      submitForm.resetFields();
      queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
      refetchSummary();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi gửi kết quả về Edunity");
    },
  });

  // Streamlined 1-step Lock & Submit to Admin Mutation (only approved unsubmitted reports)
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
      message.success(
        `Đã chốt và gửi kết quả (${batch.batchCode}) về Edunity thành công!`
      );
      setIsQuickSendOpen(false);
      quickSendForm.resetFields();
      queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
      refetchSummary();
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi khi chốt và gửi kết quả về Edunity");
    },
  });

  const counts = summaryData?.counts;
  const canFinalize = summaryData?.canFinalize;
  const batches = summaryData?.existingBatches || [];

  const batchColumns: ColumnsType<any> = [
    {
      title: "Mã danh sách",
      dataIndex: "batchCode",
      key: "batchCode",
      render: (code: string) => <span className="font-bold text-slate-900">{code}</span>,
    },
    {
      title: "Đợt / Phiên bản",
      dataIndex: "version",
      key: "version",
      align: "center",
      render: (v: number) => <Tag color="blue">Đợt {v}</Tag>,
    },
    {
      title: "Tổng số hồ sơ",
      dataIndex: "totalIncludedCount",
      key: "totalIncludedCount",
      align: "center",
      render: (count: number) => <span className="font-semibold text-slate-800">{count} hồ sơ</span>,
    },
    {
      title: "Phân loại kết quả",
      key: "breakdown",
      render: (_: any, r: any) => (
        <Space orientation="horizontal" size="small">
          <Tag color="success">Đủ ĐK: {r.eligibleCount || 0}</Tag>
          <Tag color="error">Không đủ: {r.ineligibleCount || 0}</Tag>
          <Tag color="warning">Chưa rõ: {r.unableToVerifyCount || 0}</Tag>
        </Space>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      render: (st: VerificationBatchStatus) => (
        <Tag color={BATCH_STATUS_COLORS[st] || "default"}>
          {BATCH_STATUS_LABELS[st] || st}
        </Tag>
      ),
    },
    {
      title: "Ngày chốt",
      dataIndex: "lockedAt",
      key: "lockedAt",
      render: (d: string) => (d ? new Date(d).toLocaleDateString("vi-VN") : "—"),
    },
    {
      title: "Thao tác",
      key: "actions",
      align: "right",
      render: (_: any, record: any) => (
        <Space>
          <Link to={`/verifier/verification-batches/${record._id}`}>
            <Button size="small" icon={<EyeOutlined />}>
              Chi tiết
            </Button>
          </Link>
          {record.status === "LOCKED" && (
            <Button
              type="primary"
              size="small"
              className="bg-teal-600 hover:bg-teal-700"
              icon={<SendOutlined />}
              onClick={() => {
                setSelectedBatchId(record._id);
                setIsSubmitModalOpen(true);
              }}
            >
              Nộp Admin
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Breadcrumb
        items={[
          { title: <Link to="/verifier">Trang chủ</Link> },
          { title: "Bàn giao kết quả" },
        ]}
      />

      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <AuditOutlined className="text-teal-600" />
            Chốt danh sách & Bàn giao kết quả
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Tổng hợp toàn bộ hồ sơ xác minh của đơn vị, kiểm tra số lượng và bàn giao chính thức về Edunity.
          </p>
        </div>

        {/* Campaign Selector */}
        <div className="w-full md:w-72">
          <Select
            className="w-full"
            placeholder="Chọn chiến dịch"
            value={activeCampaignId}
            onChange={(v) => setSelectedCampaignId(v)}
            options={campaigns.map((c: any) => ({
              value: c.id,
              label: c.title,
            }))}
          />
        </div>
      </div>

      {isSummaryLoading ? (
        <div className="flex justify-center p-12">
          <Spin size="large" />
        </div>
      ) : (
        <>
          {/* Summary KPIs */}
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} md={6}>
              <Card className="rounded-xl shadow-sm border-slate-200">
                <Statistic
                  title={<span className="text-slate-600 font-medium">Hồ sơ phụ trách hiện tại</span>}
                  value={counts?.currentActiveAssigned ?? 0}
                  valueStyle={{ color: "#0f172a" }}
                  prefix={<AuditOutlined />}
                  suffix={`/ ${counts?.totalAssignedHistory ?? 0} lịch sử`}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card className="rounded-xl shadow-sm border-slate-200">
                <Statistic
                  title={<span className="text-slate-600 font-medium">Đã phê duyệt hoàn tất</span>}
                  value={counts?.approvedCount ?? 0}
                  valueStyle={{ color: "#059669" }}
                  prefix={<CheckCircleOutlined />}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card className="rounded-xl shadow-sm border-slate-200">
                <Statistic
                  title={<span className="text-slate-600 font-medium">Chờ duyệt / Chỉnh sửa</span>}
                  value={
                    (counts?.statusCounts?.READY_FOR_REVIEW ?? 0) +
                    (counts?.statusCounts?.REVISION_REQUIRED ?? 0)
                  }
                  valueStyle={{ color: "#d97706" }}
                  prefix={<ClockCircleOutlined />}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Card className="rounded-xl shadow-sm border-slate-200">
                <Statistic
                  title={<span className="text-slate-600 font-medium">Đang xác minh / Chưa xong</span>}
                  value={
                    (counts?.statusCounts?.IN_PROGRESS ?? 0) +
                    (counts?.statusCounts?.NOT_STARTED ?? 0) +
                    (counts?.statusCounts?.NEEDS_SUPPLEMENT ?? 0)
                  }
                  valueStyle={{ color: "#e11d48" }}
                  prefix={<ClockCircleOutlined />}
                />
              </Card>
            </Col>
          </Row>

          {/* Readiness & Finalize Alert */}
          {(counts?.approvedCount ?? 0) > 0 ? (
            <Alert
              type={canFinalize ? "success" : "info"}
              showIcon
              className={`rounded-2xl p-4 ${canFinalize ? "border-emerald-200 bg-emerald-50" : "border-teal-200 bg-teal-50/40"}`}
              message={
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-slate-900 text-base">
                      {canFinalize
                        ? `Đơn vị đã hoàn thành 100% hồ sơ (${counts?.approvedCount} hồ sơ)`
                        : `Có ${counts?.approvedCount} hồ sơ đã hoàn tất thẩm định`}
                    </span>
                    <p className="text-xs text-slate-600 m-0 mt-1">
                      Đủ ĐK: {counts?.conclusionCounts?.ELIGIBLE || 0} · Không đủ ĐK:{" "}
                      {counts?.conclusionCounts?.INELIGIBLE || 0} · Chưa đủ căn cứ:{" "}
                      {counts?.conclusionCounts?.UNABLE_TO_VERIFY || 0}. Chỉ chốt và gửi các hồ sơ đã hoàn thành hợp lệ chưa bàn giao; hồ sơ đang xác minh vẫn được giữ nguyên.
                    </p>
                  </div>
                  <Space wrap>
                    <Button
                      className="font-semibold h-10 px-4 rounded-xl"
                      icon={<LockOutlined />}
                      onClick={() => setIsPreviewOpen(true)}
                    >
                      Xem trước & Chốt
                    </Button>
                    <Button
                      type="primary"
                      className="bg-emerald-600 hover:bg-emerald-700 font-semibold h-10 px-5 rounded-xl"
                      icon={<SendOutlined />}
                      onClick={() => setIsQuickSendOpen(true)}
                    >
                      Gửi kết quả về Edunity
                    </Button>
                  </Space>
                </div>
              }
            />
          ) : (
            <Alert
              type="warning"
              showIcon
              className="rounded-2xl p-4"
              message="Chưa có hồ sơ hoàn tất thẩm định để bàn giao"
              description={
                <div className="text-xs mt-1 space-y-1">
                  <div>
                    Hiện tại còn:{" "}
                    <strong>{counts?.statusCounts?.READY_FOR_REVIEW || 0}</strong> hồ sơ chờ duyệt,{" "}
                    <strong>{counts?.statusCounts?.REVISION_REQUIRED || 0}</strong> hồ sơ cần chỉnh sửa,{" "}
                    <strong>
                      {(counts?.statusCounts?.IN_PROGRESS || 0) +
                        (counts?.statusCounts?.NOT_STARTED || 0) +
                        (counts?.statusCounts?.NEEDS_SUPPLEMENT || 0)}
                    </strong>{" "}
                    hồ sơ đang xác minh.
                  </div>
                </div>
              }
            />
          )}

          {/* Batches Table */}
          <Card
            title={<span className="font-bold text-slate-800">Các đợt bàn giao kết quả của đơn vị</span>}
            className="rounded-2xl shadow-sm border-slate-200"
          >
            <div className="overflow-x-auto">
              <Table
                columns={batchColumns}
                dataSource={batches}
                rowKey="_id"
                scroll={{ x: 860 }}
                pagination={false}
                locale={{
                  emptyText: (
                    <Empty description="Đơn vị chưa chốt đợt bàn giao nào cho chiến dịch này" />
                  ),
                }}
              />
            </div>
          </Card>
        </>
      )}

      {/* Modal: Preview & Lock Batch */}
      <Modal
        title="Xem trước & Chốt danh sách bàn giao kết quả"
        open={isPreviewOpen}
        onCancel={() => setIsPreviewOpen(false)}
        width={900}
        footer={[
          <Button key="cancel" onClick={() => setIsPreviewOpen(false)}>
            Hủy
          </Button>,
          <Button
            key="lock"
            type="primary"
            className="bg-teal-600 hover:bg-teal-700 font-semibold"
            loading={lockBatchMutation.isPending}
            onClick={() => lockForm.submit()}
            disabled={!((previewData as any)?.canSubmitReadyOnly ?? previewData?.canFinalize)}
          >
            Khóa & Chốt danh sách ({(previewData?.counts as any)?.readyToHandover ?? previewData?.counts?.total ?? 0})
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
              message="Nguyên tắc bàn giao toàn bộ"
              description="Toàn bộ hồ sơ Đủ điều kiện, Không đủ điều kiện và Chưa đủ căn cứ đều được chuyển về Edunity để đối chiếu tập trung."
              className="text-xs"
            />

            <div className="flex flex-wrap gap-4 bg-slate-50 p-3 rounded-xl text-xs">
              <div>Tổng hồ sơ: <strong>{previewData?.counts?.total}</strong></div>
              <div>Đủ ĐK: <strong className="text-emerald-600">{previewData?.counts?.eligible}</strong></div>
              <div>Không đủ ĐK: <strong className="text-rose-600">{previewData?.counts?.ineligible}</strong></div>
              <div>Chưa đủ căn cứ: <strong className="text-amber-600">{previewData?.counts?.unableToVerify}</strong></div>
            </div>

            <div className="overflow-x-auto">
            <Table
              size="small"
              scroll={{ x: 680 }}
              pagination={{ pageSize: 5 }}
              dataSource={previewData?.items || []}
              rowKey="assignmentId"
              columns={[
                { title: "STT", dataIndex: "stt", key: "stt", width: 50 },
                { title: "Mã hồ sơ", dataIndex: "applicationCode", key: "applicationCode" },
                { title: "Học sinh", dataIndex: "studentName", key: "studentName" },
                { title: "Trường", dataIndex: "schoolName", key: "schoolName" },
                {
                  title: "Kết luận chính thức",
                  dataIndex: "approvedConclusion",
                  key: "approvedConclusion",
                  render: (conc: string) => (
                    <Tag color={conc === "ELIGIBLE" ? "success" : conc === "INELIGIBLE" ? "error" : "warning"}>
                      {CONCLUSION_LABELS[conc] || "Chưa kết luận"}
                    </Tag>
                  ),
                },
                {
                  title: "Điểm ưu tiên",
                  dataIndex: "approvedPriorityScore",
                  key: "approvedPriorityScore",
                  render: (s: number) => <span className="font-bold text-teal-700">{s ?? 0} đ</span>,
                },
              ]}
            />
            </div>

            <Form form={lockForm} layout="vertical" onFinish={(val) => lockBatchMutation.mutate(val)}>
              <Form.Item name="submissionNote" label="Ghi chú đợt chốt danh sách">
                <TextArea rows={2} placeholder="Nhập ghi chú hoặc biên bản tổng hợp của đơn vị (nếu có)..." />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      {/* Modal: Official Submit to Edunity */}
      <Modal
        title="Gửi kết quả chính thức về Edunity"
        open={isSubmitModalOpen}
        onCancel={() => setIsSubmitModalOpen(false)}
        onOk={() => submitForm.submit()}
        confirmLoading={submitBatchMutation.isPending}
        okText="Gửi kết quả ngay"
        cancelText="Hủy"
        okButtonProps={{ className: "bg-teal-600 hover:bg-teal-700 font-semibold" }}
      >
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message="Xác nhận trách nhiệm đơn vị"
          description="Sau khi gửi, danh sách sẽ được chuyển giao chính thức cho Ban quản trị Edunity kiểm tra. Đơn vị sẽ không thể chỉnh sửa trừ khi được yêu cầu điều chỉnh."
        />

        <Form form={submitForm} layout="vertical" onFinish={(val) => submitBatchMutation.mutate(val)}>
          <Form.Item
            name="isConfirmed"
            valuePropName="checked"
            rules={[
              {
                validator: (_, value) =>
                  value ? Promise.resolve() : Promise.reject(new Error("Vui lòng tích xác nhận trách nhiệm")),
              },
            ]}
          >
            <Checkbox className="text-xs">
              Tôi xác nhận danh sách kết quả đã được kiểm tra và tổng hợp theo đúng quy chế chiến dịch. Đơn vị chịu trách nhiệm về nội dung xác minh đã bàn giao.
            </Checkbox>
          </Form.Item>

          <Form.Item name="submissionNote" label="Ghi chú gửi kèm">
            <TextArea rows={2} placeholder="Ý kiến gửi kèm Ban quản trị..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Quick 1-step Lock & Send to Edunity */}
      <Modal
        title="Chốt & Gửi kết quả về Edunity"
        open={isQuickSendOpen}
        onCancel={() => setIsQuickSendOpen(false)}
        onOk={() => quickSendForm.submit()}
        confirmLoading={quickLockAndSubmitMutation.isPending}
        okText="Xác nhận gửi về Edunity"
        cancelText="Hủy"
        okButtonProps={{ className: "bg-emerald-600 hover:bg-emerald-700 font-semibold" }}
      >
        <Alert
          type="info"
          showIcon
          className="mb-4 text-xs"
          title={`Hệ thống sẽ chốt toàn bộ ${counts?.approvedCount || 0} hồ sơ đã hoàn tất xác minh và bàn giao trực tiếp về Edunity để nghiệm thu.`}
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
                  value ? Promise.resolve() : Promise.reject(new Error("Vui lòng tích xác nhận trách nhiệm")),
              },
            ]}
          >
            <Checkbox className="text-xs">
              Tôi xác nhận kết quả xác minh đã được kiểm tra trung thực theo đúng quy chế và chịu trách nhiệm đối với nội dung bàn giao về Edunity.
            </Checkbox>
          </Form.Item>
          <Form.Item name="submissionNote" label="Ghi chú gửi kèm Admin (không bắt buộc)">
            <TextArea rows={2} placeholder="Ghi chú bàn giao..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
