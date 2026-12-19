import { useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Form,
  Input,
  Modal,
  Space,
  Spin,
  Table,
  Tag,
  App as AntdApp,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { ArrowLeftOutlined, AuditOutlined, SendOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import {
  verificationReviewService,
  verificationReviewKeys,
} from "../../services/verificationReview.service";
import {
  verificationOrganizationService,
  verificationOrgKeys,
} from "../../services/verificationOrganization.service";
import { assignmentKeys } from "../../services/verificationAssignment.service";
import type { VerificationBatchStatus } from "../../types/dossierVerification";
import { AdminStatusBadge, AdminTableCard } from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";
import {
  BATCH_STATUS_BADGE_MAP,
  CONCLUSION_BADGE_MAP,
} from "./utils/verifierLabels";
import { ROUTES } from "../../routes/routePaths";

const { TextArea } = Input;

export default function VerifierBatchDetailPage() {
  const { batchId } = useParams<{ batchId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [submitForm] = Form.useForm();

  const { data: verifierInfo } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });
  const isManager = verifierInfo?.member?.memberRole === "MANAGER";

  const { data, isLoading, refetch } = useQuery({
    queryKey: verificationReviewKeys.batchDetail(batchId || ""),
    queryFn: () => verificationReviewService.getBatchDetail(batchId || ""),
    enabled: Boolean(batchId),
  });

  const submitBatchMutation = useMutation({
    mutationFn: (values: any) =>
      verificationReviewService.submitBatch(batchId || "", values),
    onSuccess: () => {
      message.success("Đã gửi danh sách kết quả chính thức về Edunity!");
      setIsSubmitModalOpen(false);
      submitForm.resetFields();
      queryClient.invalidateQueries({ queryKey: verificationReviewKeys.all });
      queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
      refetch();
    },
    onError: (err: any) => {
      message.error(err?.message || "Lỗi khi gửi kết quả về Edunity");
    },
  });

  if (isLoading) {
    return (
      <div className="flex justify-center p-12">
        <Spin size="large" />
      </div>
    );
  }

  const batch = data?.batch;
  const items = data?.items || [];
  const backUrl = location.pathname.startsWith("/admin/") && batch?.campaignId?._id
    ? `/admin/campaigns/${batch.campaignId._id}/verification-results`
    : ROUTES.VERIFIER.NOMINATIONS;

  if (!batch) {
    return (
      <Alert
        type="error"
        className="rounded-2xl"
        title="Không tìm thấy đợt bàn giao"
        showIcon
        action={<Button onClick={() => navigate(backUrl)}>Quay lại</Button>}
      />
    );
  }

  const batchStatusBadge = BATCH_STATUS_BADGE_MAP[batch.status as VerificationBatchStatus] || {
    label: "Đang xử lý",
    type: "neutral" as const,
  };

  const columns: ColumnsType<any> = [
    {
      title: "STT",
      key: "stt",
      width: 60,
      render: (_: any, __: any, index: number) => index + 1,
    },
    {
      title: "Mã hồ sơ",
      dataIndex: "applicationCode",
      key: "applicationCode",
      width: 145,
      render: (code: string) => (
        <span className="font-mono font-bold text-[#0F766E]">{code || "—"}</span>
      ),
    },
    {
      title: "Học sinh",
      dataIndex: "studentName",
      key: "studentName",
      width: 220,
      render: (name: string, r: any) => (
        <div>
          <div className="font-semibold text-[#163B40]">{name || "—"}</div>
          <div className="text-xs text-[#64748B]">
            {[r.wardName, r.provinceName].filter(Boolean).join(", ")}
          </div>
        </div>
      ),
    },
    {
      title: "Trường học",
      dataIndex: "schoolName",
      key: "schoolName",
      width: 200,
      render: (s: string) => <span className="text-xs text-[#64748B]">{s || "—"}</span>,
    },
    {
      title: "Cán bộ xác minh",
      dataIndex: "assignedStaffName",
      key: "assignedStaffName",
      width: 170,
      render: (s: string) => s || "Người phụ trách nhà trường",
    },
    {
      title: "Kết luận",
      dataIndex: "approvedConclusion",
      key: "approvedConclusion",
      width: 175,
      render: (conc: string) => {
        const b = conc ? CONCLUSION_BADGE_MAP[conc] : null;
        return b ? (
          <AdminStatusBadge label={b.label} type={b.type} />
        ) : (
          <AdminStatusBadge label="Chưa rõ" type="neutral" />
        );
      },
    },
    {
      title: "Điểm ưu tiên",
      dataIndex: "approvedPriorityScore",
      key: "approvedPriorityScore",
      width: 120,
      align: "center" as const,
      render: (score: number) => <span className="font-bold text-[#0F766E]">{score ?? 0} đ</span>,
    },
    {
      title: "Trạng thái tiếp nhận",
      dataIndex: "itemReviewStatus",
      key: "itemReviewStatus",
      width: 185,
      render: (st: string, r: any) => {
        if (st === "ACCEPTED") {
          return <AdminStatusBadge label="Edunity đã nghiệm thu" type="success" />;
        }
        if (st === "REVISION_REQUIRED") {
          return (
            <div>
              <AdminStatusBadge label="Yêu cầu điều chỉnh" type="error" />
              {r.revisionReason && (
                <div className="text-[11px] text-[#DC2626] mt-1 max-w-xs">{r.revisionReason}</div>
              )}
            </div>
          );
        }
        return <AdminStatusBadge label="Đã gửi Edunity" type="info" />;
      },
    },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <VerifierPageHero
        icon={<AuditOutlined />}
        parents={[
          { label: "Hồ sơ học bổng", to: ROUTES.VERIFIER.SCHOLARSHIP_APPLICATIONS },
          { label: "Bàn giao Edunity", to: backUrl },
        ]}
        crumb={batch.batchCode}
        title={`Đợt bàn giao: ${batch.batchCode}`}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-[#64748B]">
            <span>
              Chiến dịch: <strong className="text-[#163B40]">{batch.campaignId?.title}</strong>
            </span>
            <span>•</span>
            <span>
              Tổng số: <strong className="text-[#163B40]">{batch.totalIncludedCount} hồ sơ</strong>
            </span>
            <AdminStatusBadge
              label={batchStatusBadge.label}
              type={batchStatusBadge.type}
              pulse={batchStatusBadge.pulse}
            />
            <Tag color="blue" className="m-0">
              Đợt {batch.version}
            </Tag>
          </div>
        }
        extra={
          <Space>
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate(backUrl)}
              className="rounded-xl"
            >
              Quay lại
            </Button>
            {isManager && batch.status === "LOCKED" && (
              <Button
                type="primary"
                icon={<SendOutlined />}
                onClick={() => setIsSubmitModalOpen(true)}
                className="rounded-xl font-semibold"
              >
                Gửi kết quả về Edunity
              </Button>
            )}
          </Space>
        }
      />

      <Card className="rounded-2xl shadow-sm border-[#D6E5E2]">
        <Descriptions column={{ xs: 1, sm: 2, md: 3 }} size="small" bordered>
          <Descriptions.Item label="Đơn vị xác minh">{batch.organizationId?.name}</Descriptions.Item>
          {batch.lockedByMembershipId?.userId?.fullName && (
            <Descriptions.Item label="Người chốt danh sách">
              {batch.lockedByMembershipId.userId.fullName}
            </Descriptions.Item>
          )}
          <Descriptions.Item label="Thời điểm chốt">
            {batch.lockedAt ? dayjs(batch.lockedAt).format("HH:mm DD/MM/YYYY") : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="Người gửi Edunity">
            {batch.submittedByMembershipId?.userId?.fullName ||
              (batch.submittedAt ? "Người phụ trách nhà trường" : "Chưa gửi")}
          </Descriptions.Item>
          <Descriptions.Item label="Thời điểm gửi">
            {batch.submittedAt ? dayjs(batch.submittedAt).format("HH:mm DD/MM/YYYY") : "Chưa gửi"}
          </Descriptions.Item>
          <Descriptions.Item label="Tiến độ Edunity nghiệm thu">
            <Space wrap size="small">
              <AdminStatusBadge
                label={`Đã nhận: ${batch.acceptedCount || 0}`}
                type="success"
                className="whitespace-nowrap"
              />
              <AdminStatusBadge
                label={`Cần sửa: ${batch.revisionRequiredCount || 0}`}
                type={(batch.revisionRequiredCount || 0) > 0 ? "error" : "neutral"}
                className="whitespace-nowrap"
              />
            </Space>
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <AdminTableCard>
        <div className="p-4 sm:p-5 bg-[#F0F8F6] border-b border-[#D6E5E2] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="font-bold text-[#163B40] text-sm sm:text-base">
              Danh sách hồ sơ thuộc đợt
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#0F766E] border border-[#99F6E4] text-xs font-bold">
              {items.length} hồ sơ
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table
            columns={columns}
            dataSource={items}
            rowKey="id"
            pagination={items.length > 15 ? { pageSize: 15 } : false}
            scroll={{ x: 960 }}
          />
        </div>
      </AdminTableCard>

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
          description="Sau khi gửi, danh sách sẽ chuyển cho Edunity kiểm tra và không thể chỉnh sửa trừ khi Edunity yêu cầu điều chỉnh."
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
              Tôi xác nhận kết quả đã kiểm tra đúng quy chế chiến dịch và chịu trách nhiệm đối với nội dung bàn giao.
            </Checkbox>
          </Form.Item>
          <Form.Item name="submissionNote" label="Ghi chú gửi kèm">
            <TextArea rows={2} placeholder="Ý kiến gửi kèm Edunity..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
