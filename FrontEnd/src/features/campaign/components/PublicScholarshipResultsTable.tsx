import React, { useState } from "react";
import { App, Card, Table, Input, Select, Alert, Button, Pagination, Empty, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  SafetyCertificateOutlined,
  PrinterOutlined,
  ShareAltOutlined,
  LockOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import {
  campaignTransparencyService,
  campaignTransparencyKeys,
} from "../../../services/campaignTransparency.service";
import type { PublicBeneficiaryItem } from "../../../types/campaignTransparency";
import { formatGradeLevelVN } from "../../../types/verificationAssignment";

interface PublicScholarshipResultsTableProps {
  campaignId: string;
  onShareCampaign?: () => void;
}

export const PublicScholarshipResultsTable: React.FC<PublicScholarshipResultsTableProps> = ({
  campaignId,
  onShareCampaign,
}) => {
  const { message } = App.useApp();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selectedSchool, setSelectedSchool] = useState<string | undefined>(undefined);
  const [schoolQuery, setSchoolQuery] = useState("");
  const [searchDebounced, setSearchDebounced] = useState("");

  const { data: resultsData, isLoading } = useQuery({
    queryKey: campaignTransparencyKeys.publicResults(campaignId, {
      page,
      pageSize,
      schoolName: selectedSchool || undefined,
      schoolQuery: searchDebounced || undefined,
    }),
    queryFn: () =>
      campaignTransparencyService.getPublicResults(campaignId, {
        page,
        pageSize,
        schoolName: selectedSchool || undefined,
        schoolQuery: searchDebounced || undefined,
      }),
    enabled: Boolean(campaignId),
  });

  const formatVND = (amount: number) => `${Math.round(amount || 0).toLocaleString("vi-VN")} đ`;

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
      message.success("Đã sao chép liên kết kết quả học bổng!");
    } catch {
      message.info("Vui lòng sao chép đường dẫn trên thanh địa chỉ để chia sẻ.");
    }
  };

  const columns: ColumnsType<PublicBeneficiaryItem> = [
    {
      title: "STT",
      key: "stt",
      width: 68,
      align: "center",
      render: (_, __, index) => (
        <span className="font-semibold text-slate-500">
          {(page - 1) * pageSize + index + 1}
        </span>
      ),
    },
    {
      title: "Họ và tên học sinh",
      dataIndex: "displayName",
      key: "displayName",
      width: 240,
      render: (name: string, record) => (
        <div className="min-w-0">
          <div className="font-semibold text-[#163B40] text-sm wrap-break-word">{name}</div>
          {!record.hasPublicConsent && (
            <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
              <LockOutlined className="text-[#0D9488]" /> Chưa công khai họ tên
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Trường học",
      dataIndex: "schoolName",
      key: "schoolName",
      width: 270,
      render: (schoolName: string | null, record) =>
        record.isSchoolDisclosedInList && schoolName ? (
          <span className="text-slate-700 font-medium text-sm wrap-break-word">{schoolName}</span>
        ) : (
          <Tooltip title="Tên trường được ẩn ở dòng này vì khi kết hợp với khối lớp hoặc ngày cấp có thể suy luận ra danh tính học sinh chưa đồng ý công khai.">
            <span className="text-slate-500 italic text-xs">
              Được ẩn để bảo vệ danh tính
            </span>
          </Tooltip>
        ),
    },
    {
      title: "Lớp",
      dataIndex: "gradeLevel",
      key: "gradeLevel",
      width: 110,
      align: "center",
      render: (gradeLevel: string) => (
        <span className="font-medium text-slate-700 whitespace-nowrap">
          {formatGradeLevelVN(gradeLevel)}
        </span>
      ),
    },
    {
      title: "Mức học bổng đã cấp",
      dataIndex: "awardAmount",
      key: "awardAmount",
      width: 170,
      align: "right",
      render: (amt: number) => (
        <div className="whitespace-nowrap">
          <div className="font-bold text-[#0F766E] text-sm">{formatVND(amt)}</div>
          <div className="text-[11px] text-slate-400">Học bổng đã cấp</div>
        </div>
      ),
    },
    {
      title: "Ngày cấp",
      dataIndex: "disbursedAt",
      key: "disbursedAt",
      width: 120,
      align: "center",
      render: (dateStr: string) => (
        <span className="text-xs text-slate-600 whitespace-nowrap">
          {dateStr ? new Date(dateStr).toLocaleDateString("vi-VN") : "—"}
        </span>
      ),
    },
  ];

  if (!resultsData?.isPublished && !isLoading) {
    return (
      <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
        <Alert
          type="info"
          showIcon
          icon={<LockOutlined />}
          title="Danh sách học sinh nhận học bổng chưa công bố"
          description={
            resultsData?.message ||
            "Hội đồng xét duyệt đang hoàn tất thẩm định và giải ngân. Danh sách chính thức sẽ được công bố công khai ngay sau khi hoàn tất trao học bổng."
          }
          className="rounded-xl text-xs sm:text-sm"
        />
      </Card>
    );
  }

  const items = resultsData?.items || [];
  const total = resultsData?.total || 0;
  const schoolSummary = resultsData?.schoolSummary || [];
  const summaryTotals = resultsData?.summaryTotals || {
    totalSchools: schoolSummary.length,
    totalStudents: total,
    totalAwardAmount: items.reduce((sum, item) => sum + (item.awardAmount || 0), 0),
    disclosedInListCount: items.length,
    summaryOnlyCount: 0,
  };
  const activeSchoolStat = selectedSchool
    ? schoolSummary.find((s) => s.schoolName === selectedSchool)
    : undefined;

  return (
    <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
      <div className="space-y-4">
        {/* Header & Overall Totals */}
        <div className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-[#163B40] flex items-center gap-2 m-0">
                <SafetyCertificateOutlined className="text-[#0D9488]" />
                Danh sách học sinh nhận học bổng
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-600 mt-1.5">
                <span className="inline-block rounded-full bg-[#F0FDFA] border border-[#CCFBF1] px-2.5 py-0.5 text-xs">
                  Tổng số: <strong className="text-[#0F766E]">{summaryTotals.totalStudents}</strong> học sinh được hỗ trợ
                </span>
                <span className="inline-block rounded-full bg-[#F0FDFA] border border-[#CCFBF1] px-2.5 py-0.5 text-xs">
                  Tổng giá trị đã cấp: <strong className="text-[#0D9488]">{formatVND(summaryTotals.totalAwardAmount)}</strong>
                </span>
                {selectedSchool && (
                  <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-[#0F766E] font-medium">
                    Đang lọc theo {selectedSchool}: {total} kết quả
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto shrink-0">
              <Select<string>
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="Lọc theo trường học"
                value={selectedSchool}
                onChange={(val) => {
                  setSelectedSchool(val || undefined);
                  setPage(1);
                }}
                options={schoolSummary.map((s) => ({
                  value: s.schoolName,
                  label: s.schoolName,
                }))}
                className="w-full sm:w-52 text-xs"
              />
              <Input
                placeholder="Tìm trường hoặc học sinh..."
                prefix={<SearchOutlined className="text-slate-400" />}
                value={schoolQuery}
                onChange={(e) => {
                  setSchoolQuery(e.target.value);
                  setSearchDebounced(e.target.value);
                  setPage(1);
                }}
                className="w-full sm:w-48 text-xs rounded-xl"
                allowClear
              />
              <Button icon={<PrinterOutlined />} onClick={handlePrint} className="rounded-xl text-xs shrink-0">
                In danh sách
              </Button>
              <Button icon={<ShareAltOutlined />} onClick={handleShare} className="rounded-xl text-xs shrink-0">
                Chia sẻ
              </Button>
            </div>
          </div>
        </div>

        {/* Privacy Notice */}
        <div className="p-3 rounded-xl bg-[#F0FDFA] border border-[#CCFBF1] text-xs text-[#0F766E] flex items-start gap-2.5 leading-relaxed">
          <SafetyCertificateOutlined className="text-[#0D9488] shrink-0 text-sm mt-0.5" />
          <span>
            <strong>Bảo vệ quyền riêng tư học sinh:</strong> Hệ thống tuyệt đối không công khai CCCD, số điện thoại,
            địa chỉ cư trú, tài liệu minh chứng hay điểm ưu tiên. Họ tên chỉ hiển thị khi có sự đồng ý công khai;
            các trường hợp còn lại hiển thị &ldquo;Học sinh ẩn danh&rdquo; và tên trường có thể được ẩn nếu kết hợp với thông tin khác làm lộ danh tính.
          </span>
        </div>

        {activeSchoolStat && activeSchoolStat.summaryOnlyCount > 0 && (
          <Alert
            type="info"
            showIcon
            title={`${activeSchoolStat.schoolName} có ${activeSchoolStat.studentCount} học sinh nhận học bổng`}
            description={`Danh sách hiển thị ${activeSchoolStat.disclosedInListCount} trường hợp đủ điều kiện công khai tên trường. ${activeSchoolStat.summaryOnlyCount} trường hợp còn lại được ẩn tên trường để tránh nhận diện học sinh chưa đồng ý công khai.`}
            action={
              <Button size="small" onClick={() => setSelectedSchool(undefined)}>
                Xem tất cả
              </Button>
            }
            className="rounded-xl text-xs"
          />
        )}

        {/* Desktop Table */}
        <div className="hidden md:block">
          <Table<PublicBeneficiaryItem>
            columns={columns}
            dataSource={items}
            rowKey="id"
            loading={isLoading}
            pagination={false}
            className="text-xs"
            scroll={{ x: 900 }}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="Không tìm thấy học sinh phù hợp bộ lọc hiện tại."
                />
              ),
            }}
          />
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden space-y-3">
          {items.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="Không tìm thấy học sinh phù hợp bộ lọc hiện tại."
            />
          ) : (
            items.map((item, idx) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl border border-[#D6E5E2] bg-[#F8FCFB] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-[#0F766E] mr-1.5">
                      #{(page - 1) * pageSize + idx + 1}
                    </span>
                    <span className="font-bold text-sm text-[#163B40]">{item.displayName}</span>
                  </div>
                  <span className="font-bold text-sm text-[#0D9488] shrink-0">
                    {formatVND(item.awardAmount)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1 border-t border-slate-200/70">
                  <div>
                    <div className="text-[11px] text-slate-400">Trường học</div>
                    <div className="wrap-break-word">
                      {item.isSchoolDisclosedInList && item.schoolName
                        ? item.schoolName
                        : "Được ẩn để bảo vệ danh tính"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Lớp</div>
                    <div className="font-medium">{formatGradeLevelVN(item.gradeLevel)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Trạng thái</div>
                    <div className="font-medium text-[#0F766E]">Học bổng đã cấp</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Ngày cấp</div>
                    <div>
                      {item.disbursedAt
                        ? new Date(item.disbursedAt).toLocaleDateString("vi-VN")
                        : "—"}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {total > pageSize && (
          <div className="flex justify-end pt-1">
            <Pagination
              current={page}
              pageSize={pageSize}
              total={total}
              onChange={(p, ps) => {
                setPage(p);
                setPageSize(ps);
              }}
              showSizeChanger
              size="small"
            />
          </div>
        )}
      </div>
    </Card>
  );
};
