import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Descriptions, Empty, Input, Modal, Space, Statistic, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs from "dayjs";
import { CheckCircleOutlined, LockOutlined, ReloadOutlined, SafetyCertificateOutlined, UnlockOutlined } from "@ant-design/icons";
import type { ScholarshipCampaign } from "../../../../types/campaign";
import { formatVND } from "../../../../types/payment";
import { campaignKeys } from "../../../../services/campaign.service";
import { scholarshipAwardKeys, scholarshipAwardService } from "../../../../services/scholarshipAward.service";
import type { NominationAwardCandidate, NominationAwardReadiness } from "../../../../services/scholarshipAward.service";

const { Text, Title } = Typography;

interface Props {
  campaignId: string;
  campaign: ScholarshipCampaign;
}

const statusLabels: Record<string, string> = {
  ACCEPTED: "Đã hoàn tất",
  REVISION_REQUIRED: "Yêu cầu chỉnh sửa",
  SUBMITTED: "Đã gửi",
  NOT_STARTED: "Chưa hoàn tất",
};

export function CampaignNominationAwardPanel({ campaignId, campaign }: Props) {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState("");
  const readiness = useQuery({
    queryKey: scholarshipAwardKeys.nominationReadiness(campaignId),
    queryFn: () => scholarshipAwardService.getNominationAwardReadiness(campaignId),
    enabled: Boolean(campaignId),
  });
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: scholarshipAwardKeys.nominationReadiness(campaignId) }),
      queryClient.invalidateQueries({ queryKey: scholarshipAwardKeys.all }),
      queryClient.invalidateQueries({ queryKey: campaignKeys.adminDetail(campaignId) }),
      queryClient.invalidateQueries({ queryKey: campaignKeys.all }),
    ]);
  };
  const lockMutation = useMutation({
    mutationFn: () => scholarshipAwardService.createAndLockNominationAwardBatch(campaignId),
    onSuccess: async () => { message.success("Đã chốt danh sách toàn chiến dịch và khóa ngân sách."); await refresh(); },
    onError: (error: any) => message.error(error.message || "Không thể chốt danh sách."),
  });
  const grantMutation = useMutation({
    mutationFn: (batchId: string) => scholarshipAwardService.executeBulkDisbursement(batchId, { isConfirmed: true }),
    onSuccess: async (result) => {
      message.success(`Đã cấp ${result.successCount} suất học bổng đồng loạt.`);
      await refresh();
    },
    onError: (error: any) => message.error(error.message || "Không thể cấp học bổng."),
  });
  const unlockMutation = useMutation({
    mutationFn: (batchId: string) => scholarshipAwardService.unlockOrCancelAwardBatch(batchId, { reason: unlockReason.trim() }),
    onSuccess: async () => {
      message.success("Đã mở khóa danh sách và hoàn lại ngân sách đã khóa.");
      setUnlockOpen(false);
      setUnlockReason("");
      await refresh();
    },
    onError: (error: any) => message.error(error.message || "Không thể mở khóa danh sách."),
  });

  const data = readiness.data;
  const scopeLabels = useMemo(() => {
    const values = [
      ...(campaign.scopeDetail?.categories || []).map((item) => `Danh mục: ${item.name}`),
      ...(campaign.scopeDetail?.subjects || []).map((item) => `Môn học: ${item.name}`),
      ...(campaign.scopeDetail?.courses || []).map((item) => `Khóa học: ${item.title}`),
    ];
    if (values.length) return values.join(" · ");
    const hasConfiguredScope = [
      campaign.scope?.categoryIds,
      campaign.scope?.subjectIds,
      campaign.scope?.courseIds,
    ].some((ids) => Boolean(ids?.length));
    return hasConfiguredScope ? "Phạm vi theo cấu hình lịch sử của chiến dịch" : "Mọi khóa học hỗ trợ thanh toán học bổng trên Edunity";
  }, [campaign.scope, campaign.scopeDetail]);

  const studentColumns: ColumnsType<NominationAwardCandidate> = [
    { title: "Học sinh", dataIndex: "fullName", key: "fullName", render: (name, row) => <div><Text strong>{name}</Text><br /><Text type="secondary">{row.applicationCode}</Text></div> },
    { title: "Lớp", key: "class", render: (_, row) => [row.gradeLevel?.replace(/^GRADE_/, "Khối "), row.className].filter(Boolean).join(" · ") || "—" },
    {
      title: "Điều kiện nhận học bổng",
      key: "eligibility",
      render: (_, row) => {
        const eligible = row.eligibleForAward !== undefined ? row.eligibleForAward : row.accountLinkStatus === "VERIFIED";
        return (
          <Tag color={eligible ? "green" : "red"}>
            {eligible ? "Đủ điều kiện cấp" : row.ineligibleReason || "Chưa đủ điều kiện cấp"}
          </Tag>
        );
      },
    },
    { title: "Giá trị suất", dataIndex: "awardAmount", key: "amount", align: "right", render: (amount) => formatVND(amount) },
    { title: "Mã học bổng", dataIndex: "scholarshipCode", key: "code", render: (code) => code || "Chưa cấp" },
  ];
  const schoolColumns: ColumnsType<NominationAwardReadiness["schools"][number]> = [
    { title: "Trường", dataIndex: "organizationName", key: "school", render: (name, row) => <div><Text strong>{name}</Text><br /><Text type="secondary">Hạn mức {row.quota}</Text></div> },
    { title: "Học sinh đề cử", dataIndex: "nominatedCount", key: "nominatedCount", align: "center" },
    { title: "Đã chấp nhận", dataIndex: "acceptedCount", key: "acceptedCount", align: "center" },
    { title: "Trả / thu hồi", key: "returned", align: "center", render: (_, row) => row.returnedSlots + row.reclaimedSlots },
    { title: "Trạng thái", dataIndex: "status", key: "status", render: (status, row) => <Tag color={row.complete ? "green" : status === "REVISION_REQUIRED" ? "orange" : "blue"}>{statusLabels[status] || status}</Tag> },
  ];

  if (readiness.isLoading) return <Card loading />;
  if (readiness.isError || !data) return <Alert type="error" showIcon message="Không tải được điều kiện cấp học bổng." action={<Button onClick={() => readiness.refetch()}>Thử lại</Button>} />;

  const grantStart = data.batch?.disbursedAt ? dayjs(data.batch.disbursedAt) : dayjs();
  const grantEnd = grantStart.add(data.validityDays, "day");
  const canOffer = Boolean(data.batch && data.canGrant && !data.completed);
  const ineligibleDossiers =
    data.ineligibleDossiers ??
    data.candidates
      .filter((c) => (c.eligibleForAward !== undefined ? !c.eligibleForAward : c.accountLinkStatus !== "VERIFIED"))
      .map((c) => ({
        applicationId: c.applicationId,
        applicationCode: c.applicationCode,
        fullName: c.fullName,
        organizationId: c.organizationId,
        organizationName: c.organizationName,
        gradeLevel: c.gradeLevel,
        className: c.className,
        reason: c.ineligibleReason || "Tài khoản học sinh chưa xác minh quyền sở hữu hoặc chưa kích hoạt",
      }));

  return (
    <div className="space-y-4">
      <Card size="small" className="border-teal-100">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Title level={5} className="!mb-1">Chốt và cấp học bổng toàn chiến dịch</Title>
            <Text type="secondary">Chỉ gồm học sinh được trường đề cử, Admin chấp nhận và đã xác minh tài khoản.</Text>
          </div>
          <Space wrap>
            <Button icon={<ReloadOutlined />} onClick={() => readiness.refetch()} loading={readiness.isFetching}>Làm mới</Button>
            {data.canLock && <Button type="primary" icon={<LockOutlined />} loading={lockMutation.isPending} onClick={() => lockMutation.mutate()}>
              {data.batch?.status === "DRAFT" ? "Chốt lại danh sách và khóa ngân sách" : "Chốt danh sách và khóa ngân sách"}
            </Button>}
            {canOffer && <>
              <Button danger icon={<UnlockOutlined />} onClick={() => setUnlockOpen(true)}>Mở khóa trước khi cấp</Button>
              <Button type="primary" icon={<SafetyCertificateOutlined />} loading={grantMutation.isPending} onClick={() => Modal.confirm({
                title: "Cấp học bổng đồng loạt?",
                content: `Thao tác này sẽ cấp ${data.totalStudents} suất với tổng giá trị ${formatVND(data.totalAllocatedAmount)}. Sau khi hoàn tất, danh sách không thể mở khóa hoặc chỉnh sửa.`,
                okText: "Cấp học bổng",
                cancelText: "Kiểm tra lại",
                onOk: () => grantMutation.mutateAsync(data.batch!.id),
              })}>Cấp học bổng đồng loạt</Button>
            </>}
          </Space>
        </div>
      </Card>

      {data.completed && <Alert type="success" showIcon icon={<CheckCircleOutlined />} message="Đợt cấp học bổng đã hoàn tất" description={`Đã cấp ${data.batch?.disbursementSummary?.successCount ?? data.totalStudents}/${data.batch?.disbursementSummary?.totalTarget ?? data.totalStudents} học bổng. Danh sách đã khóa vĩnh viễn.`} />}
      {!data.ready && !data.completed && <Alert type="warning" showIcon message="Chưa đủ điều kiện chốt danh sách" description={<ul className="mb-0 list-disc pl-5">{data.conditions.map((condition, index) => <li key={`${condition.code}-${condition.organizationId || "campaign"}-${index}`}>{condition.message}</li>)}</ul>} />}
      {!data.completed && ineligibleDossiers.length > 0 && (
        <Card
          size="small"
          className="border-amber-200 bg-amber-50/40"
          title={<span className="text-amber-900 font-bold">Hồ sơ chưa đủ điều kiện nhận học bổng ({ineligibleDossiers.length})</span>}
        >
          <Table
            rowKey="applicationId"
            size="small"
            pagination={false}
            dataSource={ineligibleDossiers}
            columns={[
              {
                title: "Học sinh",
                dataIndex: "fullName",
                key: "fullName",
                render: (name: string, row) => (
                  <div>
                    <Text strong>{name}</Text>
                    {row.applicationCode && <div className="text-xs text-slate-500 font-mono">{row.applicationCode}</div>}
                  </div>
                ),
              },
              { title: "Trường", dataIndex: "organizationName", key: "organizationName" },
              {
                title: "Lớp",
                key: "class",
                render: (_, row) =>
                  [row.gradeLevel?.replace(/^GRADE_/, "Khối "), row.className].filter(Boolean).join(" · ") || "—",
              },
              {
                title: "Lý do chưa đủ điều kiện",
                dataIndex: "reason",
                key: "reason",
                render: (reason: string) => <Tag color="warning" className="whitespace-normal">{reason}</Tag>,
              },
            ]}
          />
        </Card>
      )}
      {data.batch && !data.completed && data.batch.status === "DRAFT" && <Alert type="info" showIcon message="Danh sách đã mở khóa" description="Ngân sách đã được hoàn lại đúng một lần. Sau khi cập nhật điều kiện đề cử, Admin có thể chốt lại danh sách." />}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Card size="small"><Statistic title="Trường hoàn tất" value={data.completedSchools} suffix={`/ ${data.totalSchools}`} /></Card>
        <Card size="small"><Statistic title="Học sinh" value={data.totalStudents} /></Card>
        <Card size="small"><Statistic title="Giá trị mỗi suất" value={formatVND(data.awardAmountPerStudent)} /></Card>
        <Card size="small"><Statistic title="Tổng giá trị" value={formatVND(data.totalAllocatedAmount)} /></Card>
        <Card size="small"><Statistic title="Ngân sách còn lại" value={formatVND(data.availableFund)} /></Card>
      </div>

      <Card size="small" title="Thông tin quyền lợi học bổng">
        <Descriptions size="small" column={{ xs: 1, md: 2, xl: 3 }}>
          <Descriptions.Item label="Bắt đầu">{grantStart.format("DD/MM/YYYY")}{!data.batch?.disbursedAt && " (dự kiến)"}</Descriptions.Item>
          <Descriptions.Item label="Thời hạn">{data.validityDays} ngày · đến {grantEnd.format("DD/MM/YYYY")}</Descriptions.Item>
          <Descriptions.Item label="Phạm vi áp dụng">{scopeLabels}</Descriptions.Item>
        </Descriptions>
      </Card>

      <Card size="small" title="Tiến độ các trường">
        {data.schools.length ? <Table rowKey="organizationId" size="small" pagination={false} columns={schoolColumns} dataSource={data.schools} expandable={{
          rowExpandable: (school) => data.candidates.some((candidate) => candidate.organizationId === school.organizationId),
          expandedRowRender: (school) => <Table rowKey="applicationId" size="small" pagination={false} columns={studentColumns} dataSource={data.candidates.filter((candidate) => candidate.organizationId === school.organizationId)} />,
        }} /> : <Empty description="Chiến dịch chưa có trường được phân bổ hoặc hoàn tất hạn mức." />}
      </Card>

      <Modal
        title="Mở khóa danh sách đã chốt"
        open={unlockOpen}
        okText="Mở khóa và hoàn ngân sách"
        cancelText="Đóng"
        confirmLoading={unlockMutation.isPending}
        okButtonProps={{ disabled: unlockReason.trim().length < 5 }}
        onCancel={() => { setUnlockOpen(false); setUnlockReason(""); }}
        onOk={() => data.batch && unlockMutation.mutate(data.batch.id)}
      >
        <p>Chỉ mở khóa trước khi cấp học bổng. Danh sách và lý do sẽ được lưu vào lịch sử kiểm toán.</p>
        <Input.TextArea rows={4} maxLength={500} value={unlockReason} onChange={(event) => setUnlockReason(event.target.value)} placeholder="Nhập lý do cụ thể (tối thiểu 5 ký tự)" />
      </Modal>
    </div>
  );
}

export default CampaignNominationAwardPanel;
