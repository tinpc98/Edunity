import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { EyeOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import {
  nominationKeys,
  scholarshipNominationService as api,
  type AdminNominationOverview,
  type AdminNominationSchool,
} from "../../../../services/scholarshipNomination.service";
import { NominationStatusTag } from "../../../verifier/components/NominationStatusTag";

const conditionLabels: Record<AdminNominationOverview["conditions"][number]["key"], string> = {
  FUNDING_ENDED: "Đã kết thúc gây quỹ",
  FUNDING_RECONCILED: "Đã đối soát ngân sách chiến dịch",
  SLOTS_AVAILABLE: "Ngân sách bảo đảm ít nhất một suất",
  ALL_SCHOOLS_COMPLETE: "Tất cả trường đã hoàn tất nghiệm thu hoặc tất toán hạn mức",
  ACCOUNTS_VERIFIED: "Danh sách được chấp nhận có tài khoản học sinh đã xác minh",
  QUOTAS_WITHIN_BUDGET: "Tổng hạn mức nằm trong số suất khả dụng",
};

export function NominationReadiness({ campaignId }: { campaignId: string }) {
  const query = useQuery({
    queryKey: nominationKeys.adminOverview(campaignId),
    queryFn: () => api.adminOverview(campaignId),
  });
  if (query.isError) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không tải được tiến độ nghiệm thu"
        action={<Button onClick={() => query.refetch()}>Thử lại</Button>}
      />
    );
  }
  if (!query.data) return <p>Đang tải tiến độ…</p>;
  const data = query.data;
  const ready = data.conditions.every((condition) => condition.met);
  return (
    <div className="space-y-4 py-2">
      <Alert
        type={ready ? "success" : "info"}
        showIcon
        title={`${data.completedSchools}/${data.organizations.length} trường đã hoàn tất`}
        description={`${data.acceptedCount} hồ sơ đã được chấp nhận · ${data.unverifiedCount} tài khoản còn chờ xác minh`}
      />
      <Table
        rowKey="key"
        pagination={false}
        size="small"
        dataSource={data.conditions}
        columns={[
          { title: "Điều kiện trước khi chốt", dataIndex: "key", render: (_, row) => conditionLabels[row.key] },
          {
            title: "Trạng thái",
            key: "status",
            render: (_, row) => (
              <Tag color={row.met ? "success" : "warning"}>{row.met ? "Đã đáp ứng" : "Còn thiếu"}</Tag>
            ),
          },
        ]}
      />
    </div>
  );
}

export function SchoolNominationPanel({ campaignId }: { campaignId: string }) {
  const navigate = useNavigate();
  const summary = useQuery({
    queryKey: nominationKeys.adminOverview(campaignId),
    queryFn: () => api.adminOverview(campaignId),
  });

  const columns: ColumnsType<AdminNominationSchool> = [
    {
      title: "Tên trường",
      dataIndex: "organizationName",
      key: "organizationName",
      width: "26%",
      render: (name: string, row) => (
        <button
          type="button"
          onClick={() => navigate(`/admin/campaigns/${campaignId}/nomination-schools/${row.organizationId}`)}
          className="text-left font-semibold text-[#163B40] hover:text-[#0D9488] transition-colors whitespace-normal break-words cursor-pointer"
        >
          {name}
        </button>
      ),
    },
    {
      title: "Hạn mức",
      dataIndex: "quota",
      key: "quota",
      width: 90,
      align: "center",
      render: (val: number) => <span className="font-semibold text-[#163B40] tabular-nums">{val}</span>,
    },
    {
      title: "Đã đề cử",
      dataIndex: "nominatedCount",
      key: "nominatedCount",
      width: 95,
      align: "center",
      render: (val: number) => <span className="tabular-nums">{val}</span>,
    },
    {
      title: "Đã chấp nhận",
      dataIndex: "acceptedCount",
      key: "acceptedCount",
      width: 115,
      align: "center",
      render: (val: number) => <span className="font-semibold text-[#0F766E] tabular-nums">{val}</span>,
    },
    {
      title: "Trả / thu hồi",
      key: "returned",
      width: 110,
      align: "center",
      render: (_, row) => (
        <span className="tabular-nums text-slate-600">{(row.releasedSlots || 0) + (row.reclaimedSlots || 0)}</span>
      ),
    },
    {
      title: "Ngày gửi",
      dataIndex: "submittedAt",
      key: "submittedAt",
      width: 145,
      render: (date: string | null) =>
        date ? <span className="text-xs text-slate-600 whitespace-nowrap">{dayjs(date).format("DD/MM/YYYY HH:mm")}</span> : "—",
    },
    {
      title: "Trạng thái",
      key: "status",
      width: 165,
      render: (_, row) =>
        row.fullyReclaimed ? <Tag>Đã thu hồi do quá hạn</Tag> : <NominationStatusTag status={row.status} />,
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 145,
      align: "right",
      render: (_, row) => (
        <Button
          type="primary"
          ghost
          size="small"
          icon={<EyeOutlined />}
          className="rounded-lg"
          onClick={() => navigate(`/admin/campaigns/${campaignId}/nomination-schools/${row.organizationId}`)}
        >
          Xem danh sách
        </Button>
      ),
    },
  ];

  return (
    <div className="py-2 space-y-3">
      {summary.isError && (
        <Alert
          type="error"
          showIcon
          title="Không tải được danh sách trường"
          action={<Button onClick={() => summary.refetch()}>Thử lại</Button>}
        />
      )}
      <div className="w-full overflow-x-auto rounded-xl border border-[#D6E5E2] bg-white">
        <Table<AdminNominationSchool>
          rowKey="organizationId"
          dataSource={summary.data?.organizations ?? []}
          loading={summary.isPending}
          pagination={false}
          columns={columns}
          locale={{ emptyText: "Chưa có nhà trường được phân bổ hạn mức" }}
        />
      </div>
    </div>
  );
}
