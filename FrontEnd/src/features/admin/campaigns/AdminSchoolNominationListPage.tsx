import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Input, Modal, Skeleton, Space, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowLeftOutlined,
  BankOutlined,
  CheckCircleOutlined,
  EditOutlined,
  EyeOutlined,
  FilePdfOutlined,
  FileProtectOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  TeamOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { AdminPageHero, AdminTableCard } from "../../../components/admin";
import AdminKpiCard from "../../../components/admin/AdminKpiCard";
import { DocumentPreviewModal, type PreviewableFile } from "../../../components/common/DocumentPreviewModal";
import {
  nominationKeys,
  scholarshipNominationService as api,
  type Nominee,
} from "../../../services/scholarshipNomination.service";
import { campaignKeys } from "../../../services/campaign.service";
import { scholarshipAwardKeys } from "../../../services/scholarshipAward.service";
import { ROUTES } from "../../../routes/routePaths";
import { BATCH_STATUS_COLORS, BATCH_STATUS_LABELS, type VerificationBatchStatus } from "../../../types/dossierVerification";

type NomineeRow = Nominee & { reviewItemId: string | null };
type ReviewState = { batchId: string; action: "ACCEPT" | "REQUEST_REVISION"; itemId?: string; reason: string };

function formatClassDisplay(gradeLevel?: string | null, className?: string | null): string {
  const gradeLabel = gradeLevel ? gradeLevel.replace(/^GRADE_/, "Khối ") : null;
  if (className && gradeLabel) return `${className} (${gradeLabel})`;
  return className || gradeLabel || "—";
}

function renderDossierReviewStatus(row: NomineeRow) {
  if (row.handoverStatus === "ADMIN_REVISION_REQUIRED") {
    return (
      <div className="space-y-0.5">
        <Tag color="warning" className="m-0 font-medium">Yêu cầu chỉnh sửa</Tag>
        {row.adminRevisionReason && (
          <div className="text-xs text-amber-700 max-w-xs whitespace-normal">{row.adminRevisionReason}</div>
        )}
      </div>
    );
  }
  if (row.handoverStatus === "ADMIN_ACCEPTED" || row.status === "DOSSIER_VERIFIED" || row.status === "APPROVED") {
    return <Tag color="success" className="m-0 font-medium">Đã chấp nhận</Tag>;
  }
  if (row.status === "REJECTED") {
    return <Tag color="error" className="m-0 font-medium">Từ chối</Tag>;
  }
  if (row.status === "WITHDRAWN") {
    return <Tag className="m-0 font-medium">Đã rút</Tag>;
  }
  if (row.status === "DRAFT") {
    return <Tag className="m-0 font-medium">Bản nháp (trường chưa gửi)</Tag>;
  }
  if (row.handoverStatus === "ADMIN_REVIEWING") {
    return <Tag color="processing" className="m-0 font-medium">Đang kiểm tra</Tag>;
  }
  return <Tag color="blue" className="m-0 font-medium">Chờ kiểm tra</Tag>;
}

export default function AdminSchoolNominationListPage() {
  const { campaignId = "", organizationId = "" } = useParams<{
    campaignId: string;
    organizationId: string;
  }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const [review, setReview] = useState<ReviewState | null>(null);
  const [preview, setPreview] = useState<PreviewableFile | null>(null);

  const detail = useQuery({
    queryKey: nominationKeys.adminSchool(campaignId, organizationId),
    queryFn: () => api.adminSchool(campaignId, organizationId),
    enabled: Boolean(campaignId && organizationId),
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: nominationKeys.adminSchool(campaignId, organizationId) }),
      queryClient.invalidateQueries({ queryKey: nominationKeys.adminOverview(campaignId) }),
      queryClient.invalidateQueries({ queryKey: nominationKeys.quotas(campaignId) }),
      queryClient.invalidateQueries({ queryKey: nominationKeys.campaigns }),
      queryClient.invalidateQueries({ queryKey: campaignKeys.adminDetail(campaignId) }),
      queryClient.invalidateQueries({ queryKey: scholarshipAwardKeys.nominationReadiness(campaignId) }),
    ]);
  };

  const startReview = useMutation({
    mutationFn: (batchId: string) => api.reviewBatch(batchId, "START"),
    onSuccess: async () => {
      message.success("Đã chuyển danh sách sang trạng thái Đang kiểm tra.");
      await refreshAll();
    },
    onError: (err: Error) => message.error(err.message || "Không thể bắt đầu kiểm tra"),
  });

  const submitReview = useMutation({
    mutationFn: ({ batchId, action, reason, itemId }: ReviewState) =>
      api.reviewBatch(batchId, action, reason.trim(), itemId),
    onSuccess: async (result, variables) => {
      if (result.failedCount) {
        message.warning("Một số hồ sơ chưa được chấp nhận. Vui lòng kiểm tra lại danh sách.");
      } else {
        message.success(variables.action === "ACCEPT" ? "Đã nghiệm thu danh sách đề cử" : "Đã gửi yêu cầu chỉnh sửa");
      }
      setReview(null);
      await refreshAll();
    },
    onError: (err: Error) => message.error(err.message || "Không thể xử lý xét duyệt"),
  });

  const openDocumentPreview = async (doc: { storageKey: string; originalFileName: string | null }) => {
    try {
      const { url } = await api.getFileUrl(doc.storageKey);
      setPreview({ url, fileName: doc.originalFileName || "Công văn xác nhận.pdf" });
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Không thể mở công văn xác nhận");
    }
  };

  const backToCampaignUrl = `/admin/campaigns/${campaignId}?tab=nominations`;

  if (detail.isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton active paragraph={{ rows: 8 }} />
      </div>
    );
  }

  if (detail.isError || !detail.data) {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-4">
        <Alert
          type="error"
          showIcon
          title="Không tải được danh sách đề cử của nhà trường"
          description={detail.error instanceof Error ? detail.error.message : "Vui lòng kiểm tra lại đường dẫn hoặc thử lại."}
        />
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(backToCampaignUrl)}>
          Quay lại danh sách đề cử
        </Button>
      </div>
    );
  }

  const data = detail.data;
  const nominees = data.nominees ?? [];
  const submissions = data.submissions ?? [];
  const latest = submissions[0] ?? null;

  const acceptedCount =
    data.acceptedCount ??
    nominees.filter(
      (row) => row.handoverStatus === "ADMIN_ACCEPTED" || row.status === "DOSSIER_VERIFIED" || row.status === "APPROVED"
    ).length;
  const releasedSlots =
    data.releasedSlots ?? submissions.reduce((sum, s) => sum + (s.releasedSlots || 0), 0);

  const reviewable = Boolean(
    latest &&
      (nominees.some((row) => row.reviewItemId) ||
        (latest.count === 0 && ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING"].includes(latest.status)))
  );

  const columns: ColumnsType<NomineeRow> = [
    {
      title: "STT",
      key: "stt",
      width: 68,
      align: "center",
      render: (_, __, index) => <span className="font-semibold text-slate-600 tabular-nums">{index + 1}</span>,
    },
    {
      title: "Họ và tên",
      dataIndex: "fullName",
      key: "fullName",
      render: (fullName: string, row) => {
        const dossierUrl = `/admin/campaigns/${campaignId}/nomination-schools/${organizationId}/nominees/${row.id}`;
        return (
          <div>
            <Link
              to={dossierUrl}
              className="font-bold text-[#163B40] hover:text-[#0D9488] transition-colors text-sm"
            >
              {fullName}
            </Link>
            {row.applicationCode && (
              <div className="font-mono text-xs text-[#64748B] mt-0.5">{row.applicationCode}</div>
            )}
          </div>
        );
      },
    },
    {
      title: "Lớp",
      key: "class",
      width: 170,
      render: (_, row) => (
        <span className="text-sm text-[#163B40] font-medium">
          {formatClassDisplay(row.gradeLevel, row.className)}
        </span>
      ),
    },
    {
      title: "Trạng thái xét duyệt",
      key: "reviewStatus",
      width: 240,
      render: (_, row) => renderDossierReviewStatus(row),
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 250,
      align: "right",
      render: (_, row) => {
        const dossierUrl = `/admin/campaigns/${campaignId}/nomination-schools/${organizationId}/nominees/${row.id}`;
        return (
          <Space wrap size="small">
            <Button
              size="small"
              icon={<EyeOutlined />}
              className="rounded-lg"
              onClick={() => navigate(dossierUrl)}
            >
              Xem hồ sơ
            </Button>
            {latest && row.reviewItemId && (
              <Button
                size="small"
                icon={<EditOutlined />}
                className="rounded-lg text-amber-700 border-amber-300 hover:text-amber-600 hover:border-amber-400"
                onClick={() =>
                  setReview({
                    batchId: latest.id,
                    itemId: row.reviewItemId!,
                    action: "REQUEST_REVISION",
                    reason: "",
                  })
                }
              >
                Yêu cầu chỉnh sửa
              </Button>
            )}
          </Space>
        );
      },
    },
  ];

  const batchStatusKey = (latest?.status || "") as VerificationBatchStatus;

  return (
    <div className="flex flex-col gap-5 w-full pb-10 min-w-0">
      <AdminPageHero
        icon={<BankOutlined />}
        title={data.organizationName}
        crumb={data.organizationName}
        parents={[
          { label: "Chiến dịch", to: ROUTES.ADMIN.CAMPAIGNS },
          { label: data.campaign.title, to: backToCampaignUrl },
        ]}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1 text-xs sm:text-sm text-[#64748B]">
            <span>
              Chiến dịch: <strong className="text-[#163B40]">{data.campaign.title}</strong>
            </span>
          </div>
        }
        extra={
          <Space wrap>
            <Button icon={<ArrowLeftOutlined />} className="rounded-xl" onClick={() => navigate(backToCampaignUrl)}>
              Danh sách các trường
            </Button>
            <Button
              icon={<ReloadOutlined spin={detail.isFetching} />}
              className="rounded-xl"
              onClick={() => detail.refetch()}
            >
              Làm mới
            </Button>
          </Space>
        }
      />

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <AdminKpiCard
          title="Hạn mức phân bổ"
          value={`${data.quota} suất`}
          icon={<FileProtectOutlined />}
          detail="Chỉ tiêu giao cho nhà trường"
          variant="sky"
        />
        <AdminKpiCard
          title="Đã đề cử"
          value={`${data.used} học sinh`}
          icon={<TeamOutlined />}
          detail={`Còn trống: ${Math.max(0, data.quota - data.used)} suất`}
          variant="teal"
        />
        <AdminKpiCard
          title="Suất trả lại"
          value={`${releasedSlots} suất`}
          icon={<UndoOutlined />}
          detail="Hoàn lại quỹ phân bổ chiến dịch"
          variant="amber"
        />
        <AdminKpiCard
          title="Đã chấp nhận"
          value={`${acceptedCount} hồ sơ`}
          icon={<CheckCircleOutlined />}
          detail="Hồ sơ đã được Admin nghiệm thu"
          variant="mint"
        />
      </div>

      {/* Submission & Confirmation Letter Card */}
      <div className="rounded-2xl border border-[#D6E5E2] bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-[#163B40] text-base">Thông tin đợt gửi & Công văn xác nhận</span>
              {latest ? (
                <>
                  <Tag color="cyan" className="m-0 font-semibold rounded-full px-2.5">
                    Phiên bản V{latest.version}
                  </Tag>
                  <Tag
                    color={BATCH_STATUS_COLORS[batchStatusKey] || "default"}
                    className="m-0 font-medium rounded-full px-2.5"
                  >
                    {BATCH_STATUS_LABELS[batchStatusKey] || latest.status}
                  </Tag>
                </>
              ) : (
                <Tag className="m-0 rounded-full px-2.5">Nhà trường chưa gửi công văn</Tag>
              )}
            </div>

            {latest ? (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs sm:text-sm text-[#64748B]">
                <span>
                  Mã đợt gửi: <strong className="font-mono text-[#163B40]">{latest.batchCode}</strong>
                </span>
                <span>
                  Ngày gửi:{" "}
                  <strong className="text-[#163B40]">
                    {latest.submittedAt ? dayjs(latest.submittedAt).format("DD/MM/YYYY HH:mm") : "—"}
                  </strong>
                </span>
                <span>
                  Công văn xác nhận:{" "}
                  <strong className="text-[#0F766E]">
                    {latest.confirmationDocument?.originalFileName || "Công văn xác nhận.pdf"}
                  </strong>
                </span>
              </div>
            ) : (
              <p className="text-xs sm:text-sm text-[#64748B] m-0">
                Nhà trường hiện chưa nộp danh sách chính thức kèm công văn xác nhận có dấu cho chiến dịch này.
              </p>
            )}

            {latest?.submissionNote && (
              <div className="text-xs text-slate-600 bg-[#F5FAF9] border border-[#D6E5E2] rounded-xl px-3.5 py-2 mt-2">
                <strong className="text-[#163B40]">Ghi chú từ nhà trường:</strong> {latest.submissionNote}
              </div>
            )}
          </div>

          {latest && (
            <Space wrap>
              {latest.confirmationDocument?.storageKey && (
                <Button
                  icon={<FilePdfOutlined />}
                  className="rounded-xl font-medium border-[#0D9488] text-[#0F766E] hover:text-[#0D9488]"
                  onClick={() => openDocumentPreview(latest.confirmationDocument)}
                >
                  Xem công văn xác nhận
                </Button>
              )}

              {latest.status === "SUBMITTED_TO_ADMIN" && (
                <Button
                  icon={<PlayCircleOutlined />}
                  loading={startReview.isPending}
                  className="rounded-xl"
                  onClick={() => startReview.mutate(latest.id)}
                >
                  Bắt đầu kiểm tra
                </Button>
              )}

              {reviewable && (
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  className="rounded-xl font-semibold bg-[#0D9488] hover:bg-[#0F766E]"
                  onClick={() => setReview({ batchId: latest.id, action: "ACCEPT", reason: "" })}
                >
                  Chấp nhận danh sách
                </Button>
              )}

              {reviewable && latest.count === 0 && (
                <Button
                  icon={<EditOutlined />}
                  className="rounded-xl text-amber-700 border-amber-300"
                  onClick={() => setReview({ batchId: latest.id, action: "REQUEST_REVISION", reason: "" })}
                >
                  Yêu cầu chỉnh sửa
                </Button>
              )}
            </Space>
          )}
        </div>

        {submissions.length > 1 && (
          <div className="pt-3 border-t border-[#F0F8F6] flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#64748B] font-medium">Các phiên bản công văn trước:</span>
            {submissions.slice(1).map((sub) => (
              <Button
                key={sub.id}
                size="small"
                icon={<FilePdfOutlined />}
                className="rounded-lg"
                onClick={() => openDocumentPreview(sub.confirmationDocument)}
              >
                Công văn lần {sub.version} ({sub.submittedAt ? dayjs(sub.submittedAt).format("DD/MM/YYYY") : sub.batchCode})
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* Student List Table */}
      <AdminTableCard>
        <div className="p-4 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#163B40] m-0">
              Danh sách học sinh được đề cử ({nominees.length})
            </h3>
          </div>
          <div className="w-full overflow-x-auto rounded-xl border border-[#D6E5E2]">
            <Table<NomineeRow>
              rowKey="id"
              dataSource={nominees}
              columns={columns}
              pagination={nominees.length > 20 ? { pageSize: 20, showSizeChanger: false } : false}
              locale={{ emptyText: "Nhà trường chưa thêm học sinh nào vào danh sách đề cử." }}
            />
          </div>
        </div>
      </AdminTableCard>

      <Modal
        open={Boolean(review)}
        title={review?.action === "ACCEPT" ? "Chấp nhận danh sách đề cử" : "Yêu cầu nhà trường chỉnh sửa"}
        onCancel={() => setReview(null)}
        confirmLoading={submitReview.isPending}
        okText="Xác nhận"
        cancelText="Hủy"
        okButtonProps={{ disabled: (review?.reason.trim().length ?? 0) < 5 }}
        onOk={() => {
          if (review) submitReview.mutate(review);
        }}
      >
        {review?.action === "ACCEPT" && (
          <Alert
            className="mb-3"
            type="info"
            showIcon
            title="Thao tác này ghi nhận nghiệm thu danh sách đề cử chính thức của nhà trường."
          />
        )}
        <Input.TextArea
          aria-label="Lý do"
          placeholder="Nhập lý do nghiệm thu hoặc nội dung yêu cầu chỉnh sửa (tối thiểu 5 ký tự)"
          rows={3}
          maxLength={1000}
          value={review?.reason || ""}
          onChange={(e) => setReview((cur) => cur && { ...cur, reason: e.target.value })}
        />
      </Modal>

      <DocumentPreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
