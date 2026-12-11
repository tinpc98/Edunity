import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, InputNumber, Select, Space, Table, message } from "antd";
import { DeleteOutlined, PlusOutlined, SaveOutlined } from "@ant-design/icons";
import { nominationKeys, scholarshipNominationService as api } from "../../../../services/scholarshipNomination.service";
import { verificationOrganizationService } from "../../../../services/verificationOrganization.service";

type Row = { organizationId: string; organizationName: string | null; quota: number; used: number };

/** Admin assigns how many students each school/agency may nominate in this campaign. */
export function NominationQuotaSection({ campaignId }: { campaignId: string }) {
  const queryClient = useQueryClient();
  const [draft, setRows] = useState<Row[] | null>(null);
  const [pickedOrg, setPickedOrg] = useState<string>();

  const { data, isLoading } = useQuery({
    queryKey: nominationKeys.quotas(campaignId),
    queryFn: () => api.getQuotas(campaignId),
  });
  // Unsaved edits win; otherwise show what the server holds
  const rows: Row[] = draft ?? data?.quotas ?? [];

  const { data: orgs } = useQuery({
    queryKey: ["nomination", "activeOrganizations"],
    queryFn: () => verificationOrganizationService.listOrganizations({ status: "ACTIVE", limit: 100 }),
  });

  const save = useMutation({
    mutationFn: () => api.setQuotas(campaignId, rows.map((r) => ({ organizationId: r.organizationId, quota: r.quota }))),
    onSuccess: (res) => {
      queryClient.setQueryData(nominationKeys.quotas(campaignId), res);
      setRows(null);
      message.success("Đã lưu hạn mức đề cử");
    },
    onError: (err: any) => message.error(err?.message || "Không lưu được hạn mức"),
  });

  const total = rows.reduce((sum, r) => sum + (r.quota || 0), 0);
  const expectedSlots = data?.expectedSlots ?? 0;
  const available = (orgs?.items || []).filter((o) => !rows.some((r) => r.organizationId === o._id));

  const addOrg = () => {
    const org = orgs?.items.find((o) => o._id === pickedOrg);
    if (!org) return;
    setRows([...rows, { organizationId: org._id, organizationName: org.name, quota: 1, used: 0 }]);
    setPickedOrg(undefined);
  };

  return (
    <div className="space-y-4 pt-3">
      <Alert
        type="info"
        showIcon
        message="Học sinh không tự nộp hồ sơ. Mỗi trường/cơ quan đề cử tối đa số suất được giao và chịu trách nhiệm xác nhận danh sách."
        description={`Tổng hạn mức đã giao: ${total}/${expectedSlots} suất dự kiến của chiến dịch.`}
      />
      <Space wrap>
        <Select
          className="min-w-[320px]"
          placeholder="Chọn đơn vị đề cử (trường/cơ quan đang hoạt động)"
          value={pickedOrg}
          onChange={setPickedOrg}
          showSearch
          optionFilterProp="label"
          options={available.map((o) => ({ value: o._id, label: `${o.name} (${o.code})` }))}
        />
        <Button icon={<PlusOutlined />} disabled={!pickedOrg} onClick={addOrg}>
          Thêm đơn vị
        </Button>
        <Button
          type="primary"
          icon={<SaveOutlined />}
          loading={save.isPending}
          disabled={total > expectedSlots}
          onClick={() => save.mutate()}
        >
          Lưu hạn mức
        </Button>
      </Space>
      {total > expectedSlots && <Alert type="error" showIcon message="Tổng hạn mức vượt quá số suất dự kiến của chiến dịch" />}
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
                min={r.used}
                precision={0}
                value={r.quota}
                onChange={(v) => setRows(rows.map((x) => (x.organizationId === r.organizationId ? { ...x, quota: Number(v) || 0 } : x)))}
              />
            ),
          },
          { title: "Đã đề cử", dataIndex: "used", width: 110, align: "center" },
          {
            title: "",
            key: "remove",
            width: 60,
            render: (_, r) => (
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={r.used > 0}
                title={r.used > 0 ? "Đơn vị đã đề cử học sinh" : "Bỏ đơn vị"}
                onClick={() => setRows(rows.filter((x) => x.organizationId !== r.organizationId))}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
