import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Empty, Table, Tag } from "antd";
import { FolderOpenOutlined, GiftOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import { AdminTableCard } from "../../components/admin";
import { ROUTES } from "../../routes/routePaths";
import { nominationKeys, scholarshipNominationService as api } from "../../services/scholarshipNomination.service";
import type { NominationAward, NominationCampaign } from "../../services/scholarshipNomination.service";
import { formatVND } from "../../types/payment";
import VerifierPageHero from "./components/VerifierPageHero";
import { NominationStatusTag } from "./components/NominationStatusTag";

export default function VerifierCampaignsPage() {
  const campaigns = useQuery({ queryKey: nominationKeys.campaigns, queryFn: api.listCampaigns });
  return (
    <div className="space-y-5">
      <VerifierPageHero icon={<FolderOpenOutlined />} title="Chiến dịch được phân bổ" />
      {campaigns.isError && <Alert type="error" showIcon title="Không tải được chiến dịch"
        action={<Button onClick={() => campaigns.refetch()}>Thử lại</Button>} />}
      <AdminTableCard>
        <Table<NominationCampaign>
          rowKey="id" dataSource={campaigns.data ?? []} loading={campaigns.isPending}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="Nhà trường chưa được phân bổ chiến dịch" /> }}
          columns={[
            { title: "Chiến dịch", dataIndex: "title", render: (label: string) => <strong>{label}</strong> },
            { title: "Giá trị mỗi suất", dataIndex: "awardAmountPerStudent", render: formatVND },
            { title: "Hạn mức", dataIndex: "quota", align: "right" },
            { title: "Đã đề cử", dataIndex: "used", align: "right" },
            { title: "Còn lại", dataIndex: "remaining", align: "right" },
            { title: "Hạn gửi", dataIndex: "submissionDeadline",
              render: (date: string | null) => date ? dayjs(date).format("DD/MM/YYYY HH:mm") : "Chưa đặt hạn" },
            { title: "Trạng thái", dataIndex: "nominationStatus",
              render: (_, campaign) => <NominationStatusTag status={campaign.nominationStatus} /> },
            { title: "Đề cử", key: "nominees", render: (_, campaign) =>
              <Link to={`${ROUTES.VERIFIER.NOMINATIONS}?campaign=${campaign.id}`}>Mở danh sách</Link> },
          ]}
        />
      </AdminTableCard>
    </div>
  );
}

const awardStatus = {
  ACTIVE: "Còn hiệu lực",
  EXHAUSTED: "Đã sử dụng hết",
  EXPIRED: "Hết hiệu lực",
} as const;

export function VerifierAwardResultsPage() {
  const awards = useQuery({ queryKey: nominationKeys.awards, queryFn: api.listAwards });
  return (
    <div className="space-y-5">
      <VerifierPageHero icon={<GiftOutlined />} title="Kết quả cấp học bổng" />
      {awards.isError && <Alert type="error" showIcon title="Không tải được kết quả cấp học bổng"
        action={<Button onClick={() => awards.refetch()}>Thử lại</Button>} />}
      <AdminTableCard>
        <Table<NominationAward> rowKey="id" dataSource={awards.data ?? []} loading={awards.isPending}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="Nhà trường chưa có học bổng được cấp" /> }}
          columns={[
            { title: "Học sinh", dataIndex: "studentName" },
            { title: "Chiến dịch", dataIndex: "campaignTitle" },
            { title: "Mã học bổng", dataIndex: "code", render: (code: string | null) => code || "—" },
            { title: "Giá trị", dataIndex: "amount", render: formatVND },
            { title: "Ngày cấp", dataIndex: "validFrom", render: (date: string) => dayjs(date).format("DD/MM/YYYY") },
            { title: "Hiệu lực", key: "status", render: (_, award) =>
              <Tag color={award.status === "ACTIVE" ? "success" : "default"}>{awardStatus[award.status]}</Tag> },
          ]}
        />
      </AdminTableCard>
    </div>
  );
}
