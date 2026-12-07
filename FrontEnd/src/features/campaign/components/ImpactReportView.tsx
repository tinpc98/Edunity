import React from "react";
import { App, Card, Image, Tag, Button, Alert } from "antd";
import {
  HeartFilled,
  PrinterOutlined,
  ShareAltOutlined,
  CalendarOutlined,
  PictureOutlined,
} from "@ant-design/icons";
import type { PublicTransparencyData } from "../../../types/campaignTransparency";

interface ImpactReportViewProps {
  data?: PublicTransparencyData | null;
  onShareCampaign?: () => void;
}

export const ImpactReportView: React.FC<ImpactReportViewProps> = ({ data, onShareCampaign }) => {
  const { message } = App.useApp();

  if (!data || !data.isReportPublished) {
    return (
      <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
        <Alert
          type="info"
          showIcon
          title="Báo cáo tổng kết và hình ảnh hoạt động đang được hoàn thiện"
          description="Số liệu tài chính và danh sách đơn vị xác minh ở phía trên luôn được cập nhật theo thời gian thực. Bài tổng kết, lời cảm ơn và hình ảnh trao học bổng sẽ hiển thị ngay sau khi Admin công bố chính thức."
          className="rounded-xl text-xs sm:text-sm"
        />
      </Card>
    );
  }

  const handlePrint = () => {
    window.print();
  };

  const handleShare = async () => {
    if (onShareCampaign) {
      onShareCampaign();
      return;
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      message.success("Đã sao chép liên kết báo cáo chiến dịch!");
    } catch {
      message.info("Vui lòng sao chép đường dẫn từ thanh trình duyệt.");
    }
  };

  return (
    <div className="space-y-6">
      <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <Tag color="cyan" className="font-semibold text-xs rounded-full m-0">
                Báo cáo công khai
              </Tag>
              {data.publishedAt && (
                <span className="text-xs text-slate-500 flex items-center gap-1">
                  <CalendarOutlined /> Công bố ngày {new Date(data.publishedAt).toLocaleDateString("vi-VN")}
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#163B40] m-0">
              {data.title || "Báo cáo công khai kết quả trao học bổng & minh bạch tài chính"}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              icon={<ShareAltOutlined />}
              onClick={handleShare}
              className="rounded-xl"
            >
              Chia sẻ báo cáo
            </Button>
            <Button
              type="primary"
              icon={<PrinterOutlined />}
              onClick={handlePrint}
              className="bg-[#0D9488] hover:bg-[#0F766E] border-none rounded-xl"
            >
              In báo cáo
            </Button>
          </div>
        </div>

        {data.summaryContent ? (
          <div className="mt-5 text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line max-w-none">
            {data.summaryContent}
          </div>
        ) : (
          <p className="mt-4 text-xs sm:text-sm text-slate-400 italic mb-0">
            Chưa có nội dung tổng kết chi tiết kèm theo.
          </p>
        )}
      </Card>

      {data.communityMessage && (
        <Card className="rounded-2xl border-[#99F6E4] shadow-xs bg-linear-to-br from-[#F0FDFA] to-white">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-2xl bg-[#CCFBF1] text-[#0D9488] flex items-center justify-center text-lg shrink-0">
              <HeartFilled />
            </div>
            <div>
              <h4 className="text-base font-bold text-[#163B40] mb-1">
                Lời cảm ơn từ Ban điều hành Quỹ học bổng Edunity
              </h4>
              <p className="text-sm text-slate-700 leading-relaxed italic mb-0">
                &ldquo;{data.communityMessage}&rdquo;
              </p>
            </div>
          </div>
        </Card>
      )}

      {data.activityImages && data.activityImages.length > 0 && (
        <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
          <div className="mb-4 flex items-center gap-2">
            <PictureOutlined className="text-[#0D9488] text-base" />
            <h3 className="text-base sm:text-lg font-bold text-[#163B40] m-0">
              Hình ảnh hoạt động thực tế
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Image.PreviewGroup>
              {data.activityImages.map((img, idx) => (
                <div
                  key={img._id || idx}
                  className="rounded-xl overflow-hidden border border-[#D6E5E2] shadow-2xs bg-white"
                >
                  <div className="aspect-4/3 overflow-hidden bg-slate-100 flex items-center justify-center">
                    <Image
                      src={img.url}
                      alt={img.caption || `Hình ảnh hoạt động ${idx + 1}`}
                      className="object-cover w-full h-full"
                    />
                  </div>
                  {img.caption && (
                    <div className="p-2.5 text-xs text-slate-600 bg-white border-t border-slate-100">
                      {img.caption}
                    </div>
                  )}
                </div>
              ))}
            </Image.PreviewGroup>
          </div>
        </Card>
      )}
    </div>
  );
};
