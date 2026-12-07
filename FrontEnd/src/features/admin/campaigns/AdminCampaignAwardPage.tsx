import React from "react";
import { useParams } from "react-router-dom";
import { CampaignAwardPanel } from "./components/CampaignAwardPanel";

export const AdminCampaignAwardPage: React.FC = () => {
  const { campaignId } = useParams<{ campaignId: string }>();

  if (!campaignId) return null;

  return <CampaignAwardPanel campaignId={campaignId} />;
};

export default AdminCampaignAwardPage;
