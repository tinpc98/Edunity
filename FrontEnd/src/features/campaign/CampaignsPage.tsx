import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Typography,
  Card,
  Row,
  Col,
  Tag,
  Progress,
  Button,
  Input,
  Tabs,
  Empty,
  Skeleton,
  Pagination,
} from "antd";
import {
  SafetyCertificateOutlined,
  SearchOutlined,
  DollarOutlined,
  TeamOutlined,
  ClockCircleOutlined,
  HeartOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { campaignService, campaignKeys } from "../../services/campaign.service";
import { getCampaignDisplayStatus } from "../../utils/campaign";
import { formatVND } from "../../types/payment";

const { Title, Paragraph } = Typography;

export default function CampaignsPage() {
  const [page, setPage] = useState<number>(1);
  const pageSize = 9;
  const [statusFilter, setStatusFilter] = useState<string>("OPEN_FOR_FUNDING");
  const [searchTerm, setSearchTerm] = useState<string>("");

  const {
    data,
    isLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: campaignKeys.list({ page, pageSize, status: statusFilter === "ALL" ? undefined : statusFilter }),
    queryFn: () =>
      campaignService.listCampaigns({
        page,
        pageSize,
        status: statusFilter === "ALL" ? undefined : statusFilter,
      }),
  });

  const rawItems = data?.items || [];
  const total = data?.total || 0;

  // Client-side search filtering by title/description for responsiveness
  const filteredItems = rawItems.filter((c) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      c.title.toLowerCase().includes(q) ||
      (c.description && c.description.toLowerCase().includes(q))
    );
  });

  return (
    <div className="min-h-screen bg-[#F5FAF9] py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Banner / Header */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#14B8A6] text-white p-8 md:p-12 shadow-xl">
          <div className="relative z-10 max-w-3xl space-y-4">
            <Tag className="px-3 py-1 font-semibold text-xs tracking-wider uppercase border-0 bg-white/20 text-white">
              Chương trình từ thiện & học bổng cộng đồng
            </Tag>
            <Title level={1} className="!text-white !mb-2 font-black tracking-tight text-3xl md:text-5xl">
              Gieo yêu thương, tiếp bước đến trường
            </Title>
            <Paragraph className="!text-teal-50 text-base md:text-lg leading-relaxed">
              Kết nối những tấm lòng nhân ái với các em học sinh có hoàn cảnh khó khăn. Bất kỳ ai cũng có thể quyên góp trực tiếp, minh bạch 100% qua cổng VietQR.
            </Paragraph>
          </div>
          <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none translate-x-12 translate-y-12">
            <SafetyCertificateOutlined style={{ fontSize: "360px" }} />
          </div>
        </div>

        {/* Filter Bar */}
        <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <Tabs
              activeKey={statusFilter}
              onChange={(key) => {
                setStatusFilter(key);
                setPage(1);
              }}
              className="[&_.ant-tabs-nav]:!mb-0"
              items={[
                { key: "OPEN_FOR_FUNDING", label: "Đang hoạt động" },
                { key: "CLOSED", label: "Đã hoàn thành" },
                { key: "ALL", label: "Tất cả chiến dịch" },
              ]}
            />

            <div className="flex items-center gap-3">
              <Input
                placeholder="Tìm kiếm chiến dịch..."
                prefix={<SearchOutlined className="text-slate-400" />}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                allowClear
                className="w-full md:w-72 rounded-xl"
              />
              <Button
                icon={<ReloadOutlined spin={isFetching} />}
                onClick={() => refetch()}
                disabled={isLoading}
                className="rounded-xl"
              >
                Làm mới
              </Button>
            </div>
          </div>
        </Card>

        {/* Campaigns Grid */}
        {isLoading ? (
          <Row gutter={[24, 24]}>
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <Col xs={24} md={12} lg={8} key={idx}>
                <Card className="rounded-2xl p-4">
                  <Skeleton active paragraph={{ rows: 5 }} />
                </Card>
              </Col>
            ))}
          </Row>
        ) : filteredItems.length === 0 ? (
          <Card className="rounded-2xl border-dashed border-slate-300 py-16 text-center">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <div className="space-y-2">
                  <p className="text-slate-600 font-medium">Không tìm thấy chiến dịch nào phù hợp.</p>
                  <p className="text-slate-400 text-xs">
                    Vui lòng thử thay đổi từ khóa tìm kiếm hoặc chọn bộ lọc trạng thái khác.
                  </p>
                </div>
              }
            />
          </Card>
        ) : (
          <Row gutter={[24, 24]}>
            {filteredItems.map((campaign) => {
              const percent = campaign.fundingProgress;
              const displayStatus = getCampaignDisplayStatus(campaign);
              const isFundingOpen = displayStatus.isFundingOpen;

              return (
                <Col xs={24} md={12} lg={8} key={campaign.id}>
                  <Card
                    hoverable
                    className="h-full rounded-2xl border-[#D6E5E2] hover:border-[#0D9488] shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group"
                  >
                    <div>
                      {/* Status & Deadline Header */}
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Tag
                            color={displayStatus.color}
                            className="rounded-full px-3 py-0.5 text-xs font-semibold m-0"
                          >
                            {displayStatus.label}
                          </Tag>
                        </div>
                        {campaign.fundingEnd && (
                          <span className="text-[11px] text-slate-500 flex items-center gap-1 font-medium">
                            <ClockCircleOutlined className="text-[#0D9488]" />
                            {campaign.fundingStart ? `${dayjs(campaign.fundingStart).format("DD/MM")} - ` : ""}
                            {dayjs(campaign.fundingEnd).format("DD/MM/YYYY HH:mm")}
                          </span>
                        )}
                      </div>

                      {/* Title */}
                      <Link to={`/campaigns/${campaign.id}`}>
                        <Title
                          level={4}
                          className="!mb-2 !text-[#163B40] group-hover:!text-[#0D9488] transition-colors line-clamp-2 font-bold"
                        >
                          {campaign.title}
                        </Title>
                      </Link>

                      {/* Description Excerpt */}
                      <Paragraph className="text-[#64748B] text-xs line-clamp-3 mb-4 leading-relaxed">
                        {campaign.description || "Chương trình trao học bổng hỗ trợ học viên đạt thành tích tốt trong học tập."}
                      </Paragraph>

                      {/* Funding Progress Bar */}
                      <div className="space-y-1.5 mb-5 bg-[#F5FAF9] p-3.5 rounded-xl border border-[#D6E5E2]/60">
                        <div className="flex justify-between items-baseline text-xs">
                          <span className="font-semibold text-[#163B40]">Tiến độ quyên góp:</span>
                          <span className="font-bold text-[#0D9488]">{percent}%</span>
                        </div>
                        <Progress
                          percent={percent}
                          showInfo={false}
                          strokeColor={{ "0%": "#0D9488", "100%": "#14B8A6" }}
                          size="small"
                        />
                        <div className="flex justify-between text-xs pt-1">
                          <span className="font-bold text-[#163B40]">{formatVND(campaign.fundedAmount)}</span>
                          <span className="text-slate-400">/ {formatVND(campaign.targetBudget)}</span>
                        </div>
                      </div>

                      {/* Metric Badges */}
                      <div className="grid grid-cols-2 gap-2 text-xs mb-4">
                        <div className="p-2.5 rounded-lg bg-[#CCFBF1]/40 border border-[#99F6E4]/60">
                          <div className="text-[11px] text-[#0F766E] flex items-center gap-1">
                            <TeamOutlined className="text-[#0D9488]" /> Suất học bổng
                          </div>
                          <div className="font-bold text-[#163B40] mt-0.5">
                            {campaign.expectedSlots} suất
                          </div>
                        </div>

                        <div className="p-2.5 rounded-lg bg-[#F0FDFA] border border-[#99F6E4]/60">
                          <div className="text-[11px] text-[#0F766E] flex items-center gap-1">
                            <DollarOutlined className="text-[#0D9488]" /> Định mức / suất
                          </div>
                          <div className="font-bold text-[#0F766E] mt-0.5">
                            {formatVND(campaign.awardAmountPerStudent)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Action Footer */}
                    <div className="pt-3 border-t border-[#D6E5E2]/60 flex items-center gap-2">
                      <Link to={`/campaigns/${campaign.id}`} className="flex-1">
                        <Button
                          block
                          className={`rounded-xl font-semibold h-9 text-xs ${
                            isFundingOpen
                              ? "border-[#D6E5E2] text-slate-700 hover:text-[#0D9488]"
                              : "bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E] hover:bg-[#CCFBF1]"
                          }`}
                        >
                          {isFundingOpen
                            ? "Xem chi tiết"
                            : displayStatus.phaseKey === "REPORT_PUBLISHED" ||
                                displayStatus.phaseKey === "DISBURSED"
                              ? "Xem kết quả & Minh bạch"
                              : displayStatus.isApplicationsOpen
                                ? "Xem chi tiết & Nộp hồ sơ"
                                : "Xem chi tiết chiến dịch"}
                        </Button>
                      </Link>
                      {isFundingOpen && (
                        <Link to={`/campaigns/${campaign.id}`} className="flex-1">
                          <Button
                            type="primary"
                            block
                            icon={<HeartOutlined />}
                            className="rounded-xl font-semibold h-9 text-xs border-none shadow-xs bg-[#0D9488] hover:bg-[#0B746C]"
                          >
                            Quyên góp
                          </Button>
                        </Link>
                      )}
                    </div>
                  </Card>
                </Col>
              );
            })}
          </Row>
        )}

        {/* Pagination */}
        {total > pageSize && (
          <div className="flex justify-center pt-6">
            <Pagination
              current={page}
              pageSize={pageSize}
              total={total}
              onChange={(p) => setPage(p)}
              showSizeChanger={false}
            />
          </div>
        )}
      </div>
    </div>
  );
}
