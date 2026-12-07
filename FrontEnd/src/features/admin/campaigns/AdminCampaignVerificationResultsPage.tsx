import { useParams } from "react-router-dom";
import { CampaignVerificationResultsPanel } from "./components/CampaignVerificationResultsPanel";

export default function AdminCampaignVerificationResultsPage() {
  const { campaignId } = useParams<{ campaignId: string }>();

  if (!campaignId) return null;

  return <CampaignVerificationResultsPanel campaignId={campaignId} />;
}
