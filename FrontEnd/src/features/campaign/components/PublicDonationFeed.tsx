import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Avatar, Tag, Typography, Empty, Pagination, Skeleton, Input } from "antd";
import { HeartFilled, UserOutlined, SearchOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import "dayjs/locale/vi";
import { sponsorContributionService, sponsorContributionKeys } from "../../../services/sponsorContribution.service";
import { formatVND } from "../../../types/payment";

dayjs.extend(relativeTime);
dayjs.locale("vi");

const { Paragraph } = Typography;

interface PublicDonationFeedProps {
  campaignId: string;
}

export const PublicDonationFeed: React.FC<PublicDonationFeedProps> = ({ campaignId }) => {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const pageSize = 10;

  const { data, isLoading } = useQuery({
    queryKey: sponsorContributionKeys.publicFeed(campaignId, {
      page,
      pageSize,
      search: searchTerm || undefined,
    }),
    queryFn: () =>
      sponsorContributionService.getPublicDonationFeed(campaignId, {
        page,
        pageSize,
        search: searchTerm || undefined,
      }),
    enabled: Boolean(campaignId),
  });

  const items = data?.items || [];
  const total = data?.total || 0;

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    setSearchTerm(value.trim());
    setPage(1);
  };

  return (
    <Card
      className="rounded-2xl border-[#D6E5E2] shadow-xs"
      title={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-[#163B40] text-base flex items-center gap-2">
              <HeartFilled className="text-rose-500" />
              Danh sách đóng góp ({total})
            </span>
            {total > 0 && (
              <Tag color="cyan" className="rounded-full px-2.5 py-0.5 text-xs font-semibold m-0">
                Đối soát minh bạch
              </Tag>
            )}
          </div>
          <Input
            placeholder="Tìm theo tên nhà hảo tâm hoặc lời nhắn..."
            prefix={<SearchOutlined className="text-slate-400" />}
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
            allowClear
            className="w-full sm:w-72 rounded-xl text-xs"
          />
        </div>
      }
    >
      {isLoading ? (
        <Skeleton active paragraph={{ rows: 4 }} />
      ) : items.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            searchTerm
              ? `Không tìm thấy lượt đóng góp nào khớp với "${searchTerm}".`
              : "Chưa có lượt đóng góp nào được ghi nhận."
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div key={item.id} className="py-4 first:pt-0 last:pb-0 flex items-start gap-3.5">
                <Avatar
                  size={42}
                  icon={<UserOutlined />}
                  className={
                    item.isAnonymous
                      ? "bg-slate-200 text-slate-600 shrink-0"
                      : "bg-[#0D9488] text-white shrink-0"
                  }
                />
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-bold text-[#163B40] text-sm wrap-break-word">
                      {item.donorDisplayName}
                    </span>
                    <span className="font-bold text-[#0D9488] text-sm shrink-0">
                      +{formatVND(item.amount)}
                    </span>
                  </div>

                  {item.donorMessage && (
                    <Paragraph className="!mb-1.5 text-slate-600 text-xs sm:text-sm italic bg-[#F0FDFA] px-3 py-2 rounded-xl mt-1.5 border border-[#CCFBF1]">
                      &ldquo;{item.donorMessage}&rdquo;
                    </Paragraph>
                  )}

                  <div className="text-xs text-slate-400 mt-1">
                    {dayjs(item.contributedAt).format("DD/MM/YYYY HH:mm")} • {dayjs(item.contributedAt).fromNow()}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {total > pageSize && (
            <div className="flex justify-center pt-3 border-t border-slate-100">
              <Pagination
                current={page}
                pageSize={pageSize}
                total={total}
                onChange={(p) => setPage(p)}
                size="small"
                showSizeChanger={false}
              />
            </div>
          )}
        </div>
      )}
    </Card>
  );
};

export default PublicDonationFeed;
