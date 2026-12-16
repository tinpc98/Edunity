import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Select, Space, Table, Tag, message } from "antd";
import { DeleteOutlined, PlusOutlined, SaveOutlined } from "@ant-design/icons";
import { nominationKeys, scholarshipNominationService as api } from "../../../../services/scholarshipNomination.service";
import { verificationOrganizationService } from "../../../../services/verificationOrganization.service";

type Row = { organizationId: string; organizationName: string | null; quota: number; used: number; locked: boolean;
  reclaimedSlots: number; reclaimableSlots: number };

/** Admin assigns how many students each school/agency may nominate in this campaign. */
export function NominationQuotaSection({ campaignId }: { campaignId: string }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<{ rows: Row[]; version: number } | null>(null);
  const [pickedOrg, setPickedOrg] = useState<string>();
  const [reason, setReason] = useState("");
  const [useReturnedSlots, setUseReturnedSlots] = useState(false);
  const [reclaiming, setReclaiming] = useState<{ row: Row; reason: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: nominationKeys.quotas(campaignId),
    queryFn: () => api.getQuotas(campaignId),
  });
  // Unsaved edits win; otherwise show what the server holds
  const rows: Row[] = draft?.rows ?? data?.quotas ?? [];
  const setRows = (nextRows: Row[]) => {
    if (data) setDraft({ rows: nextRows, version: draft?.version ?? data.version });
  };

  const { data: orgs } = useQuery({
    queryKey: ["nomination", "activeOrganizations"],
    queryFn: () => verificationOrganizationService.listOrganizations({ status: "ACTIVE", limit: 100 }),
  });

  const save = useMutation({
    mutationFn: ({ version, returned }: { version: number; returned: boolean }) => api.setQuotas(
      campaignId, rows.map((r) => ({ organizationId: r.organizationId, quota: r.quota })), version, reason.trim(), returned
    ),
    onSuccess: (res) => {
      queryClient.setQueryData(nominationKeys.quotas(campaignId), res);
      setDraft(null);
      setReason("");
      setUseReturnedSlots(false);
      void queryClient.invalidateQueries({ queryKey: nominationKeys.adminOverview(campaignId) });
      void queryClient.invalidateQueries({ queryKey: nominationKeys.campaigns });
      message.success("Đã lưu hạn mức đề cử");
    },
    onError: (err: any) => message.error(err?.message || "Không lưu được hạn mức"),
  });
  const reclaim = useMutation({
    mutationFn: ({ row, reason: note }: { row: Row; reason: string }) => api.reclaimQuota(campaignId, row.organizationId, data!.version, note),
    onSuccess: (response) => {
      queryClient.setQueryData(nominationKeys.quotas(campaignId), response);
      setReclaiming(null);
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: nominationKeys.adminOverview(campaignId) });
      void queryClient.invalidateQueries({ queryKey: nominationKeys.campaigns });
      void queryClient.invalidateQueries({ queryKey: nominationKeys.nominees(campaignId) });
      message.success("Đã thu hồi các suất trống");
    },
    onError: (err: Error) => message.error(err.message),
  });

  const total = rows.reduce((sum, r) => sum + (r.quota || 0), 0);
  const officialSlots = data?.officialSlots ?? 0;
  const returns = data?.returnedSlotsAvailable ?? 0;
  const canEdit = Boolean(data?.canAdjust && (!data.isOverdue || returns > 0));
  const increase = total - (data?.totalQuota ?? 0);
  const canChooseReturn = increase > 0 && increase <= returns;
  const minimumReturned = Math.max(0, increase - ((data?.remainingSlots ?? 0) - returns));
  const useReturn = canChooseReturn && useReturnedSlots;
  const needsReason = useReturn || minimumReturned > 0;
  const available = (orgs?.items || []).filter((o) => !rows.some((r) => r.organizationId === o._id));

  const addOrg = () => {
    const org = orgs?.items.find((o) => o._id === pickedOrg);
    if (!org) return;
    setRows([...rows, { organizationId: org._id, organizationName: org.name, quota: 1, used: 0, locked: false,
      reclaimedSlots: 0, reclaimableSlots: 0 }]);
    setPickedOrg(undefined);
  };

  return (
    <div className="space-y-4 pt-3">
      <Alert
        type="info"
        showIcon
        title={!data?.isFundingEnded ? "Mở phân bổ sau khi kết thúc gây quỹ"
          : data.isOverdue ? "Đã quá hạn gửi danh sách"
          : data.canAdjust ? `Đã phân bổ ${total}/${officialSlots} suất` : "Hạn mức đã khóa"}
        description={data?.isFundingEnded ? `Còn ${data.remainingSlots} suất. ${returns} suất đã trả hoặc thu hồi có thể phân bổ lại.` : undefined}
      />
      <Space wrap>
        <Select
          className="min-w-[320px]"
          placeholder="Chọn đơn vị đề cử (trường/cơ quan đang hoạt động)"
          value={pickedOrg}
          disabled={!canEdit}
          onChange={setPickedOrg}
          showSearch
          optionFilterProp="label"
          options={available.map((o) => ({ value: o._id, label: `${o.name} (${o.code})` }))}
        />
        <Button icon={<PlusOutlined />} disabled={!canEdit || !pickedOrg} onClick={addOrg}>
          Thêm đơn vị
        </Button>
        <Button
          type="primary"
          icon={<SaveOutlined />}
          loading={save.isPending}
          disabled={!canEdit || !draft || total > officialSlots || (needsReason && reason.trim().length < 5)}
          onClick={() => { if (draft) save.mutate({ version: draft.version, returned: useReturn }); }}
        >
          Lưu hạn mức
        </Button>
      </Space>
      {canEdit && canChooseReturn && <Checkbox checked={useReturnedSlots}
        onChange={(event) => setUseReturnedSlots(event.target.checked)}>Dùng suất đã trả hoặc thu hồi</Checkbox>}
      {canEdit && needsReason && <Input.TextArea rows={2} value={reason} maxLength={1000} aria-label="Lý do điều chuyển"
        placeholder="Lý do điều chuyển suất đã trả hoặc thu hồi" onChange={(event) => setReason(event.target.value)} />}
      {draft && <Button onClick={() => { setDraft(null); void queryClient.invalidateQueries({ queryKey: nominationKeys.quotas(campaignId) }); }}>Tải lại hạn mức</Button>}
      {canEdit && total > officialSlots && <Alert type="error" showIcon message="Tổng hạn mức vượt quá số suất theo ngân sách thực nhận" />}
      <Table<Row>
        rowKey="organizationId"
        loading={isLoading}
        dataSource={rows}
        pagination={false}
        columns={[
          { title: "Đơn vị đề cử", dataIndex: "organizationName" },
          {
            title: "Hạn mức (suất)",
            key: "quota",
            width: 160,
            render: (_, r) => (
              <InputNumber
                disabled={!canEdit || r.locked}
                title={r.locked ? "Đơn vị đã gửi danh sách" : undefined}
                min={data?.isOverdue ? r.quota : r.used}
                precision={0}
                value={r.quota}
                onChange={(v) => setRows(rows.map((x) => (x.organizationId === r.organizationId ? { ...x, quota: Number(v) || 0 } : x)))}
              />
            ),
          },
          { title: "Đã đề cử", dataIndex: "used", width: 110, align: "center" },
          { title: "Thu hồi", key: "reclaim", render: (_, row) =>
            <Space wrap>
              {row.reclaimedSlots > 0 && <Tag>{row.reclaimedSlots} suất đã thu hồi</Tag>}
              {row.reclaimableSlots > 0 && <Button size="small" onClick={() => setReclaiming({ row, reason: "" })}>
                Thu hồi {row.reclaimableSlots} suất
              </Button>}
            </Space> },
          {
            title: "",
            key: "remove",
            width: 60,
            render: (_, r) => (
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={!canEdit || data?.isOverdue || r.locked || r.used > 0}
                title={r.locked ? "Đơn vị đã gửi danh sách" : r.used > 0 ? "Đơn vị đã đề cử học sinh" : "Bỏ đơn vị"}
                onClick={() => setRows(rows.filter((x) => x.organizationId !== r.organizationId))}
              />
            ),
          },
        ]}
      />
      <Modal open={Boolean(reclaiming)} title={`Thu hồi ${reclaiming?.row.reclaimableSlots ?? 0} suất trống`}
        onCancel={() => setReclaiming(null)} confirmLoading={reclaim.isPending} okText="Thu hồi"
        okButtonProps={{ disabled: (reclaiming?.reason.trim().length ?? 0) < 5 }}
        onOk={() => { if (reclaiming) reclaim.mutate(reclaiming); }}>
        <p>{reclaiming?.row.organizationName}</p>
        <Input.TextArea rows={3} aria-label="Lý do thu hồi" placeholder="Lý do thu hồi" maxLength={1000}
          value={reclaiming?.reason || ""} onChange={(event) => setReclaiming((current) => current && { ...current, reason: event.target.value })} />
      </Modal>
    </div>
  );
}
