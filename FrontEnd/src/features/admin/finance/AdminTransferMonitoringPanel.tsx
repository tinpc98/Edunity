import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Select, Space, Table, Tag, Typography } from "antd";
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  SwapOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { financeService } from "../../../services/finance.service";
import { formatVND } from "../../../types/payment";
import AdminKpiCard from "../../../components/admin/AdminKpiCard";
import { AdminFilterBar, AdminFilterField, AdminTableCard } from "../../../components/admin/AdminFilterBar";

const { Text } = Typography;

export default function AdminTransferMonitoringPanel({
  openRefundCase,
}: {
  openRefundCase: (refundId: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("ALL");

  const { data, isLoading } = useQuery({
    queryKey: ["adminEnrollmentTransfers", page, statusFilter],
    queryFn: () => financeService.listAdminEnrollmentTransfers({ page, limit: 15, status: statusFilter }),
  });

  const stats = data?.stats || {
    cancelledV4ClassesCount: 0,
    totalAffectedEnrollments: 0,
    pendingChoiceCount: 0,
    transferredCount: 0,
    refundSelectedCount: 0,
    expiredAutoRefundCount: 0,
    pendingCashAmount: 0,
    reconciliationRequiredCount: 0,
  };
  const items = data?.items || [];
  const total = data?.total || 0;

  const choiceColor: Record<string, string> = {
    PENDING_CHOICE: "gold",
    TRANSFERRED: "green",
    REFUND_SELECTED: "blue",
    EXPIRED_AUTO_REFUND: "orange",
  };

  const columns = [
    {
      title: "Học sinh",
      key: "student",
      render: (_: unknown, row: any) => (
        <Space orientation="vertical" size={1}>
          <Text strong className="text-xs text-[#163B40]">
            {row.student?.fullName || "Học sinh"}
          </Text>
          <Text type="secondary" className="text-[11px]">
            {row.student?.email}
          </Text>
        </Space>
      ),
    },
    {
      title: "Lớp nguồn -> Lớp đích",
      key: "classes",
      render: (_: unknown, row: any) => (
        <Space orientation="vertical" size={2}>
          <div className="text-xs">
            <Text type="secondary">Lớp hủy:</Text>{" "}
            <Text strong>{row.sourceClass?.className || "—"}</Text>
          </div>
          {row.targetClass ? (
            <div className="text-xs text-emerald-700">
              <SwapOutlined /> Chuyển sang: <strong>{row.targetClass.className}</strong>
            </div>
          ) : (
            <Text type="secondary" className="text-[11px]">Chưa chuyển lớp</Text>
          )}
        </Space>
      ),
    },
    {
      title: "Người thanh toán & Nguồn tiền",
      key: "payer",
      render: (_: unknown, row: any) => (
        <Space orientation="vertical" size={1}>
          <Text className="text-xs font-medium">
            {row.payer?.fullName || "—"} {row.payer?.role === "PARENT" ? "(Phụ huynh)" : ""}
          </Text>
          <div className="text-[11px] text-slate-600 tabular-nums">
            Tiền mặt: {formatVND(row.paidViaPayment || 0)}
            {row.paidViaScholarship > 0 ? ` · Học bổng: ${formatVND(row.paidViaScholarship)}` : ""}
          </div>
        </Space>
      ),
    },
    {
      title: "Hạn lựa chọn 48h",
      dataIndex: "deadlineAt",
      key: "deadlineAt",
      render: (val: string) => (
        <span className="text-xs text-slate-600 tabular-nums">
          {val ? new Date(val).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—"}
        </span>
      ),
    },
    {
      title: "Trạng thái lựa chọn",
      key: "choiceStatus",
      render: (_: unknown, row: any) => (
        <Tag color={choiceColor[row.choiceStatus] || "default"} className="border-none font-medium">
          {row.choiceStatusLabel || row.choiceStatus}
        </Tag>
      ),
    },
    {
      title: "Hồ sơ hoàn tiền",
      key: "refund",
      render: (_: unknown, row: any) =>
        row.refundCase ? (
          <Space orientation="vertical" size={2}>
            <Text strong className="text-xs text-[#0F766E]">
              #{row.refundCase.caseNumber}
            </Text>
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => openRefundCase(row.refundCase.id)}
            >
              Mở hồ sơ ({row.refundStatusLabel || row.refundCase.status})
            </Button>
          </Space>
        ) : (
          <Text type="secondary" className="text-xs">Không phát sinh</Text>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminKpiCard
          title="Lớp hủy thiếu sĩ số V4"
          value={stats.cancelledV4ClassesCount}
          icon={<ExclamationCircleOutlined />}
          variant="amber"
          detail={`Học sinh ảnh hưởng: ${stats.totalAffectedEnrollments}`}
        />
        <AdminKpiCard
          title="Đang chờ lựa chọn (48h)"
          value={stats.pendingChoiceCount}
          icon={<ClockCircleOutlined />}
          variant="sky"
          detail={`Tiền thực trả chờ xử lý: ${formatVND(stats.pendingCashAmount || 0)}`}
        />
        <AdminKpiCard
          title="Đã chuyển sang lớp mới"
          value={stats.transferredCount}
          icon={<CheckCircleOutlined />}
          variant="mint"
        />
        <AdminKpiCard
          title="Chọn / Hết hạn hoàn tiền"
          value={(stats.refundSelectedCount || 0) + (stats.expiredAutoRefundCount || 0)}
          icon={<WalletOutlined />}
          variant="teal"
          detail={`Cần đối soát thanh toán muộn: ${stats.reconciliationRequiredCount || 0}`}
        />
      </div>

      <AdminTableCard>
        <AdminFilterBar
          title="Giám sát chuyển lớp & hoàn tiền sau hủy lớp 48h"
          gridClassName="grid-cols-1 sm:grid-cols-[260px_auto]"
          hasFilter={statusFilter !== "ALL"}
          onReset={() => {
            setStatusFilter("ALL");
            setPage(1);
          }}
          summary={
            <>
              Tổng số <span className="font-semibold text-[#0F766E]">{total}</span> đăng ký thuộc luồng xử lý 48 giờ
            </>
          }
        >
          <AdminFilterField label="Trạng thái lựa chọn">
            <Select
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
              className="w-full rounded-xl"
            >
              <Select.Option value="ALL">Tất cả trạng thái</Select.Option>
              <Select.Option value="PENDING_CHOICE">Đang chờ lựa chọn (48h)</Select.Option>
              <Select.Option value="TRANSFERRED">Đã chuyển lớp</Select.Option>
              <Select.Option value="REFUND_SELECTED">Đã chọn hoàn trả</Select.Option>
              <Select.Option value="EXPIRED_AUTO_REFUND">Hết hạn 48h - tự động hoàn</Select.Option>
            </Select>
          </AdminFilterField>
        </AdminFilterBar>

        <div className="overflow-x-auto">
          <Table
            dataSource={items}
            columns={columns}
            rowKey="enrollmentId"
            loading={isLoading}
            scroll={{ x: 900 }}
            pagination={{
              current: page,
              pageSize: 15,
              total,
              onChange: setPage,
              className: "px-5 pb-4",
            }}
          />
        </div>
      </AdminTableCard>
    </div>
  );
}
