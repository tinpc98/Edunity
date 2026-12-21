import { useState } from 'react';
import { Tabs, Table, Tag, Button, Input, Badge, Space, Select, Modal, Alert, Card, Row, Col, message } from 'antd';
import { 
  SearchOutlined, 
  EyeOutlined, 
  ClockCircleOutlined,
  BookOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  AppstoreOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { AdminPageHero, AdminFilterBar, AdminFilterField, AdminTableCard } from '../../../components/admin';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes/routePaths';
import { usePermissions } from '../../family/permissions';
import { classService, classKeys } from '../../../services/class.service';
import { demoKey, demoStatus } from '../../demo/demoMode';
import type {
  AdminEnrollmentMonitoringParams,
  ClassModel,
  ClassStatus,
  ClassType,
} from '../../../types/class';
import { CLASS_STATUS_LABELS, CLASS_STATUS_COLORS } from '../../../types/class';

export default function AdminClassesPage() {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'monitoring' | 'pending' | 'all'>('monitoring');
  const [pendingPage, setPendingPage] = useState(1);
  const [allPage, setAllPage] = useState(1);
  const [monitorPage, setMonitorPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClassStatus | 'all'>('all');
  const [classTypeFilter, setClassTypeFilter] = useState<ClassType | 'all'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'PENDING'>(searchParams.get('enrollmentPlanStatus') === 'PENDING' ? 'PENDING' : 'all');

  // Monitoring filters (Prompt 02 Section X)
  const [monitorSearch, setMonitorSearch] = useState('');
  const [monitorClassType, setMonitorClassType] = useState<ClassType | 'all'>('all');
  const [monitorStatus, setMonitorStatus] = useState<ClassStatus | 'ALL'>('OPEN');
  const [monitorSeatStatus, setMonitorSeatStatus] = useState<NonNullable<AdminEnrollmentMonitoringParams['seatStatus']> | 'all'>('all');
  const [monitorTeacherId, setMonitorTeacherId] = useState<string>('all');
  const [monitorDeadlineWindow, setMonitorDeadlineWindow] = useState<NonNullable<AdminEnrollmentMonitoringParams['deadlineWindow']> | 'all'>('all');

  const queryClient = useQueryClient();
  const demoModeStatus = useQuery({ queryKey: [...demoKey, "admin-link"], queryFn: demoStatus, refetchInterval: 5_000, refetchIntervalInBackground: true });
  const [deleteTargetClass, setDeleteTargetClass] = useState<ClassModel | null>(null);
  const [deleteReason, setDeleteReason] = useState<string>('');
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteClassMutation = useMutation({
    mutationFn: ({ classId, reason }: { classId: string; reason?: string }) =>
      classService.deleteClass(classId, reason),
    onSuccess: () => {
      message.success('Đã chuyển lớp học vào Thùng rác thành công!');
      setIsDeleteModalOpen(false);
      setDeleteTargetClass(null);
      setDeleteReason('');
      setDeleteError(null);
      queryClient.invalidateQueries({ queryKey: classKeys.all });
      queryClient.invalidateQueries({ queryKey: ['adminTrash'] });
    },
    onError: (err: any) => {
      const msg =
        err?.message ||
        err?.error ||
        'Không thể xóa lớp học này do có học viên đã đăng ký hoặc lớp đang diễn ra.';
      setDeleteError(msg);
    },
  });

  const handleOpenDeleteModal = (record: ClassModel) => {
    setDeleteTargetClass(record);
    setDeleteReason('');
    setDeleteError(null);
    setIsDeleteModalOpen(true);
  };

  // 1. Pending Classes Query (Backend endpoint: GET /api/admin/classes/pending)
  const { 
    data: pendingData, 
    isLoading: isPendingLoading
  } = useQuery({
    queryKey: classKeys.adminPending({ page: pendingPage }),
    queryFn: () => classService.listPendingClasses({ page: pendingPage, pageSize: 10 }),
    staleTime: 1000 * 30,
  });

  const listParams = {
    page: allPage,
    pageSize: 10,
    search: searchTerm.trim() || undefined,
    status: statusFilter === 'all' ? undefined : statusFilter,
    classType: classTypeFilter === 'all' ? undefined : classTypeFilter,
    enrollmentPlanStatus: planFilter === 'all' ? undefined : planFilter,
  };
  const { 
    data: allData, 
    isLoading: isAllLoading
  } = useQuery({
    queryKey: classKeys.adminList(listParams),
    queryFn: () => classService.listAdminClasses(listParams),
    enabled: activeTab === 'all',
  });

  const monitoringParams: AdminEnrollmentMonitoringParams = {
    page: monitorPage,
    pageSize: 10,
    search: monitorSearch.trim() || undefined,
    classType: monitorClassType === 'all' ? undefined : monitorClassType,
    status: monitorStatus,
    seatStatus: monitorSeatStatus === 'all' ? undefined : monitorSeatStatus,
    teacherId: monitorTeacherId === 'all' ? undefined : monitorTeacherId,
    deadlineWindow: monitorDeadlineWindow === 'all' ? undefined : monitorDeadlineWindow,
  };
  const { data: monitoringData, isLoading: isMonitoringLoading } = useQuery({
    queryKey: classKeys.adminMonitoring(monitoringParams),
    queryFn: () => classService.getAdminEnrollmentMonitoring(monitoringParams),
    staleTime: 1000 * 30,
  });

  const pendingCount = pendingData?.total ?? 0;
  const monitoringSummary = monitoringData?.summary;

  const columns = [
    {
      title: 'Lớp học',
      dataIndex: 'className',
      key: 'className',
      render: (text: string, record: ClassModel) => (
        <div>
          <div className="font-semibold text-gray-900 text-sm hover:text-teal-700 transition-colors">
            {text}
          </div>
          <div className="text-xs text-gray-400 mt-0.5">
            Khóa: <span className="text-teal-700 font-medium">{record.courseTitle}</span>
          </div>
          {record.enrollmentPlan?.status === 'PENDING' && <Tag color="processing" className="mt-1">Chờ duyệt dời lịch</Tag>}
        </div>
      ),
    },
    {
      title: 'Giảng viên',
      dataIndex: 'teacherName',
      key: 'teacherName',
      render: (text: string) => (
        <span className="font-medium text-gray-700 text-sm">{text || 'Giảng viên'}</span>
      ),
    },
    {
      title: 'Loại hình / Học phí',
      key: 'classType',
      render: (_: any, record: ClassModel) => (
        <div>
          <Tag color={record.classType === 'PAID' ? 'cyan' : 'green'} className="!m-0 font-bold text-xs">
            {record.classType === 'PAID' ? 'Có phí' : 'Miễn phí'}
          </Tag>
          <div className="text-xs font-semibold text-gray-700 mt-1">
            {record.formattedPrice}
          </div>
        </div>
      ),
    },
    {
      title: 'Sĩ số',
      dataIndex: 'capacity',
      key: 'capacity',
      render: (capacity: number, record: ClassModel) => {
        const confirmed = record.confirmedCount ?? record.enrolledCount ?? 0;
        const reserved = record.reservedCount ?? 0;
        const available = record.seatsLeft ?? Math.max(0, capacity - record.enrolledCount);
        return (
          <div className="text-xs text-gray-700 leading-5">
            <div className="font-semibold text-[#0F766E]">
              Xác nhận: {confirmed}{record.minimumEnrollment != null ? `/${record.minimumEnrollment}` : ''} · Tối đa: {capacity}
            </div>
            <div className="text-[11px] text-slate-500">
              Giữ chỗ: {reserved} · Còn trống: {available}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status: ClassStatus) => (
        <Tag color={CLASS_STATUS_COLORS[status]} className="font-semibold text-xs !m-0">
          {CLASS_STATUS_LABELS[status] || status}
        </Tag>
      ),
    },
    {
      title: 'Khai giảng',
      dataIndex: 'startDate',
      key: 'startDate',
      render: (date?: string | null) => (
        <span className="text-xs text-gray-500">
          {date ? new Date(date).toLocaleDateString('vi-VN') : 'Chưa đặt'}
        </span>
      ),
    },
    {
      title: 'Hành động',
      key: 'actions',
      render: (_: any, record: ClassModel) => (
        <Space size="small">
          <Button 
            type="primary" 
            size="small"
            icon={<EyeOutlined />}
            className="bg-teal-600 hover:bg-teal-700 rounded-lg font-medium text-xs text-white"
            onClick={() => navigate(ROUTES.ADMIN.CLASS_DETAIL.replace(":classId", record.id))}
          >
            {record.status === 'PENDING_APPROVAL' ? 'Xét duyệt' : 'Chi tiết'}
          </Button>
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleOpenDeleteModal(record)}
          >
            Xóa
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<AppstoreOutlined />}
        title="Quản lý lớp học"
        crumb="Lớp học"
        description="Giám sát, theo dõi và phê duyệt mở lớp trực tuyến từ các giảng viên."
        extra={<Space wrap>
          {can('admin.learning') && <Button onClick={() => navigate(`${ROUTES.ADMIN.HOME}#giam-sat-hoc-tap`)}>Giám sát học tập</Button>}
          {demoModeStatus.data?.enabled && <Button
            onClick={() => navigate("/admin/demo-mode")}
            className="rounded-xl font-semibold border-[#D6E5E2] text-[#0F766E] hover:!border-[#0D9488] hover:!text-[#0F766E]"
          >
            Quản lý lớp demo
          </Button>}
        </Space>}
      />

      {/* Enrollment Monitoring KPI Summary Strip */}
      {monitoringSummary && (
        <Row gutter={[12, 12]}>
          {[
            {
              label: 'Đang tuyển sinh',
              value: monitoringSummary.totalOpen,
              tone: 'border-[#D6E5E2] bg-white text-[#0F766E]',
              onClick: () => {
                setActiveTab('monitoring');
                setMonitorStatus('OPEN');
                setMonitorSeatStatus('all');
                setMonitorPage(1);
              },
            },
            {
              label: 'Đủ điều kiện khai giảng',
              value: monitoringSummary.readyToStartCount,
              tone: 'border-emerald-200 bg-emerald-50/50 text-emerald-700',
              onClick: () => {
                setActiveTab('monitoring');
                setMonitorStatus('OPEN');
                setMonitorSeatStatus('READY');
                setMonitorPage(1);
              },
            },
            {
              label: 'Chưa đủ sĩ số',
              value: monitoringSummary.underfilledCount,
              tone: 'border-amber-200 bg-amber-50/50 text-amber-700',
              onClick: () => {
                setActiveTab('monitoring');
                setMonitorStatus('OPEN');
                setMonitorSeatStatus('UNDERFILLED');
                setMonitorPage(1);
              },
            },
            {
              label: 'Sắp đến hạn chốt (48h)',
              value: monitoringSummary.closingSoonCount,
              tone: 'border-cyan-200 bg-cyan-50/50 text-cyan-800',
              onClick: () => {
                setActiveTab('monitoring');
                setMonitorStatus('OPEN');
                setMonitorSeatStatus('CLOSING_SOON');
                setMonitorPage(1);
              },
            },
            {
              label: 'Đã hết chỗ',
              value: monitoringSummary.fullCount,
              tone: 'border-rose-200 bg-rose-50/50 text-rose-700',
              onClick: () => {
                setActiveTab('monitoring');
                setMonitorStatus('OPEN');
                setMonitorSeatStatus('FULL');
                setMonitorPage(1);
              },
            },
          ].map((card) => (
            <Col xs={12} sm={8} lg={24} xl={4} flex="1" key={card.label}>
              <Card
                hoverable
                onClick={card.onClick}
                className={`rounded-2xl border shadow-2xs ${card.tone}`}
                styles={{ body: { padding: '14px 16px' } }}
              >
                <div className="text-xs font-medium text-slate-500">{card.label}</div>
                <div className="text-2xl font-extrabold mt-1">{card.value}</div>
              </Card>
            </Col>
          ))}
        </Row>
      )}

      {/* Main Tabs */}
      <AdminTableCard>
        <Tabs
          activeKey={activeTab}
          onChange={(key) => setActiveTab(key as 'monitoring' | 'pending' | 'all')}
          className="font-medium"
          tabBarStyle={{ padding: "0 20px", margin: 0 }}
          items={[
            {
              key: 'monitoring',
              label: (
                <Space>
                  <TeamOutlined />
                  <span>Giám sát tuyển sinh</span>
                </Space>
              ),
              children: (
                <div>
                  <AdminFilterBar
                    title="Bộ lọc giám sát tuyển sinh"
                    gridClassName="md:grid-cols-2 xl:grid-cols-3"
                    hasFilter={
                      monitorSearch !== '' ||
                      monitorClassType !== 'all' ||
                      monitorStatus !== 'OPEN' ||
                      monitorSeatStatus !== 'all' ||
                      monitorTeacherId !== 'all' ||
                      monitorDeadlineWindow !== 'all'
                    }
                    onReset={() => {
                      setMonitorSearch('');
                      setMonitorClassType('all');
                      setMonitorStatus('OPEN');
                      setMonitorSeatStatus('all');
                      setMonitorTeacherId('all');
                      setMonitorDeadlineWindow('all');
                      setMonitorPage(1);
                    }}
                  >
                    <AdminFilterField label="Tìm kiếm">
                      <Input
                        placeholder="Tên lớp, khóa học, giảng viên..."
                        prefix={<SearchOutlined className="text-[#64748B]" />}
                        value={monitorSearch}
                        onChange={(e) => { setMonitorSearch(e.target.value); setMonitorPage(1); }}
                        className="rounded-xl"
                        allowClear
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Loại lớp">
                      <Select
                        value={monitorClassType}
                        onChange={(v) => { setMonitorClassType(v); setMonitorPage(1); }}
                        options={[
                          { value: 'all', label: 'Tất cả loại lớp' },
                          { value: 'PAID', label: 'Có phí' },
                          { value: 'FREE', label: 'Miễn phí' },
                        ]}
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Trạng thái lớp">
                      <Select
                        value={monitorStatus}
                        onChange={(v) => { setMonitorStatus(v); setMonitorPage(1); }}
                        options={[
                          { value: 'ALL', label: 'Tất cả trạng thái' },
                          { value: 'OPEN', label: 'Đang tuyển sinh' },
                          { value: 'PENDING_APPROVAL', label: 'Chờ duyệt' },
                          { value: 'IN_PROGRESS', label: 'Đang diễn ra' },
                          { value: 'CANCELLED', label: 'Đã hủy' },
                        ]}
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Tình trạng sĩ số">
                      <Select
                        value={monitorSeatStatus}
                        onChange={(v) => { setMonitorSeatStatus(v); setMonitorPage(1); }}
                        options={[
                          { value: 'all', label: 'Tất cả tình trạng sĩ số' },
                          { value: 'READY', label: 'Đủ điều kiện khai giảng' },
                          { value: 'UNDERFILLED', label: 'Chưa đủ sĩ số khai giảng' },
                          { value: 'AT_RISK', label: 'Nguy cơ thiếu sĩ số (< 48h)' },
                          { value: 'CLOSING_SOON', label: 'Sắp đến hạn chốt (48h)' },
                          { value: 'FULL', label: 'Đã hết chỗ' },
                          { value: 'PAST_CUTOFF', label: 'Đã quá hạn chốt' },
                        ]}
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Giáo viên">
                      <Select
                        showSearch
                        optionFilterProp="label"
                        value={monitorTeacherId}
                        onChange={(v) => { setMonitorTeacherId(v); setMonitorPage(1); }}
                        options={[
                          { value: 'all', label: 'Tất cả giảng viên' },
                          ...(monitoringData?.teachers || []).map((t) => ({ value: t.id, label: t.fullName })),
                        ]}
                      />
                    </AdminFilterField>
                    <AdminFilterField label="Thời hạn tuyển sinh">
                      <Select
                        value={monitorDeadlineWindow}
                        onChange={(v) => { setMonitorDeadlineWindow(v); setMonitorPage(1); }}
                        options={[
                          { value: 'all', label: 'Mọi thời hạn' },
                          { value: 'NEXT_24H', label: 'Chốt trong 24 giờ tới' },
                          { value: 'NEXT_48H', label: 'Chốt trong 48 giờ tới' },
                          { value: 'NEXT_7D', label: 'Chốt trong 7 ngày tới' },
                          { value: 'PAST', label: 'Đã qua hạn chốt' },
                        ]}
                      />
                    </AdminFilterField>
                  </AdminFilterBar>

                  <div className="overflow-x-auto">
                    <Table
                      rowKey="id"
                      scroll={{ x: 1020 }}
                      loading={isMonitoringLoading}
                      dataSource={monitoringData?.items || []}
                      columns={[
                        ...columns.slice(0, 4),
                        {
                          title: 'Hạn chốt tuyển sinh',
                          key: 'enrollmentEnd',
                          render: (_: any, record: ClassModel) => (
                            <div className="text-xs">
                              <div className="font-medium text-slate-700">
                                {record.enrollmentEnd
                                  ? new Date(record.enrollmentEnd).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
                                  : 'Chưa thiết lập'}
                              </div>
                              <div className="mt-0.5 flex flex-wrap gap-1">
                                {record.isReadyToStart && record.minimumEnrollment != null ? (
                                  <Tag color="success" className="!m-0 text-[10px]">Đủ ĐK khai giảng</Tag>
                                ) : record.minimumEnrollment != null && record.status === 'OPEN' ? (
                                  <Tag color={record.isAtRisk ? 'error' : 'warning'} className="!m-0 text-[10px]">
                                    {record.isAtRisk ? 'Nguy cơ thiếu sĩ số' : 'Chưa đủ sĩ số'}
                                  </Tag>
                                ) : null}
                                {record.isClosingSoon && <Tag color="cyan" className="!m-0 text-[10px]">Sắp chốt</Tag>}
                                {record.cutoffPassed && record.status === 'OPEN' && (
                                  <Tag color="default" className="!m-0 text-[10px]">Quá hạn chốt</Tag>
                                )}
                              </div>
                            </div>
                          ),
                        },
                        ...columns.slice(4),
                      ]}
                      pagination={{
                        current: monitorPage,
                        pageSize: monitoringData?.pageSize || 10,
                        total: monitoringData?.total || 0,
                        onChange: (page) => setMonitorPage(page),
                        showTotal: (total) => `Tổng số ${total} lớp đang theo dõi`,
                      }}
                    />
                  </div>
                </div>
              ),
            },
            {
              key: 'pending',
              label: (
                <Space>
                  <ClockCircleOutlined />
                  <span>Hàng đợi chờ duyệt</span>
                  {pendingCount > 0 && (
                    <Badge count={pendingCount} className="ml-1" />
                  )}
                </Space>
              ),
              children: (
                <div className="overflow-x-auto">
                  <Table
                    rowKey="id"
                    columns={columns}
                    scroll={{ x: 960 }}
                    dataSource={pendingData?.items || []}
                    loading={isPendingLoading}
                    pagination={{
                      current: pendingPage,
                      pageSize: pendingData?.pageSize || 10,
                      total: pendingData?.total || 0,
                      onChange: (page) => setPendingPage(page),
                      showTotal: (total) => `Tổng số ${total} lớp chờ duyệt`,
                    }}
                  />
                </div>
              ),
            },
            {
              key: 'all',
              label: (
                <Space>
                  <BookOutlined />
                  <span>Tất cả lớp học hệ thống</span>
                </Space>
              ),
              children: (
                <div>
                  <AdminFilterBar
                    title="Bộ lọc lớp học"
                    gridClassName="md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_160px_150px_190px_auto]"
                    hasFilter={searchTerm !== '' || statusFilter !== 'all' || classTypeFilter !== 'all' || planFilter !== 'all'}
                    onReset={() => { setSearchTerm(''); setStatusFilter('all'); setClassTypeFilter('all'); setPlanFilter('all'); setAllPage(1); }}
                  >
                    <AdminFilterField label="Tìm kiếm">
                    <Input
                      placeholder="Tên lớp, khóa học..."
                      prefix={<SearchOutlined className="text-[#64748B]" />}
                      value={searchTerm}
                      onChange={(e) => { setSearchTerm(e.target.value); setAllPage(1); }}
                      className="rounded-xl"
                      allowClear
                    />
                    </AdminFilterField>
                    <AdminFilterField label="Trạng thái">
                    <Select
                      value={statusFilter}
                      onChange={(v) => { setStatusFilter(v); setAllPage(1); }}
                      options={[
                        { value: 'all', label: 'Tất cả trạng thái' },
                        ...Object.entries(CLASS_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                      ]}
                    />
                    </AdminFilterField>
                    <AdminFilterField label="Học phí">
                    <Select
                      value={classTypeFilter}
                      onChange={(v) => { setClassTypeFilter(v); setAllPage(1); }}
                      options={[
                        { value: 'all', label: 'Tất cả mức học phí' },
                        { value: 'FREE', label: 'Miễn phí' },
                        { value: 'PAID', label: 'Có phí' },
                      ]}
                    />
                    </AdminFilterField>
                    <AdminFilterField label="Dời lịch">
                    <Select
                      value={planFilter}
                      onChange={(v) => { setPlanFilter(v); setAllPage(1); }}
                      options={[{ value: 'all', label: 'Tất cả lớp' }, { value: 'PENDING', label: 'Chờ duyệt dời lịch' }]}
                    />
                    </AdminFilterField>
                  </AdminFilterBar>

                  <div className="overflow-x-auto">
                  <Table
                    rowKey="id"
                    columns={columns}
                    scroll={{ x: 960 }}
                    dataSource={allData?.items || []}
                    loading={isAllLoading}
                    pagination={{
                      current: allPage,
                      pageSize: allData?.pageSize || 10,
                      total: allData?.total || 0,
                      onChange: (page) => setAllPage(page),
                      showTotal: (total) => `Tổng số ${total} lớp học`,
                    }}
                  />
                  </div>
                </div>
              ),
            },
          ]}
        />
      </AdminTableCard>

      {/* Soft Delete Confirmation Modal */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-rose-600 font-bold">
            <ExclamationCircleOutlined />
            <span>Chuyển lớp học vào Thùng rác</span>
          </div>
        }
        open={isDeleteModalOpen}
        onCancel={() => {
          setIsDeleteModalOpen(false);
          setDeleteTargetClass(null);
          setDeleteError(null);
        }}
        confirmLoading={deleteClassMutation.isPending}
        okText="Chuyển vào Thùng rác"
        cancelText="Hủy"
        okButtonProps={{ danger: true }}
        onOk={() => {
          if (deleteTargetClass) {
            deleteClassMutation.mutate({ classId: deleteTargetClass.id, reason: deleteReason });
          }
        }}
      >
        {deleteTargetClass && (
          <div className="space-y-4 pt-2">
            <p className="text-sm text-gray-700">
              Bạn có chắc chắn muốn chuyển lớp học{" "}
              <strong className="text-teal-700">&ldquo;{deleteTargetClass.className}&rdquo;</strong>{" "}
              vào Thùng rác không?
            </p>

            {deleteTargetClass.enrolledCount > 0 && (
              <Alert
                type="warning"
                showIcon
                message="Cảnh báo ràng buộc học viên"
                description={`Lớp học hiện đang có ${deleteTargetClass.enrolledCount} học viên đã ghi danh. Nếu học viên đã thanh toán, hệ thống sẽ từ chối xóa để bảo vệ quyền lợi học tập.`}
                className="rounded-xl"
              />
            )}

            {deleteError && (
              <Alert
                type="error"
                showIcon
                message="Không thể xóa lớp học"
                description={deleteError}
                className="rounded-xl border-red-200"
              />
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                Lý do xóa (ghi nhận nhật ký kiểm toán):
              </label>
              <Input.TextArea
                rows={3}
                placeholder="Nhập lý do xóa lớp học..."
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="rounded-xl"
              />
            </div>

            <p className="text-[11px] text-gray-500 italic">
              * Lớp học sẽ được ẩn khỏi trang công khai và các buổi học chưa diễn ra sẽ được hủy lịch. Bạn có thể khôi phục lớp từ trang Thùng rác.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
