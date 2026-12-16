import React from "react";
import { Card, Progress, Tag, Tooltip } from "antd";
import {
  DollarCircleOutlined,
  InfoCircleOutlined,
  CheckCircleOutlined,
  RollbackOutlined,
  WalletOutlined,
  BookOutlined,
  TeamOutlined,
  BankOutlined,
} from "@ant-design/icons";
import type { FinancialOverview, ProgressOverview } from "../../../types/campaignTransparency";
import {
  VERIFICATION_ORG_TYPE_LABELS,
  type VerificationOrgType,
} from "../../../types/verificationOrganization";

const SCHOOL_NOMINATION_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: "Chưa lập danh sách",
  DRAFT: "Đang lập danh sách",
  SUBMITTED_TO_ADMIN: "Đã gửi danh sách",
  ADMIN_REVIEWING: "Admin đang kiểm tra",
  REVISION_REQUIRED: "Yêu cầu chỉnh sửa",
  ACCEPTED: "Đã được chấp nhận",
};

interface FinancialTransparencyCardProps {
  financial?: FinancialOverview | null;
  progress?: ProgressOverview | null;
}

export const FinancialTransparencyCard: React.FC<FinancialTransparencyCardProps> = ({
  financial,
  progress,
}) => {
  if (!financial) return null;

  const formatVND = (amount: number) => `${Math.round(amount || 0).toLocaleString("vi-VN")} đ`;

  const fundProgressPercent =
    financial.targetBudget > 0
      ? Math.min(100, Math.round((financial.netFundAmount / financial.targetBudget) * 100))
      : 0;

  const usedPercent =
    financial.totalScholarshipValueGranted > 0
      ? Math.min(100, Math.round((financial.usedAmount / financial.totalScholarshipValueGranted) * 100))
      : 0;

  const participatingOrgs = progress?.participatingOrganizations || [];

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl p-5 sm:p-6 shadow-xs bg-gradient-to-r from-[#163B40] via-[#0F5257] to-[#0D9488] text-white">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <div className="flex items-center gap-2 text-[#99F6E4] text-xs font-semibold uppercase tracking-wider mb-1">
              <DollarCircleOutlined /> Minh bạch tài chính chiến dịch
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white m-0">
              Tổng quỹ ròng: {formatVND(financial.netFundAmount)}
            </h2>
            <p className="text-xs sm:text-sm text-[#CCFBF1] mt-1.5 mb-0 max-w-2xl">
              Toàn bộ khoản tài trợ được đối soát độc lập và sử dụng 100% cho học bổng học sinh.
            </p>
          </div>

          <div className="bg-white/15 backdrop-blur-md px-4 py-3 rounded-xl border border-white/20 text-right shrink-0">
            <div className="text-xs text-[#CCFBF1]">Số học sinh được hỗ trợ</div>
            <div className="text-2xl font-bold text-white">
              {(progress?.disbursedStudents ?? 0).toLocaleString("vi-VN")} học sinh
            </div>
            <div className="text-xs text-[#99F6E4] mt-0.5 flex items-center justify-end gap-1">
              <CheckCircleOutlined /> {financial.contributionCount.toLocaleString("vi-VN")} lượt đóng góp
            </div>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-white/20">
          <div className="flex justify-between text-xs text-[#CCFBF1] mb-1.5 font-medium">
            <span>Tiến độ hoàn thành mục tiêu gây quỹ</span>
            <span className="text-white font-bold">
              {fundProgressPercent}% / Mục tiêu {formatVND(financial.targetBudget)}
            </span>
          </div>
          <Progress
            percent={fundProgressPercent}
            showInfo={false}
            strokeColor="#5EEAD4"
            railColor="rgba(255,255,255,0.22)"
            size={["100%", 10]}
          />
        </div>
      </div>

      {/* Core Funding & Allocation Figures */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1.5">
            <span className="text-xs font-semibold">Tổng tiền thực nhận</span>
            <WalletOutlined className="text-[#0D9488] text-base" />
          </div>
          <div className="text-xl font-bold text-[#163B40]">{formatVND(financial.fundedAmount)}</div>
          <div className="text-xs text-slate-500 mt-1">Tổng các khoản đóng góp hợp lệ</div>
        </Card>

        <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1.5">
            <span className="text-xs font-semibold flex items-center gap-1">
              Tổng tiền hoàn trả
              <Tooltip title="Khoản hoàn trả cho nhà tài trợ theo quy định trước khi khóa ngân sách.">
                <InfoCircleOutlined className="text-slate-400 text-xs" />
              </Tooltip>
            </span>
            <RollbackOutlined className="text-amber-600 text-base" />
          </div>
          <div className="text-xl font-bold text-amber-700">{formatVND(financial.refundedAmount)}</div>
          <div className="text-xs text-slate-500 mt-1">Đã hoàn về nhà tài trợ</div>
        </Card>

        <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1.5">
            <span className="text-xs font-semibold">Tổng quỹ ròng</span>
            <CheckCircleOutlined className="text-[#0D9488] text-base" />
          </div>
          <div className="text-xl font-bold text-[#0F766E]">{formatVND(financial.netFundAmount)}</div>
          <div className="text-xs text-slate-500 mt-1">Quỹ ròng sau hoàn trả</div>
        </Card>

        <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1.5">
            <span className="text-xs font-semibold">Nguồn quỹ chưa phân bổ</span>
            <DollarCircleOutlined className="text-[#0F766E] text-base" />
          </div>
          <div className="text-xl font-bold text-slate-800">
            {formatVND(financial.remainingAvailableFund)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Quỹ dư chưa cấp học bổng</div>
        </Card>
      </div>

      {/* Scholarship Grant & Tuition Utilization */}
      {progress?.schoolNominationProgress && progress.schoolNominationProgress.length > 0 && (
        <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <h4 className="text-sm sm:text-base font-bold text-[#163B40] m-0">Tiến độ theo trường</h4>
            <Tag color="cyan" className="rounded-full m-0">{financial.officialSlotCount || financial.expectedSlots} suất chính thức</Tag>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
              <thead><tr className="border-b border-[#D6E5E2] text-slate-500">
                <th className="py-2 pr-3 font-semibold">Trường</th><th className="py-2 px-2 font-semibold">Phân bổ</th>
                <th className="py-2 px-2 font-semibold">Đề cử</th><th className="py-2 px-2 font-semibold">Chấp nhận</th>
                <th className="py-2 px-2 font-semibold">Trả lại</th><th className="py-2 px-2 font-semibold">Đã cấp</th><th className="py-2 pl-2 font-semibold">Trạng thái</th>
              </tr></thead>
              <tbody>{progress.schoolNominationProgress.map((school) => (
                <tr key={school.organizationId} className="border-b border-slate-100 last:border-0">
                  <td className="py-2.5 pr-3 font-medium text-[#163B40]">{school.schoolName}</td>
                  <td className="py-2.5 px-2">{school.quota}</td><td className="py-2.5 px-2">{school.nominatedCount}</td>
                  <td className="py-2.5 px-2">{school.acceptedCount}</td><td className="py-2.5 px-2">{school.returnedSlots}</td><td className="py-2.5 px-2">{school.awardedCount}</td>
                  <td className="py-2.5 pl-2 text-slate-600">{SCHOOL_NOMINATION_STATUS_LABELS[school.status] || school.status}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <h4 className="text-sm sm:text-base font-bold text-[#163B40] m-0 flex items-center gap-2">
            <BookOutlined className="text-[#0D9488]" />
            Tình hình cấp và sử dụng học bổng
          </h4>
          <Tag color="cyan" className="rounded-full m-0 w-fit text-xs font-semibold">
            <TeamOutlined className="mr-1" />
            {(progress?.disbursedStudents ?? 0).toLocaleString("vi-VN")} học sinh được hỗ trợ
          </Tag>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#F5FAF9] p-4 rounded-xl border border-[#D6E5E2]/80">
          <div>
            <div className="text-xs text-slate-500 mb-1">Tổng giá trị học bổng đã cấp</div>
            <div className="text-lg font-bold text-[#0F766E]">
              {formatVND(financial.totalScholarshipValueGranted)}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Định mức {formatVND(financial.awardAmountPerStudent)}/suất
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 mb-1">
              Giá trị học bổng đã sử dụng thanh toán học phí
            </div>
            <div className="text-lg font-bold text-[#163B40]">
              {formatVND(financial.usedAmount)} ({usedPercent}%)
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Học sinh đã dùng để đăng ký khóa học
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 mb-1">Giá trị học bổng chưa sử dụng</div>
            <div className="text-lg font-bold text-slate-700">
              {formatVND(financial.unusedScholarshipValue)}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">Số dư học bổng còn hiệu lực</div>
          </div>
        </div>
      </Card>

      {/* Participating Verification Organizations */}
      <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <h4 className="text-sm sm:text-base font-bold text-[#163B40] m-0 flex items-center gap-2">
            <BankOutlined className="text-[#0D9488]" />
            Các đơn vị xác minh tham gia
          </h4>
          <Tag className="rounded-full bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4] font-semibold m-0">
            {participatingOrgs.length > 0
              ? `${participatingOrgs.length} đơn vị`
              : `${progress?.participatingOrganizationsCount ?? 0} đơn vị`}
          </Tag>
        </div>

        {participatingOrgs.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {participatingOrgs.map((org) => (
              <div
                key={org.id}
                className="p-3.5 rounded-xl border border-[#D6E5E2] bg-[#F8FCFB] flex flex-col justify-between gap-1"
              >
                <div className="font-semibold text-sm text-[#163B40] wrap-break-word">{org.name}</div>
                <div className="text-xs text-[#0F766E]">
                  {VERIFICATION_ORG_TYPE_LABELS[org.type as VerificationOrgType] || "Đơn vị xác minh đối tác"}
                </div>
                {org.provinceName && (
                  <div className="text-xs text-slate-500">Khu vực: {org.provinceName}</div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs sm:text-sm text-slate-500 mb-0">
            {(progress?.participatingOrganizationsCount ?? 0) > 0
              ? `Chiến dịch có sự phối hợp thẩm định của ${progress?.participatingOrganizationsCount} đơn vị xác minh đối tác tại địa phương.`
              : "Chưa có đơn vị xác minh được phân công trong chiến dịch này."}
          </p>
        )}
      </Card>
    </div>
  );
};
