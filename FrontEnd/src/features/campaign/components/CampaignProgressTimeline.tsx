import React from "react";
import { Card, Steps, Tag } from "antd";
import {
  HeartOutlined,
  FormOutlined,
  CheckCircleOutlined,
  SafetyCertificateOutlined,
  GiftOutlined,
  FileDoneOutlined,
  BankOutlined,
  EnvironmentOutlined,
} from "@ant-design/icons";
import type { ProgressOverview } from "../../../types/campaignTransparency";

interface CampaignProgressTimelineProps {
  progress?: ProgressOverview | null;
}

export const CampaignProgressTimeline: React.FC<CampaignProgressTimelineProps> = ({ progress }) => {
  if (!progress) return null;

  const getStepStatus = (status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED'): 'wait' | 'process' | 'finish' => {
    switch (status) {
      case 'COMPLETED':
        return 'finish';
      case 'IN_PROGRESS':
        return 'process';
      default:
        return 'wait';
    }
  };

  const getStageIcon = (stage: string) => {
    switch (stage) {
      case 'FUNDING':
        return <HeartOutlined />;
      case 'APPLICATIONS':
        return <FormOutlined />;
      case 'VERIFICATION':
        return <SafetyCertificateOutlined />;
      case 'SELECTION':
        return <CheckCircleOutlined />;
      case 'DISBURSEMENT':
        return <GiftOutlined />;
      case 'REPORTING':
        return <FileDoneOutlined />;
      default:
        return undefined;
    }
  };

  const timeline = progress.timeline || [];
  const inProgressIdx = timeline.findIndex((t) => t.status === "IN_PROGRESS");
  const allCompleted = timeline.length > 0 && timeline.every((t) => t.status === "COMPLETED");
  const currentStepIndex = inProgressIdx >= 0 ? inProgressIdx : allCompleted ? timeline.length : 0;

  const stepItems = timeline.map((t) => ({
    title: <span className="font-semibold text-xs sm:text-sm text-[#163B40]">{t.label}</span>,
    content: (
      <div className="text-xs text-slate-500 mt-1">
        <p className="mb-1.5 leading-snug">{t.description}</p>
        {t.status === "COMPLETED" && (
          <Tag color="success" className="text-[11px] rounded-full">
            Hoàn thành
          </Tag>
        )}
        {t.status === "IN_PROGRESS" && (
          <Tag color="cyan" className="text-[11px] rounded-full">
            Đang thực hiện
          </Tag>
        )}
        {t.status === "PENDING" && (
          <Tag color="default" className="text-[11px] rounded-full">
            Chờ thực hiện
          </Tag>
        )}
      </div>
    ),
    status: getStepStatus(t.status),
    icon: getStageIcon(t.stage),
  }));

  return (
    <div className="space-y-5">
      <Card className="rounded-2xl border-[#D6E5E2] shadow-xs">
        <div className="mb-5">
          <h3 className="text-base sm:text-lg font-bold text-[#163B40] flex items-center gap-2 m-0">
            <span className="w-2 h-5 rounded-full bg-[#0D9488] inline-block" />
            Tiến độ triển khai chiến dịch
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 mb-0">
            Theo dõi quá trình từ lúc tiếp nhận đóng góp đến khi hoàn tất trao học bổng và công bố báo cáo.
          </p>
        </div>

        <div className="py-2 overflow-x-auto">
          <Steps current={currentStepIndex} items={stepItems} responsive size="small" />
        </div>
      </Card>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-3.5 rounded-2xl border border-[#D6E5E2] text-center">
          <div className="text-xs text-slate-500 font-medium mb-1">Hồ sơ đã nộp</div>
          <div className="text-xl font-bold text-[#163B40]">
            {progress.totalApplications.toLocaleString("vi-VN")}
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-[#D6E5E2] text-center">
          <div className="text-xs text-slate-500 font-medium mb-1">Đã thẩm định</div>
          <div className="text-xl font-bold text-[#0F766E]">
            {progress.verifiedApplications.toLocaleString("vi-VN")}
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-[#D6E5E2] text-center">
          <div className="text-xs text-slate-500 font-medium mb-1">Đủ điều kiện</div>
          <div className="text-xl font-bold text-emerald-700">
            {progress.eligibleApplications.toLocaleString("vi-VN")}
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-[#D6E5E2] text-center">
          <div className="text-xs text-slate-500 font-medium mb-1">Suất xét chọn</div>
          <div className="text-xl font-bold text-[#0D9488]">
            {progress.selectedStudents.toLocaleString("vi-VN")}
          </div>
        </div>

        <div className="p-3.5 rounded-2xl border border-[#99F6E4] text-center bg-[#F0FDFA]">
          <div className="text-xs text-[#0F766E] font-medium mb-1">Đã cấp học bổng</div>
          <div className="text-xl font-bold text-[#0D9488]">
            {progress.disbursedStudents.toLocaleString("vi-VN")}
          </div>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-[#D6E5E2] text-center">
          <div className="text-xs text-slate-500 font-medium mb-1 flex items-center justify-center gap-1">
            <BankOutlined className="text-[#0D9488]" /> Đơn vị xác minh
          </div>
          <div className="text-xl font-bold text-[#163B40]">
            {progress.participatingOrganizationsCount.toLocaleString("vi-VN")}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 flex items-center justify-center gap-1">
            <EnvironmentOutlined /> {progress.participatingProvincesCount} địa bàn
          </div>
        </div>
      </div>
    </div>
  );
};
