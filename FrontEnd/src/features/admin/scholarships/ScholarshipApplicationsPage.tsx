import { useState, type FormEvent } from 'react';
import { Input, InputNumber, Button, Table, Tag, Avatar, Select, message, Pagination } from 'antd';
import { 
  SearchOutlined, 
  ClockCircleOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  FileDoneOutlined,
  SyncOutlined,
  BookOutlined,
  TeamOutlined,
  SendOutlined,
  BankOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '../../../routes/routePaths';
import {
  scholarshipApplicationService,
  scholarshipApplicationKeys,
} from '../../../services/scholarshipApplication.service';
import { campaignService, campaignKeys } from '../../../services/campaign.service';
import type { ScholarshipApplication } from '../../../types/scholarship';
import { formatVND } from '../../../types/payment';
import { AdminPageHero, AdminFilterBar, AdminFilterField, AdminTableCard } from '../../../components/admin';
import AdminKpiCard from '../../../components/admin/AdminKpiCard';
import { BulkAssignmentModal } from '../campaigns/components/BulkAssignmentModal';
import { resolveAdminApplicationStatusDisplay } from './scholarshipStatusDisplay';

export default function ScholarshipApplicationsPage() {
  const navigate = useNavigate();
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [campaignFilter, setCampaignFilter] = useState('ALL');
  const submissionModeFilter = 'ALL';
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [searchText, setSearchText] = useState('');
  const [provinceFilter, setProvinceFilter] = useState('');
  const [residenceProvinceFilter, setResidenceProvinceFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [povertyFilter, setPovertyFilter] = useState('ALL');
  const [hardshipFilter, setHardshipFilter] = useState('ALL');
  const [minPriorityScore, setMinPriorityScore] = useState<number | null>(null);
  const [maxPriorityScore, setMaxPriorityScore] = useState<number | null>(null);
  const [sortByPriority, setSortByPriority] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [assignModalState, setAssignModalState] = useState<{
    open: boolean;
    campaignId: string;
    applicationIds: string[];
    provinceCode?: string;
    wardCode?: string;
    locationContextText?: string;
  }>({ open: false, campaignId: '', applicationIds: [] });

  // Load danh sách chiến dịch để đưa vào dropdown lọc
  const { data: campaignsData } = useQuery({
    queryKey: campaignKeys.adminList({ pageSize: 100 }),
    queryFn: () => campaignService.adminListCampaigns({ pageSize: 100 }),
  });
  const campaignOptions = [
    { value: 'ALL', label: 'Tất cả chiến dịch' },
    ...(campaignsData?.items || []).map((c) => ({
      value: c.id,
      label: c.title,
    })),
  ];

  // Fetch applications & counts trực tiếp từ backend phân trang trên database
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: scholarshipApplicationKeys.adminList({
      status: activeFilter,
      campaignId: campaignFilter,
      submissionMode: submissionModeFilter,
      search: searchText.trim(),
      province: provinceFilter.trim(),
      residenceProvince: residenceProvinceFilter.trim(),
      gradeLevel: gradeFilter,
      hasPovertyCertificate: povertyFilter,
      hardshipCategory: hardshipFilter,
      minPriorityScore,
      maxPriorityScore,
      sortByPriority,
      page,
      pageSize,
    }),
    queryFn: () =>
      scholarshipApplicationService.adminListApplications({
        status: activeFilter,
        campaignId: campaignFilter === 'ALL' ? undefined : campaignFilter,
        submissionMode: submissionModeFilter === 'ALL' ? undefined : submissionModeFilter,
        search: searchText.trim() || undefined,
        province: provinceFilter.trim() || undefined,
        residenceProvince: residenceProvinceFilter.trim() || undefined,
        gradeLevel: gradeFilter === 'ALL' ? undefined : gradeFilter,
        hasPovertyCertificate: povertyFilter === 'ALL' ? undefined : povertyFilter,
        hardshipCategory: hardshipFilter === 'ALL' ? undefined : hardshipFilter,
        minPriorityScore: minPriorityScore ?? undefined,
        maxPriorityScore: maxPriorityScore ?? undefined,
        sortByPriority,
        page,
        pageSize,
      }),
  });

  const counts = data?.counts || {
    all: data?.total ?? 0,
    submitted: 0,
    pendingAdminReview: 0,
    needMoreInfo: 0,
    dossierVerified: 0,
    approved: 0,
    rejected: 0,
    withdrawn: 0,
  };

  const items = data?.items || [];

  const columns = [
    {
      title: 'Mã hồ sơ',
      dataIndex: 'applicationCode',
      key: 'applicationCode',
      width: 130,
      render: (code: string, record: ScholarshipApplication) => (
        <span className="font-mono text-xs font-bold text-gray-800">
          {code || record.id.substring(0, 10).toUpperCase()}
        </span>
      ),
    },
    {
      title: 'Học sinh',
      dataIndex: 'studentName',
      key: 'studentName',
      width: 180,
      render: (text: string) => {
        const displayName = text || 'Học viên';
        const initials = displayName.substring(0, 2).toUpperCase();
        return (
          <div className="flex items-center gap-2.5">
            <Avatar className="bg-teal-50 text-teal-800 border border-teal-200 font-bold shrink-0">{initials}</Avatar>
            <div className="font-bold text-[#163B40] text-sm truncate">{displayName}</div>
          </div>
        );
      },
    },
    {
      title: 'Chiến dịch',
      dataIndex: 'campaignTitle',
      key: 'campaignTitle',
      width: 240,
      render: (text: string, record: ScholarshipApplication) => (
        <div className="min-w-0">
          <div className="font-semibold text-gray-900 truncate" title={text || 'Chiến dịch học bổng'}>{text || 'Chiến dịch học bổng'}</div>
          {record.awardAmountPerStudent > 0 && (
            <div className="text-xs text-teal-700 font-semibold">
              Định mức: {formatVND(record.awardAmountPerStudent)}
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Ngày nộp',
      dataIndex: 'submittedAt',
      key: 'submittedAt',
      width: 110,
      render: (dateStr: string) => (
        <span className="text-xs text-gray-600 font-medium">
          {dateStr ? new Date(dateStr).toLocaleDateString('vi-VN', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          }) : '—'}
        </span>
      ),
    },
    {
      title: 'Điểm ưu tiên',
      key: 'priorityScore',
      width: 120,
      render: (_: any, record: ScholarshipApplication) => {
        const isOrgBased = record.verificationWorkflow !== 'LEGACY_DIRECT';
        if (isOrgBased) {
          const rep = record.verificationReport;
          const verifiedScore =
            rep?.adminAcceptedPriorityScore ??
            rep?.approvedPriorityScore ??
            null;
          const badge =
            rep?.adminAcceptedPriorityScore != null
              ? { label: 'Đã duyệt', color: 'success' }
              : rep?.approvedPriorityScore != null
                ? { label: 'Chờ duyệt', color: 'cyan' }
                : { label: 'Chưa chấm', color: 'default' };
          return (
            <div className="flex flex-col gap-1 items-start">
              {verifiedScore !== null ? (
                <Tag color="blue" className="font-semibold !m-0">
                  {verifiedScore} điểm
                </Tag>
              ) : (
                <span className="text-gray-400 text-xs">Chưa chấm</span>
              )}
              <Tag color={badge.color} className="text-[10px] uppercase font-bold !m-0">
                {badge.label}
              </Tag>
            </div>
          );
        }

        const score = record.screeningResult?.layer2Score;
        const statusKey =
          record.screeningResult?.scoreStatus ||
          (record.status === 'APPROVED'
            ? 'OFFICIAL'
            : record.status === 'DOSSIER_VERIFIED'
            ? 'VERIFIED'
            : score != null
            ? 'AUTOMATIC'
            : 'UNSCORED');
        const statusConfig: Record<string, { label: string; color: string }> = {
          UNSCORED: { label: 'Chưa chấm', color: 'default' },
          AUTOMATIC: { label: 'Tự động', color: 'processing' },
          VERIFIED: { label: 'Đã duyệt', color: 'success' },
          ADJUSTED: { label: 'Điều chỉnh', color: 'purple' },
          OFFICIAL: { label: 'Chính thức', color: 'gold' },
        };
        const config = statusConfig[statusKey] || statusConfig.UNSCORED;
        return (
          <div className="flex flex-col gap-1 items-start">
            {score !== null && score !== undefined ? (
              <Tag color="blue" className="font-semibold !m-0">
                {score} điểm
              </Tag>
            ) : (
              <span className="text-gray-400 text-xs">0 điểm</span>
            )}
            <Tag color={config.color} className="text-[10px] uppercase font-bold !m-0">
              {config.label}
            </Tag>
          </div>
        );
      },
    },
    {
      title: 'Tình trạng & Đơn vị xác minh',
      key: 'statusInfo',
      render: (_: any, record: ScholarshipApplication) => {
        const assign = record.currentAssignment;
        const statusDisplay = resolveAdminApplicationStatusDisplay(record);

        return (
          <div className="flex flex-col gap-1 items-start">
            <Tag color={statusDisplay.color} className="m-0 font-semibold">
              {statusDisplay.label}
            </Tag>
            {assign?.organizationName ? (
              <span className="text-[11px] text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200 flex items-center gap-1">
                <BankOutlined /> {assign.organizationName}
                {assign.staffName ? ` · ${assign.staffName}` : ''}
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">
                {[
                  record.applicantInfo?.residenceWardName,
                  record.applicantInfo?.residenceProvinceName,
                ]
                  .filter(Boolean)
                  .join(', ') || 'Chưa phân công đơn vị'}
              </span>
            )}
          </div>
        );
      },
    },
    {
      title: 'Hành động',
      key: 'action',
      render: (_: any, record: ScholarshipApplication) => {
        const canAssign =
          record.verificationWorkflow !== 'LEGACY_DIRECT' &&
          record.status === 'SUBMITTED' &&
          !record.currentAssignment;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {canAssign && (
              <Button
                type="primary"
                size="small"
                icon={<SendOutlined />}
                className="rounded-lg font-medium text-xs bg-teal-600 hover:bg-teal-700"
                onClick={() =>
                  setAssignModalState({
                    open: true,
                    campaignId: record.campaignId,
                    applicationIds: [record.id],
                    provinceCode: record.applicantInfo?.residenceProvinceCode || undefined,
                    wardCode: record.applicantInfo?.residenceWardCode || undefined,
                    locationContextText: [
                      record.applicantInfo?.residenceWardName,
                      record.applicantInfo?.residenceProvinceName,
                      record.schoolInfo?.schoolName,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  })
                }
              >
                Phân công
              </Button>
            )}
            <Button 
              type="primary" 
              ghost 
              size="small"
              className="rounded-lg font-medium text-xs"
              onClick={() => navigate(ROUTES.ADMIN.SCHOLARSHIP_APPLICATION_REVIEW.replace(':applicationId', record.id))}
            >
              Xem hồ sơ
            </Button>
          </div>
        );
      },
    },
  ];

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
  };

  const handleResetFilters = () => {
    setSearchText('');
    setCampaignFilter('ALL');
    setProvinceFilter('');
    setResidenceProvinceFilter('');
    setGradeFilter('ALL');
    setPovertyFilter('ALL');
    setHardshipFilter('ALL');
    setMinPriorityScore(null);
    setMaxPriorityScore(null);
    setSortByPriority(false);
    setActiveFilter('ALL');
    setPage(1);
  };

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<BookOutlined />}
        title="Quản lý hồ sơ học bổng"
        crumb="Hồ sơ học bổng"
        description="Phân công đơn vị xác minh, duyệt kết quả và theo dõi tiến độ hồ sơ."
        extra={
          <div className="flex items-center gap-2">
            <Button
              icon={<SyncOutlined spin={isFetching} />}
              onClick={() => refetch()}
              disabled={isFetching}
              className="rounded-xl"
            >
              Làm mới
            </Button>
          </div>
        }
      />

      {/* 6 Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <AdminKpiCard
          title="Tất cả hồ sơ"
          value={counts.all.toLocaleString("vi-VN")}
          icon={<TeamOutlined />}
          variant="teal"
          onClick={() => { setActiveFilter('ALL'); setPage(1); }}
        />
        <AdminKpiCard
          title="Chờ Admin duyệt"
          value={(counts.pendingAdminReview ?? 0).toLocaleString("vi-VN")}
          icon={<SafetyCertificateOutlined />}
          variant="sky"
          onClick={() => { setActiveFilter('PENDING_ADMIN_REVIEW'); setPage(1); }}
        />
        <AdminKpiCard
          title="Đủ ĐK xét chọn"
          value={counts.dossierVerified.toLocaleString("vi-VN")}
          icon={<FileDoneOutlined />}
          variant="mint"
          onClick={() => { setActiveFilter('DOSSIER_VERIFIED'); setPage(1); }}
        />
        <AdminKpiCard
          title="Đã cấp học bổng"
          value={counts.approved.toLocaleString("vi-VN")}
          icon={<CheckCircleOutlined />}
          variant="teal"
          onClick={() => { setActiveFilter('APPROVED'); setPage(1); }}
        />
        <AdminKpiCard
          title="Đang xác minh"
          value={counts.submitted.toLocaleString("vi-VN")}
          icon={<ClockCircleOutlined />}
          variant="amber"
          onClick={() => { setActiveFilter('SUBMITTED'); setPage(1); }}
        />
        <AdminKpiCard
          title="Không đạt"
          value={counts.rejected.toLocaleString("vi-VN")}
          icon={<CloseCircleOutlined />}
          variant="rose"
          onClick={() => { setActiveFilter('REJECTED'); setPage(1); }}
        />
      </div>

      {/* Main Data Table + Filter bar */}
      <AdminTableCard>
        <form onSubmit={handleSearchSubmit}>
          <AdminFilterBar
            title="Bộ lọc hồ sơ học bổng"
            gridClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3"
            onReset={handleResetFilters}
            hasFilter={Boolean(
              searchText ||
              campaignFilter !== 'ALL' ||
              provinceFilter ||
              residenceProvinceFilter ||
              gradeFilter !== 'ALL' ||
              povertyFilter !== 'ALL' ||
              hardshipFilter !== 'ALL' ||
              activeFilter !== 'ALL' ||
              minPriorityScore !== null ||
              maxPriorityScore !== null ||
              sortByPriority
            )}
          >
            <AdminFilterField label="Tìm kiếm">
              <Input
                placeholder="Tìm mã hồ sơ, tên học sinh..."
                prefix={<SearchOutlined className="text-slate-400" />}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                allowClear
                className="rounded-xl"
              />
            </AdminFilterField>

            <AdminFilterField label="Chiến dịch">
              <Select
                value={campaignFilter}
                onChange={(val) => { setCampaignFilter(val); setPage(1); }}
                options={campaignOptions}
                showSearch
                filterOption={(input, option) =>
                  (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
                }
                className="w-full rounded-xl"
              />
            </AdminFilterField>

            <AdminFilterField label="Cấp lớp">
              <Select
                value={gradeFilter}
                onChange={(val) => { setGradeFilter(val); setPage(1); }}
                options={[
                  { value: 'ALL', label: 'Mọi cấp lớp' },
                  ...Array.from({ length: 12 }, (_, index) => ({ value: `GRADE_${index + 1}`, label: `Lớp ${index + 1}` })),
                  { value: 'UNIVERSITY', label: 'Đại học' },
                  { value: 'COLLEGE', label: 'Cao đẳng' },
                ]}
                className="w-full rounded-xl"
              />
            </AdminFilterField>

            <AdminFilterField label="Tỉnh/Thành trường">
              <Input
                placeholder="VD: Hà Giang, Cao Bằng..."
                value={provinceFilter}
                onChange={(e) => setProvinceFilter(e.target.value)}
                allowClear
                className="rounded-xl"
              />
            </AdminFilterField>

            <AdminFilterField label="Tỉnh/Thành hộ khẩu">
              <Input
                placeholder="VD: Nghệ An, Hà Tĩnh..."
                value={residenceProvinceFilter}
                onChange={(e) => setResidenceProvinceFilter(e.target.value)}
                allowClear
                className="rounded-xl"
              />
            </AdminFilterField>

            <AdminFilterField label="Hộ nghèo">
              <Select
                value={povertyFilter}
                onChange={(val) => { setPovertyFilter(val); setPage(1); }}
                options={[
                  { value: 'ALL', label: 'Hộ nghèo: tất cả' },
                  { value: 'true', label: 'Có giấy chứng nhận' },
                  { value: 'false', label: 'Không có giấy' },
                ]}
                className="w-full rounded-xl"
              />
            </AdminFilterField>

            <AdminFilterField label="Diện khó khăn">
              <Select
                value={hardshipFilter}
                onChange={(val) => { setHardshipFilter(val); setPage(1); }}
                options={[
                  { value: 'ALL', label: 'Mọi diện khó khăn' },
                  { value: 'POOR_HOUSEHOLD', label: 'Hộ nghèo' },
                  { value: 'NEAR_POOR_HOUSEHOLD', label: 'Hộ cận nghèo' },
                  { value: 'REMOTE_AREA', label: 'Vùng sâu/vùng xa' },
                  { value: 'ORPHANED', label: 'Mồ côi cha mẹ' },
                ]}
                className="w-full rounded-xl"
              />
            </AdminFilterField>

            <AdminFilterField label="Khoảng điểm ưu tiên">
              <div className="flex items-center gap-1.5">
                <InputNumber
                  min={0}
                  placeholder="Từ"
                  value={minPriorityScore}
                  onChange={(val) => setMinPriorityScore(val)}
                  className="w-full rounded-xl !h-[38px] [&_.ant-input-number-input]:!h-[36px]"
                />
                <span className="text-slate-400">-</span>
                <InputNumber
                  min={0}
                  placeholder="Đến"
                  value={maxPriorityScore}
                  onChange={(val) => setMaxPriorityScore(val)}
                  className="w-full rounded-xl !h-[38px] [&_.ant-input-number-input]:!h-[36px]"
                />
              </div>
            </AdminFilterField>

            <AdminFilterField label="Thao tác">
              <div className="flex items-center gap-2">
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<SearchOutlined />}
                  className="bg-[#0D9488] hover:bg-[#0B746C] rounded-xl font-medium"
                >
                  Lọc
                </Button>
                <Button
                  onClick={() => { setSortByPriority(!sortByPriority); setPage(1); }}
                  type={sortByPriority ? "primary" : "default"}
                  className="rounded-xl"
                >
                  {sortByPriority ? "Ưu tiên: Cao → Thấp" : "Xếp theo điểm"}
                </Button>
              </div>
            </AdminFilterField>
          </AdminFilterBar>
        </form>

        {selectedRowKeys.length > 0 && (
          <div className="mx-4 mb-3 px-4 py-2.5 rounded-xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-teal-900">
              Đã chọn <strong>{selectedRowKeys.length}</strong> hồ sơ chưa phân công
            </span>
            <div className="flex items-center gap-2">
              <Button size="small" onClick={() => setSelectedRowKeys([])}>
                Bỏ chọn
              </Button>
              <Button
                type="primary"
                size="small"
                icon={<SendOutlined />}
                className="bg-teal-600 hover:bg-teal-700 font-semibold"
                onClick={() => {
                  const selectedApps = items.filter((item) =>
                    selectedRowKeys.includes(item.id),
                  );
                  const campaignIds = Array.from(
                    new Set(selectedApps.map((a) => a.campaignId).filter(Boolean)),
                  );
                  if (campaignIds.length !== 1) {
                    message.warning(
                      'Vui lòng chọn các hồ sơ thuộc cùng một chiến dịch để phân công hàng loạt.',
                    );
                    return;
                  }
                  const first = selectedApps[0];
                  setAssignModalState({
                    open: true,
                    campaignId: campaignIds[0],
                    applicationIds: selectedApps.map((a) => a.id),
                    provinceCode: first?.applicantInfo?.residenceProvinceCode || undefined,
                    wardCode: first?.applicantInfo?.residenceWardCode || undefined,
                  });
                }}
              >
                Phân công hàng loạt ({selectedRowKeys.length})
              </Button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <Table
            columns={columns}
            dataSource={items}
            rowKey="id"
            scroll={{ x: 1080 }}
            loading={isLoading}
            pagination={false}
            rowSelection={{
              selectedRowKeys,
              onChange: (keys) => setSelectedRowKeys(keys.map(String)),
              getCheckboxProps: (record: ScholarshipApplication) => ({
                disabled:
                  record.verificationWorkflow === 'LEGACY_DIRECT' ||
                  record.status !== 'SUBMITTED' ||
                  Boolean(record.currentAssignment),
              }),
            }}
            className="border-t border-slate-100"
          />
        </div>

        {data && data.total > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border-t border-slate-100">
            <span className="text-xs text-slate-500 font-medium">
              Hiển thị {(page - 1) * pageSize + 1} - {Math.min(page * pageSize, data.total)} trong tổng số {data.total} hồ sơ
            </span>
            <Pagination
              current={page}
              pageSize={pageSize}
              total={data.total}
              onChange={(p) => setPage(p)}
              showSizeChanger={false}
              size="small"
            />
          </div>
        )}
      </AdminTableCard>

      <BulkAssignmentModal
        open={assignModalState.open}
        onClose={() =>
          setAssignModalState({ open: false, campaignId: '', applicationIds: [] })
        }
        campaignId={assignModalState.campaignId}
        selectedApplicationIds={assignModalState.applicationIds}
        initialProvinceCode={assignModalState.provinceCode}
        initialWardCode={assignModalState.wardCode}
        locationContextText={assignModalState.locationContextText}
        onSuccess={() => {
          setSelectedRowKeys([]);
          void refetch();
        }}
      />
    </div>
  );
}
