import { useState } from 'react';
import { Tabs, Table, Tag, Button, Input, Badge, Space, Select, Modal, Alert, message } from 'antd';
import { 
  SearchOutlined, 
  EyeOutlined, 
  ClockCircleOutlined,
  BookOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
import { AdminPageHero, AdminFilterBar, AdminFilterField, AdminTableCard } from '../../../components/admin';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes/routePaths';
import { classService, classKeys } from '../../../services/class.service';
import type { ClassModel, ClassStatus, ClassType } from '../../../types/class';
import { CLASS_STATUS_LABELS, CLASS_STATUS_COLORS } from '../../../types/class';

export default function AdminClassesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'pending' | 'all'>('all');
  const [pendingPage, setPendingPage] = useState(1);
  const [allPage, setAllPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClassStatus | 'all'>('all');
  const [classTypeFilter, setClassTypeFilter] = useState<ClassType | 'all'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'PENDING'>(searchParams.get('enrollmentPlanStatus') === 'PENDING' ? 'PENDING' : 'all');

  const queryClient = useQueryClient();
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

  const pendingCount = pendingData?.total ?? 0;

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
      render: (capacity: number, record: ClassModel) => (
        <span className="text-xs text-gray-600 font-medium">
          {record.enrolledCount} / {capacity}
        </span>
      ),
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
        extra={
          <Button
            onClick={() => navigate("/admin/demo-mode")}
            className="rounded-xl font-semibold border-[#D6E5E2] text-[#0F766E] hover:!border-[#0D9488] hover:!text-[#0F766E]"
          >
            Quản lý lớp demo
          </Button>
        }
      />

      {/* Main Tabs */}
      <AdminTableCard>
        <Tabs
          activeKey={activeTab}
          onChange={(key) => setActiveTab(key as 'pending' | 'all')}
          className="font-medium"
          tabBarStyle={{ padding: "0 20px", margin: 0 }}
          items={[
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
