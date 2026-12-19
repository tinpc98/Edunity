import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Alert, Button, Skeleton } from "antd";
import { DashboardOutlined, FolderOpenOutlined, GiftOutlined, SolutionOutlined } from "@ant-design/icons";
import { AdminKpiCard } from "../../components/admin";
import { ROUTES } from "../../routes/routePaths";
import { nominationKeys, scholarshipNominationService as api } from "../../services/scholarshipNomination.service";
import { verificationOrganizationService, verificationOrgKeys } from "../../services/verificationOrganization.service";
import VerifierPageHero from "./components/VerifierPageHero";

export default function VerifierDashboardPage() {
  const me = useQuery({ queryKey: verificationOrgKeys.verifierMe(), queryFn: verificationOrganizationService.getVerifierMe });
  const enabled = me.data?.member?.memberRole === "MANAGER" && !me.data.isOrgSuspended;
  const campaigns = useQuery({ queryKey: nominationKeys.campaigns, queryFn: api.listCampaigns, enabled });
  const awards = useQuery({ queryKey: nominationKeys.awards, queryFn: api.listAwards, enabled });
  const submitted = campaigns.data?.reduce((sum, campaign) => sum + campaign.used, 0);
  return (
    <div className="space-y-5">
      <VerifierPageHero isHome icon={<DashboardOutlined />} title="Tổng quan"
        description={me.data?.organization?.name} />
      {me.data?.isOrgSuspended && <Alert type="warning" showIcon title="Quyền đề cử của nhà trường đang tạm dừng" />}
      {(me.isError || campaigns.isError || awards.isError) && (
        <Alert type="error" showIcon title="Không tải được dữ liệu tổng quan"
          action={<Button onClick={() => { void me.refetch(); if (enabled) { void campaigns.refetch(); void awards.refetch(); } }}>Thử lại</Button>} />
      )}
      {me.isPending || (enabled && (campaigns.isPending || awards.isPending)) ? <Skeleton active /> : enabled && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Link to={ROUTES.VERIFIER.CAMPAIGNS}><AdminKpiCard icon={<FolderOpenOutlined />}
            title="Chiến dịch được phân bổ" value={campaigns.data?.length ?? "—"} /></Link>
          <Link to={ROUTES.VERIFIER.NOMINATIONS}><AdminKpiCard icon={<SolutionOutlined />}
            title="Học sinh đã đề cử" value={submitted ?? "—"} variant="sky" /></Link>
          <Link to={ROUTES.VERIFIER.AWARD_RESULTS}><AdminKpiCard icon={<GiftOutlined />}
            title="Học bổng đã cấp" value={awards.data?.length ?? "—"} variant="mint" /></Link>
        </div>
      )}
    </div>
  );
}
