import React, { useState } from "react";
import {
  Card,
  Tabs,
  Table,
  Button,
  Tag,
  Space,
  Row,
  Col,
  Statistic,
  Alert,
  Tooltip,
} from "antd";
import {
  SendOutlined,
  SwapOutlined,
  StopOutlined,
  EnvironmentOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import {
  verificationAssignmentService,
  assignmentKeys,
} from "../../../../services/verificationAssignment.service";
import type {
  AssignmentGroup,
  VerificationAssignmentItem,
} from "../../../../types/verificationAssignment";
import {
  VERIFICATION_ASSIGNMENT_STATUS_LABELS,
  VERIFICATION_ASSIGNMENT_STATUS_COLORS,
  formatGradeLevelVN,
} from "../../../../types/verificationAssignment";
import dayjs from "dayjs";
import { BulkAssignmentModal } from "./BulkAssignmentModal";
import { TransferAssignmentModal } from "./TransferAssignmentModal";
import { RevokeAssignmentModal } from "./RevokeAssignmentModal";

interface CampaignAssignmentsSectionProps {
  campaignId: string;
}

export const CampaignAssignmentsSection: React.FC<CampaignAssignmentsSectionProps> = ({
  campaignId,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<string>("groups");
  const [selectedAppIds, setSelectedAppIds] = useState<string[]>([]);
  const [targetProvince, setTargetProvince] = useState<string | undefined>();
  const [targetWard, setTargetWard] = useState<string | undefined>();

  // Modals state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [selectedAssignment, setSelectedAssignment] = useState<VerificationAssignmentItem | null>(null);

  // Queries
  const summaryQuery = useQuery({
    queryKey: assignmentKeys.summary(campaignId),
    queryFn: () => verificationAssignmentService.getAssignmentSummary(campaignId),
    enabled: Boolean(campaignId),
  });

  const groupsQuery = useQuery({
    queryKey: assignmentKeys.groups(campaignId),
    queryFn: () => verificationAssignmentService.getAssignmentGroups(campaignId),
    enabled: Boolean(campaignId && activeSubTab === "groups"),
  });

  const [listPage, setListPage] = useState(1);
  const [listStatus, setListStatus] = useState<string | undefined>();

  const listQuery = useQuery({
    queryKey: assignmentKeys.list(campaignId, { page: listPage, status: listStatus }),
    queryFn: () =>
      verificationAssignmentService.listAssignments(campaignId, {
        page: listPage,
        limit: 15,
        status: listStatus,
      }),
    enabled: Boolean(campaignId && activeSubTab === "list"),
  });

  const summary = summaryQuery.data;

  const handleOpenBulkForGroup = (group: AssignmentGroup) => {
    setSelectedAppIds(group.applicationIds);
    setTargetProvince(group.provinceCode || undefined);
    setTargetWard(group.wardCode || undefined);
    setBulkModalOpen(true);
  };

  const handleOpenTransfer = (assignment: VerificationAssignmentItem) => {
    setSelectedAssignment(assignment);
    setTransferModalOpen(true);
  };

  const handleOpenRevoke = (assignment: VerificationAssignmentItem) => {
    setSelectedAssignment(assignment);
    setRevokeModalOpen(true);
  };

  return (
    <div className="space-y-5 pt-2 w-full min-w-0">
      {/* Overview Statistics Cards */}
      <Row gutter={[12, 12]}>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Tổng hồ sơ</span>}
              value={summary?.totalRegistered ?? 0}
              valueStyle={{ color: "#163B40", fontWeight: 800, fontSize: 20 }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Chưa chuẩn hóa</span>}
              value={summary?.unnormalizedCount ?? 0}
              valueStyle={{
                color: (summary?.unnormalizedCount ?? 0) > 0 ? "#D97706" : "#64748B",
                fontWeight: 800,
                fontSize: 20,
              }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Chưa phân công</span>}
              value={summary?.unassignedCount ?? 0}
              valueStyle={{
                color: (summary?.unassignedCount ?? 0) > 0 ? "#0F766E" : "#64748B",
                fontWeight: 800,
                fontSize: 20,
              }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Đã phân công</span>}
              value={summary?.assignedCount ?? 0}
              valueStyle={{ color: "#0D9488", fontWeight: 800, fontSize: 20 }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Đơn vị tiếp nhận</span>}
              value={summary?.receivedByOrgCount ?? 0}
              valueStyle={{ color: "#0F766E", fontWeight: 800, fontSize: 20 }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Đã giao nhân sự</span>}
              value={summary?.assignedToStaffCount ?? 0}
              valueStyle={{ color: "#0D9488", fontWeight: 800, fontSize: 20 }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Đang xác minh</span>}
              value={summary?.receivedByStaffCount ?? 0}
              valueStyle={{ color: "#15803D", fontWeight: 800, fontSize: 20 }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Card size="small" className="border-[#D6E5E2] rounded-2xl shadow-2xs text-center h-full">
            <Statistic
              title={<span className="text-xs text-[#64748B] font-semibold">Cần điều phối</span>}
              value={summary?.needsReallocationCount ?? 0}
              valueStyle={{
                color: (summary?.needsReallocationCount ?? 0) > 0 ? "#DC2626" : "#64748B",
                fontWeight: 800,
                fontSize: 20,
              }}
            />
          </Card>
        </Col>
      </Row>

      {summary && summary.needsReallocationCount > 0 && (
        <Alert
          type="error"
          showIcon
          message="Cảnh báo điều phối đối tác"
          description={`Có ${summary.needsReallocationCount} hồ sơ đang được giao cho tổ chức bị tạm đình chỉ hoặc ngưng hoạt động. Vui lòng sử dụng chức năng Điều chuyển để bàn giao cho đối tác khác.`}
        />
      )}

      {/* Sub Tabs: Groups vs Detail List */}
      <Tabs
        activeKey={activeSubTab}
        onChange={setActiveSubTab}
        items={[
          {
            key: "groups",
            label: (
              <span>
                <EnvironmentOutlined /> Phân nhóm theo địa phương
              </span>
            ),
            children: (
              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <div className="text-xs text-slate-500">
                    Hệ thống tự động phân nhóm hồ sơ theo Tỉnh/Thành phố và Xã/Phường để Admin phân công hàng loạt.
                  </div>
                  {groupsQuery.data?.unnormalizedGroup && (
                    <Tag color="orange" className="rounded-lg">
                      {groupsQuery.data.unnormalizedGroup.totalCount} hồ sơ chưa chuẩn hóa địa bàn
                    </Tag>
                  )}
                </div>

                <div className="w-full min-w-0 overflow-hidden rounded-xl border border-[#D6E5E2] bg-white">
                  <Table
                    size="middle"
                    scroll={{ x: "max-content" }}
                    loading={groupsQuery.isLoading}
                    dataSource={[
                      ...(groupsQuery.data?.groups || []),
                      ...(groupsQuery.data?.unnormalizedGroup ? [groupsQuery.data.unnormalizedGroup] : []),
                    ]}
                    rowKey="groupKey"
                    pagination={{ pageSize: 10 }}
                    columns={[
                      {
                        title: "Tỉnh / Thành phố",
                        dataIndex: "provinceName",
                        key: "province",
                        width: 150,
                        render: (text, r) => (
                          <span className={r.isUnnormalized ? "text-amber-600 italic break-words" : "font-semibold text-slate-800 break-words"}>
                            {text}
                          </span>
                        ),
                      },
                      {
                        title: "Xã / Phường",
                        dataIndex: "wardName",
                        key: "ward",
                        width: 150,
                        render: (text, r) => (
                          <span className={r.isUnnormalized ? "text-amber-600 italic break-words" : "text-slate-700 break-words"}>
                            {text}
                          </span>
                        ),
                      },
                      {
                        title: "Tổng",
                        dataIndex: "totalCount",
                        key: "total",
                        width: 72,
                        align: "center",
                        render: (val) => <span className="font-bold text-slate-800">{val}</span>,
                      },
                      {
                        title: "Chưa giao",
                        dataIndex: "unassignedCount",
                        key: "unassigned",
                        width: 96,
                        align: "center",
                        render: (val) => <Tag color={val > 0 ? "gold" : "default"} className="!mr-0">{val}</Tag>,
                      },
                      {
                        title: "Đã giao",
                        dataIndex: "assignedCount",
                        key: "assigned",
                        width: 88,
                        align: "center",
                        render: (val) => <Tag color={val > 0 ? "teal" : "default"} className="!mr-0">{val}</Tag>,
                      },
                      {
                        title: "Đơn vị đang phụ trách",
                        dataIndex: "assignedOrganizations",
                        key: "assignedOrgs",
                        width: 220,
                        render: (orgs: { id: string; name: string }[]) => {
                          if (!orgs || orgs.length === 0) return <span className="text-slate-400">—</span>;
                          return (
                            <div className="flex flex-wrap gap-1.5 max-w-[220px]">
                              {orgs.map((o) => (
                                <Tag
                                  key={o.id}
                                  className="!m-0 !bg-teal-50 !text-teal-800 !border-teal-200 !whitespace-normal !h-auto !py-0.5 leading-snug"
                                >
                                  {o.name}
                                </Tag>
                              ))}
                            </div>
                          );
                        },
                      },
                      {
                        title: "Đối tác phù hợp (Đề xuất)",
                        dataIndex: "suitablePartners",
                        key: "suitable",
                        width: 230,
                        render: (partners: any[], r) => {
                          if (r.isUnnormalized) {
                            return <span className="text-amber-600 text-xs">Cần Admin xác nhận địa bàn</span>;
                          }
                          if (!partners || partners.length === 0) {
                            return <span className="text-slate-400 text-xs">Chưa có đối tác khớp địa bàn</span>;
                          }
                          return (
                            <div className="flex flex-wrap gap-1.5 max-w-[230px]">
                              {partners.map((p) => (
                                <Tooltip key={p.id} title={`${p.name} (${p.code})`}>
                                  <Tag className="!m-0 !bg-slate-50 !text-slate-700 !border-slate-200 !whitespace-normal !h-auto !py-0.5 leading-snug text-xs">
                                    {p.name}
                                  </Tag>
                                </Tooltip>
                              ))}
                            </div>
                          );
                        },
                      },
                      {
                        title: "Thao tác",
                        key: "action",
                        width: 165,
                        fixed: "right",
                        render: (_, r) => (
                          <Button
                            size="small"
                            type="primary"
                            icon={<SendOutlined />}
                            className="bg-teal-600 hover:bg-teal-700 rounded-lg text-xs"
                            onClick={() => handleOpenBulkForGroup(r)}
                          >
                            Phân công nhóm ({r.totalCount})
                          </Button>
                        ),
                      },
                    ]}
                  />
                </div>
              </div>
            ),
          },
          {
            key: "list",
            label: (
              <span>
                <TeamOutlined /> Danh sách hồ sơ phân công
              </span>
            ),
            children: (
              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <Space wrap>
                    <Button
                      type="primary"
                      icon={<SendOutlined />}
                      className="bg-teal-600 hover:bg-teal-700 rounded-lg"
                      disabled={selectedAppIds.length === 0}
                      onClick={() => setBulkModalOpen(true)}
                    >
                      Phân công {selectedAppIds.length > 0 ? `(${selectedAppIds.length}) hồ sơ đã chọn` : ""}
                    </Button>
                  </Space>
                  <Space wrap size="small">
                    <span className="text-xs text-slate-500">Lọc theo trạng thái:</span>
                    <Button
                      size="small"
                      type={!listStatus ? "primary" : "default"}
                      onClick={() => setListStatus(undefined)}
                    >
                      Tất cả
                    </Button>
                    <Button
                      size="small"
                      type={listStatus === "ASSIGNED_TO_ORGANIZATION" ? "primary" : "default"}
                      onClick={() => setListStatus("ASSIGNED_TO_ORGANIZATION")}
                    >
                      Đã giao đơn vị
                    </Button>
                    <Button
                      size="small"
                      type={listStatus === "RECEIVED_BY_ORGANIZATION" ? "primary" : "default"}
                      onClick={() => setListStatus("RECEIVED_BY_ORGANIZATION")}
                    >
                      Đơn vị tiếp nhận
                    </Button>
                    <Button
                      size="small"
                      type={listStatus === "ASSIGNED_TO_STAFF" ? "primary" : "default"}
                      onClick={() => setListStatus("ASSIGNED_TO_STAFF")}
                    >
                      Đã giao nhân sự
                    </Button>
                  </Space>
                </div>

                <div className="w-full min-w-0 overflow-hidden rounded-xl border border-[#D6E5E2] bg-white">
                  <Table
                    size="middle"
                    scroll={{ x: "max-content" }}
                    loading={listQuery.isLoading}
                    dataSource={listQuery.data?.items || []}
                    rowKey="_id"
                    pagination={{
                      current: listPage,
                      total: listQuery.data?.total || 0,
                      pageSize: 15,
                      onChange: (page) => setListPage(page),
                    }}
                    rowSelection={{
                      selectedRowKeys: selectedAppIds,
                      onChange: (keys) => setSelectedAppIds(keys as string[]),
                    }}
                    columns={[
                      {
                        title: "Mã hồ sơ",
                        dataIndex: "applicationCode",
                        key: "code",
                        width: 145,
                        render: (text) => <span className="font-semibold text-slate-800 whitespace-nowrap">{text}</span>,
                      },
                      {
                        title: "Học sinh",
                        dataIndex: "studentName",
                        key: "name",
                        width: 155,
                        render: (text) => <span className="text-slate-800 font-medium break-words">{text}</span>,
                      },
                      {
                        title: "Khối / Lớp",
                        dataIndex: "gradeLevel",
                        key: "grade",
                        width: 100,
                        render: (text) => <span className="whitespace-nowrap">{formatGradeLevelVN(text)}</span>,
                      },
                      {
                        title: "Trường học",
                        dataIndex: "schoolName",
                        key: "school",
                        width: 170,
                        render: (text) => <span className="text-slate-700 break-words">{text || "—"}</span>,
                      },
                      {
                        title: "Địa bàn cư trú",
                        key: "location",
                        width: 180,
                        render: (_, r) => (
                          <span className="text-xs text-slate-600 break-words">
                            {r.residenceWardName ? `${r.residenceWardName}, ` : ""}{r.residenceProvinceName || "—"}
                          </span>
                        ),
                      },
                      {
                        title: "Đơn vị được giao",
                        key: "org",
                        width: 190,
                        render: (_, r: any) => (
                          <span className="font-medium text-teal-800 break-words">
                            {r.organizationId?.name || "Đơn vị xác minh"}
                          </span>
                        ),
                      },
                      {
                        title: "Nhân sự phụ trách",
                        dataIndex: "assignedStaff",
                        key: "staff",
                        width: 150,
                        render: (staff) => (
                          staff ? (
                            <Tag className="!m-0 !bg-teal-50 !text-teal-700 !border-teal-200 !whitespace-normal !h-auto !py-0.5 leading-snug">
                              {staff.fullName}
                            </Tag>
                          ) : (
                            <span className="text-slate-400 text-xs">Chưa giao</span>
                          )
                        ),
                      },
                      {
                        title: "Hạn hoàn thành",
                        dataIndex: "deadlineAt",
                        key: "deadlineAt",
                        width: 125,
                        render: (date, r: any) => (
                          <Space direction="vertical" size={2}>
                            <span className={`text-xs whitespace-nowrap ${r.isOverdue ? "text-rose-600 font-semibold" : "text-slate-600"}`}>
                              {date ? dayjs(date).format("DD/MM/YYYY") : "Chưa đặt hạn"}
                            </span>
                            {r.isOverdue && <Tag color="error">Quá hạn</Tag>}
                          </Space>
                        ),
                      },
                      {
                        title: "Trạng thái",
                        dataIndex: "status",
                        key: "status",
                        width: 150,
                        render: (status) => (
                          <Tag
                            className="!whitespace-normal !h-auto !py-0.5 leading-snug"
                            color={VERIFICATION_ASSIGNMENT_STATUS_COLORS[status as keyof typeof VERIFICATION_ASSIGNMENT_STATUS_COLORS] || "default"}
                          >
                            {VERIFICATION_ASSIGNMENT_STATUS_LABELS[status as keyof typeof VERIFICATION_ASSIGNMENT_STATUS_LABELS] || status}
                          </Tag>
                        ),
                      },
                      {
                        title: "Thao tác",
                        key: "action",
                        width: 145,
                        fixed: "right",
                        render: (_, r) => (
                          <Space size="small">
                            <Tooltip title="Điều chuyển sang đơn vị khác">
                              <Button
                                size="small"
                                icon={<SwapOutlined />}
                                onClick={() => handleOpenTransfer(r)}
                              >
                                Điều chuyển
                              </Button>
                            </Tooltip>
                            <Tooltip title="Thu hồi phân công">
                              <Button
                                size="small"
                                danger
                                icon={<StopOutlined />}
                                onClick={() => handleOpenRevoke(r)}
                              />
                            </Tooltip>
                          </Space>
                        ),
                      },
                    ]}
                  />
                </div>
              </div>
            ),
          },
        ]}
      />

      {/* Modals */}
      <BulkAssignmentModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        campaignId={campaignId}
        selectedApplicationIds={selectedAppIds}
        initialProvinceCode={targetProvince}
        initialWardCode={targetWard}
        onSuccess={() => {
          setSelectedAppIds([]);
          summaryQuery.refetch();
          groupsQuery.refetch();
          listQuery.refetch();
        }}
      />

      <TransferAssignmentModal
        open={transferModalOpen}
        onClose={() => {
          setTransferModalOpen(false);
          setSelectedAssignment(null);
        }}
        assignment={selectedAssignment}
        onSuccess={() => {
          summaryQuery.refetch();
          groupsQuery.refetch();
          listQuery.refetch();
        }}
      />

      <RevokeAssignmentModal
        open={revokeModalOpen}
        onClose={() => {
          setRevokeModalOpen(false);
          setSelectedAssignment(null);
        }}
        assignment={selectedAssignment}
        onSuccess={() => {
          summaryQuery.refetch();
          groupsQuery.refetch();
          listQuery.refetch();
        }}
      />
    </div>
  );
};
