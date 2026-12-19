import { formatSubjectLabel } from "../../../utils/subjectLabel";
import { useEffect, useState } from 'react';
import { 
  Typography, Tag, Button, Row, Col, Card, 
  Modal, Input, Skeleton, Alert, message, Collapse, Tooltip
} from 'antd';
import { 
  CheckCircleOutlined, 
  CloseCircleOutlined,
  EditOutlined,
  BookOutlined,
  ArrowLeftOutlined,
} from '@ant-design/icons';
import { useLocation, useParams, Link } from 'react-router-dom';
import { AdminPageHero } from '../../../components/admin';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes/routePaths';
import { classService, classKeys } from '../../../services/class.service';
import { CLASS_STATUS_LABELS, CLASS_STATUS_COLORS } from '../../../types/class';
import { GRADE_LEVEL_LABELS } from '../../../types/catalog';
import type { GradeLevel } from '../../../types/catalog';
import { deriveScheduleText } from '../../../api/classAdapters';
import { adaptSessions } from '../../../api/sessionAdapters';
import { getFriendlyErrorMessage } from '../../../utils/apiErrorMap';
import ClassReadinessCard from '../../../components/common/ClassReadinessCard';
import ClassEnrollmentPolicyCard from '../../../components/common/ClassEnrollmentPolicyCard';
import SessionMaterials from '../../../components/common/SessionMaterials';
import { AiClassQualityCard } from '../../ai-assist/AiAdminTools';
import { AdminClassSyllabus } from '../../learning/AdminSyllabusPanel';
import AdminClassAssignmentsCard from '../../learning/AdminClassAssignmentsCard';
import AdminClassAssessmentsCard from '../../learning/AdminClassAssessmentsCard';
import AdminClassEvaluationsCard from '../../learning/AdminClassEvaluationsCard';
import AdminClassGradebookCard from '../../learning/AdminClassGradebookCard';
import { usePermissions } from '../../family/permissions';

const { Text, Paragraph } = Typography;

const SESSION_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'Đã lên lịch',
  LIVE: 'Đang diễn ra',
  COMPLETED: 'Đã hoàn thành',
  CANCELLED: 'Đã hủy',
};

const TEACHER_VERIFICATION_LABELS: Record<string, string> = {
  VERIFIED: 'Đã xác minh',
  PENDING: 'Chờ duyệt',
  REJECTED: 'Từ chối',
  UNVERIFIED: 'Chưa xác minh',
};

export default function AdminClassDetailPage() {
  const { classId } = useParams<{ classId: string }>();
  const { hash } = useLocation();
  const { can } = usePermissions();
  const canMonitorLearning = can('admin.learning');
  const queryClient = useQueryClient();

  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [isRequestChangesModalOpen, setIsRequestChangesModalOpen] = useState(false);
  const [approveNote, setApproveNote] = useState('');
  const [rejectNote, setRejectNote] = useState('');
  const [requestChangesNote, setRequestChangesNote] = useState('');

  // 1. Fetch Class Detail for Review (Backend: GET /api/admin/classes/:id)
  const { 
    data: cls, 
    isLoading, 
    isError, 
    error 
  } = useQuery({
    queryKey: classKeys.adminDetail(classId!),
    queryFn: () => classService.getClassForReview(classId!),
    enabled: Boolean(classId),
    staleTime: 1000 * 30,
  });

  useEffect(() => {
    if (cls && canMonitorLearning && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [canMonitorLearning, cls, hash]);

  const readinessQuery = useQuery({
    queryKey: classKeys.adminReadiness(classId!),
    queryFn: () => classService.getClassReadiness(classId!),
    enabled: Boolean(classId) && cls?.status === 'PENDING_APPROVAL',
    // Admin often fixes a condition in another tab and comes back
    refetchOnWindowFocus: true,
  });

  // 2. Approve Mutation (Backend: POST /api/admin/classes/:id/approve)
  const approveMutation = useMutation({
    mutationFn: (note?: string) => 
      classService.approveClass(classId!, { reviewNote: note || undefined }),
    onSuccess: () => {
      message.success("Phê duyệt lớp học thành công! Lớp học đã sẵn sàng tuyển sinh.");
      setIsApproveModalOpen(false);
      queryClient.invalidateQueries({ queryKey: classKeys.adminDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: classKeys.adminPending() });
      queryClient.invalidateQueries({ queryKey: classKeys.all });
    },
    onError: (err: unknown) => {
      message.error(getFriendlyErrorMessage(err, "Không thể phê duyệt lớp học."));
      setIsApproveModalOpen(false);
      queryClient.invalidateQueries({ queryKey: classKeys.adminDetail(classId!) });
    },
  });

  // 3. Reject Mutation (Backend: POST /api/admin/classes/:id/reject)
  const rejectMutation = useMutation({
    mutationFn: (note: string) => 
      classService.rejectClass(classId!, { reviewNote: note }),
    onSuccess: () => {
      message.success("Đã từ chối lớp học.");
      setIsRejectModalOpen(false);
      queryClient.invalidateQueries({ queryKey: classKeys.adminDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: classKeys.adminPending() });
      queryClient.invalidateQueries({ queryKey: classKeys.all });
    },
    onError: (err: unknown) => {
      message.error(getFriendlyErrorMessage(err, "Không thể từ chối lớp học."));
      queryClient.invalidateQueries({ queryKey: classKeys.adminDetail(classId!) });
    },
  });

  // 4. Request Changes Mutation (Backend: POST /api/admin/classes/:id/request-changes)
  const requestChangesMutation = useMutation({
    mutationFn: (note: string) =>
      classService.requestChanges(classId!, { reviewNote: note }),
    onSuccess: () => {
      message.success("Đã gửi yêu cầu chỉnh sửa lớp học! Trạng thái lớp chuyển sang NEED_CHANGES.");
      setIsRequestChangesModalOpen(false);
      setRequestChangesNote('');
      queryClient.invalidateQueries({ queryKey: classKeys.adminDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: classKeys.adminPending() });
      queryClient.invalidateQueries({ queryKey: classKeys.all });
    },
    onError: (err: unknown) => {
      message.error(getFriendlyErrorMessage(err, "Không thể gửi yêu cầu chỉnh sửa lớp học."));
      queryClient.invalidateQueries({ queryKey: classKeys.adminDetail(classId!) });
    },
  });

  if (isLoading) {
    return (
      <div className="site-container py-10 min-h-screen">
        <Skeleton active paragraph={{ rows: 10 }} />
      </div>
    );
  }

  if (isError || !cls) {
    return (
      <div className="site-container py-10 min-h-screen">
        <Alert
          type="error"
          showIcon
          message="Không tìm thấy hồ sơ lớp học"
          description={(error as any)?.message || "Lớp học không tồn tại hoặc đã bị xóa."}
          action={
            <Link to={ROUTES.ADMIN.CLASSES}>
              <Button type="primary">Quay lại danh sách</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const isPending = cls.status === 'PENDING_APPROVAL';
  const scheduleDisplay = cls.schedule.length ? deriveScheduleText(cls.schedule) : 'Chưa thiết lập';
  const canApprove = readinessQuery.data?.canApprove === true;
  const isAnySubmitting = approveMutation.isPending || rejectMutation.isPending || requestChangesMutation.isPending;

  const handleApprove = () => {
    approveMutation.mutate(approveNote);
  };

  const handleReject = () => {
    if (!rejectNote.trim()) {
      message.warning("Vui lòng nhập lý do từ chối để giáo viên có thể chỉnh sửa.");
      return;
    }
    rejectMutation.mutate(rejectNote.trim());
  };

  const handleRequestChanges = () => {
    if (!requestChangesNote.trim()) {
      message.warning("Vui lòng nhập nội dung yêu cầu chỉnh sửa bắt buộc.");
      return;
    }
    requestChangesMutation.mutate(requestChangesNote.trim());
  };

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<BookOutlined />}
        title={cls.className}
        crumb={cls.className}
        parents={[{ label: 'Quản lý lớp học', to: ROUTES.ADMIN.CLASSES }]}
        description={
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <Tag color={CLASS_STATUS_COLORS[cls.status]} className="font-bold text-xs px-2.5 py-0.5 rounded-full m-0">
              {CLASS_STATUS_LABELS[cls.status] || 'Đang xử lý'}
            </Tag>
            <Tag color={cls.classType === 'PAID' ? 'cyan' : 'green'} className="font-bold text-xs px-2.5 py-0.5 rounded-full m-0">
              {cls.classType === 'PAID' ? 'Có phí' : 'Miễn phí'}
            </Tag>
            <span className="font-mono text-xs text-slate-500">ID: {cls.id}</span>
          </div>
        }
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={ROUTES.ADMIN.CLASSES}>
              <Button icon={<ArrowLeftOutlined />} className="rounded-xl">
                Quay lại
              </Button>
            </Link>
            {isPending ? (
              <>
                <Button 
                  danger 
                  icon={<CloseCircleOutlined />}
                  className="rounded-xl font-semibold"
                  disabled={isAnySubmitting}
                  onClick={() => setIsRejectModalOpen(true)}
                >
                  Từ chối lớp
                </Button>
                <Button 
                  icon={<EditOutlined />}
                  className="rounded-xl font-semibold border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100 hover:text-amber-800 hover:border-amber-400"
                  disabled={isAnySubmitting}
                  onClick={() => setIsRequestChangesModalOpen(true)}
                >
                  Yêu cầu chỉnh sửa
                </Button>
                <Tooltip title={canApprove ? undefined : 'Cần đạt đủ các điều kiện phê duyệt bên dưới.'}>
                  <Button
                    type="primary"
                    icon={<CheckCircleOutlined />}
                    className="bg-[#0D9488] hover:bg-[#0B746C] disabled:bg-gray-200 disabled:text-gray-500 rounded-xl font-semibold border-none text-white"
                    disabled={isAnySubmitting || !canApprove}
                    onClick={() => setIsApproveModalOpen(true)}
                  >
                    Phê duyệt mở lớp
                  </Button>
                </Tooltip>
              </>
            ) : (
              <Tag className="py-1 px-3 text-xs font-medium m-0">
                Lớp đã được xử lý ({CLASS_STATUS_LABELS[cls.status] || 'Hoàn tất'})
              </Tag>
            )}
          </div>
        }
      />

      {/* Rejection / Approval History Alert if available */}
      {cls.reviewNote && (
        <Alert
          type={cls.status === 'REJECTED' ? 'error' : 'info'}
          showIcon
          className="rounded-xl border"
          message={<span className="font-bold">Ghi chú duyệt của Quản trị viên</span>}
          description={
            <div className="text-sm mt-1">
              <p className="!m-0">{cls.reviewNote}</p>
              {cls.reviewedAt && (
                <span className="text-xs text-gray-500 block mt-1">
                  Thời gian: {new Date(cls.reviewedAt).toLocaleString('vi-VN')}
                </span>
              )}
            </div>
          }
        />
      )}

      {isPending && (
        <ClassReadinessCard
          readiness={readinessQuery.data}
          isFetching={readinessQuery.isFetching}
          isError={readinessQuery.isError}
          // The detail key is the readiness key's prefix: the price shown below is refreshed with it
          onRefresh={() => void queryClient.invalidateQueries({ queryKey: classKeys.adminDetail(classId!) })}
        />
      )}

      <ClassEnrollmentPolicyCard cls={cls} admin />
      <AdminClassSyllabus classId={cls.id} courseId={cls.courseId} />
      {canMonitorLearning && <>
        <section id="bai-tap" className="scroll-mt-4"><AdminClassAssignmentsCard classId={cls.id} /></section>
        <section id="kiem-tra" className="scroll-mt-4"><AdminClassAssessmentsCard classId={cls.id} /></section>
        <section id="danh-gia" className="scroll-mt-4"><AdminClassEvaluationsCard classId={cls.id} /></section>
        <section id="bang-diem" className="scroll-mt-4"><AdminClassGradebookCard classId={cls.id} /></section>
      </>}

      {/* Only a class that has run has reviews, incidents and attendance to read */}
      {['IN_PROGRESS', 'COMPLETED'].includes(cls.status) && <AiClassQualityCard classId={classId!} />}

      {/* 2-Column Info Grid */}
      <Row gutter={[24, 24]}>
        {/* Left Column: Class Info & Sessions */}
        <Col xs={24} lg={15}>
          <div className="flex flex-col gap-6">
            {/* Class Details Card */}
            <Card className="rounded-2xl shadow-sm border-gray-100 p-2" title="Chi tiết Lớp học">
              <Row gutter={[20, 20]} className="text-sm">
                <Col span={12}>
                  <Text className="text-gray-400 block mb-0.5">Loại hình & Giá:</Text>
                  <div className="font-bold text-gray-900 text-base">
                    {cls.formattedPrice}
                  </div>
                </Col>
                <Col span={12}>
                  <Text className="text-gray-400 block mb-0.5">Sĩ số tối đa:</Text>
                  <div className="font-semibold text-gray-800 text-base">
                    {cls.capacity} học viên
                  </div>
                  {cls.enrollmentPolicy && (
                    <div className="text-xs text-slate-500 mt-0.5">
                      Đã xác nhận: {cls.enrollmentPolicy.confirmedCount}/{cls.enrollmentPolicy.minimumEnrollment} · Đang giữ chỗ: {cls.enrollmentPolicy.reservedCount ?? 0} · Còn trống: {cls.enrollmentPolicy.availableCount ?? cls.seatsLeft}
                    </div>
                  )}
                </Col>
                <Col span={12}>
                  <Text className="text-gray-400 block mb-0.5">Ngày khai giảng:</Text>
                  <div className="font-semibold text-gray-800">
                    {cls.startDate ? new Date(cls.startDate).toLocaleDateString('vi-VN') : 'Chưa đặt'}
                  </div>
                </Col>
                <Col span={12}>
                  <Text className="text-gray-400 block mb-0.5">Ngày kết thúc:</Text>
                  <div className="font-semibold text-gray-800">
                    {cls.endDate ? new Date(cls.endDate).toLocaleDateString('vi-VN') : 'Chưa đặt'}
                  </div>
                </Col>
                <Col span={24}>
                  <Text className="text-gray-400 block mb-0.5">Lịch học hàng tuần:</Text>
                  <div className="font-semibold text-teal-700">
                    {scheduleDisplay}
                  </div>
                </Col>
                {cls.description && (
                  <Col span={24}>
                    <Text className="text-gray-400 block mb-1">Mô tả lớp học:</Text>
                    <Paragraph className="text-gray-700 whitespace-pre-line leading-relaxed !m-0 bg-slate-50 p-3 rounded-xl border border-slate-100">
                      {cls.description}
                    </Paragraph>
                  </Col>
                )}
              </Row>
            </Card>

            {/* Sessions Plan Card */}
            <Card className="rounded-2xl shadow-sm border-gray-100 p-2" title={`Buổi học và tài liệu (${cls.sessions?.length || 0} buổi)`}>
              {(!cls.sessions || cls.sessions.length === 0) ? (
                <div className="py-6 text-center text-gray-400 text-sm">
                  Chưa có danh sách buổi học cụ thể.
                </div>
              ) : (
                <Collapse
                  destroyOnHidden
                  items={adaptSessions(cls.sessions).map((session, index) => ({
                    key: session.id,
                    label: (
                      <div className="flex justify-between items-center gap-2 text-sm">
                        <div>
                          <span className="font-semibold text-gray-800">Buổi {index + 1}: {session.title || session.className || 'Buổi học'}</span>
                          <div className="text-xs text-gray-400 mt-0.5">
                            {session.startDatetime ? new Date(session.startDatetime).toLocaleString('vi-VN') : '-'}
                          </div>
                        </div>
                        <Tag color="blue">{SESSION_STATUS_LABELS[session.status || 'SCHEDULED'] || 'Đã lên lịch'}</Tag>
                      </div>
                    ),
                    children: <SessionMaterials sessionId={session.id} />,
                  }))}
                />
              )}
            </Card>
          </div>
        </Col>

        {/* Right Column: Teacher Info & Course Relation */}
        <Col xs={24} lg={9}>
          <div className="flex flex-col gap-6">
            {/* Course Relation Card */}
            <Card className="rounded-2xl shadow-sm border-[#D6E5E2] p-2" title="Khóa học liên kết">
              <div className="flex flex-col gap-2.5 text-sm">
                <div>
                  <Text className="text-gray-400 block mb-0.5">Tiêu đề khóa học:</Text>
                  <div className="font-bold text-teal-800 text-base">{cls.courseTitle}</div>
                </div>
                {cls.course?.subjectName && (
                  <div>
                    <Text className="text-gray-400 block mb-0.5">Môn học:</Text>
                    <div className="font-medium text-gray-800">{formatSubjectLabel(cls.course.subjectName, undefined, cls.course.categoryName)}</div>
                  </div>
                )}
                {cls.course?.categoryName && (
                  <div>
                    <Text className="text-gray-400 block mb-0.5">Danh mục:</Text>
                    <div className="font-medium text-gray-800">{cls.course.categoryName}</div>
                  </div>
                )}
                {cls.course?.gradeLevel && (
                  <div>
                    <Text className="text-gray-400 block mb-0.5">Khối lớp:</Text>
                    <div className="font-medium text-gray-800">
                      {GRADE_LEVEL_LABELS[cls.course.gradeLevel as GradeLevel] ?? cls.course.gradeLevel}
                    </div>
                  </div>
                )}
              </div>
            </Card>

            {/* Teacher Relation Card */}
            <Card className="rounded-2xl shadow-sm border-[#D6E5E2] p-2" title="Thông tin giảng viên">
              <div className="flex flex-col gap-3 text-sm">
                <div>
                  <Text className="text-gray-400 block mb-0.5">Họ và tên:</Text>
                  <div className="font-bold text-gray-900 text-base">
                    {cls.teacher?.fullName || cls.teacherName || 'Giảng viên'}
                  </div>
                </div>
                {cls.teacher?.email && (
                  <div>
                    <Text className="text-gray-400 block mb-0.5">Email:</Text>
                    <div className="font-mono text-gray-700 text-xs">{cls.teacher.email}</div>
                  </div>
                )}
                <div>
                  <Text className="text-gray-400 block mb-0.5">Xác minh giáo viên:</Text>
                  <Tag color={cls.teacher?.verificationStatus === 'VERIFIED' ? 'success' : 'error'} className="font-bold">
                    {TEACHER_VERIFICATION_LABELS[cls.teacher?.verificationStatus || ''] || 'Không xác định'}
                  </Tag>
                </div>
                {cls.teacher?.qualificationSummary && (
                  <div>
                    <Text className="text-gray-400 block mb-0.5">Trình độ chuyên môn:</Text>
                    <div className="text-gray-700 text-xs">{cls.teacher.qualificationSummary}</div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </Col>
      </Row>

      {/* Modal: Phê duyệt */}
      <Modal
        title="Xác nhận phê duyệt mở lớp"
        open={isApproveModalOpen}
        onCancel={() => setIsApproveModalOpen(false)}
        onOk={handleApprove}
        confirmLoading={approveMutation.isPending}
        okText="Phê duyệt ngay"
        cancelText="Hủy"
        okButtonProps={{ className: 'bg-emerald-600 hover:bg-emerald-700' }}
      >
        <p className="text-sm text-gray-600 mt-2">
          Lớp học sẽ chuyển sang trạng thái <strong>Đang mở tuyển sinh</strong> và được hiển thị công khai trên cổng tuyển sinh cho học viên.
        </p>
        <div className="mt-4">
          <label className="text-xs text-gray-500 font-medium block mb-1">Ghi chú xét duyệt (tùy chọn):</label>
          <Input.TextArea
            rows={3}
            placeholder="Nhập ghi chú cho giáo viên..."
            value={approveNote}
            onChange={(e) => setApproveNote(e.target.value)}
          />
        </div>
      </Modal>

      {/* Modal: Từ chối */}
      <Modal
        title="Từ chối mở lớp học"
        open={isRejectModalOpen}
        onCancel={() => setIsRejectModalOpen(false)}
        onOk={handleReject}
        confirmLoading={rejectMutation.isPending}
        okText="Từ chối hồ sơ"
        cancelText="Hủy"
        okButtonProps={{ danger: true }}
      >
        <p className="text-sm text-gray-600 mt-2">
          Vui lòng nêu rõ lý do từ chối để giáo viên có thể bổ sung thông tin hoặc điều chỉnh trước khi gửi duyệt lại.
        </p>
        <div className="mt-4">
          <label className="text-xs text-rose-600 font-semibold block mb-1">Lý do từ chối (bắt buộc):</label>
          <Input.TextArea
            rows={4}
            placeholder="VD: Cần bổ sung thêm thông tin về giáo trình hoặc điều chỉnh thời gian học..."
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
          />
        </div>
      </Modal>

      {/* Modal: Yêu cầu chỉnh sửa */}
      <Modal
        title={
            <div className="flex items-center gap-2 text-amber-600 font-bold">
              <EditOutlined />
              <span>Yêu cầu giáo viên chỉnh sửa lớp học</span>
            </div>
        }
        open={isRequestChangesModalOpen}
        onCancel={() => !requestChangesMutation.isPending && setIsRequestChangesModalOpen(false)}
        confirmLoading={requestChangesMutation.isPending}
        okText="Gửi yêu cầu chỉnh sửa"
        cancelText="Hủy"
        okButtonProps={{ className: "bg-amber-600 hover:bg-amber-700 font-semibold text-white border-none" }}
        onOk={handleRequestChanges}
      >
        <div className="py-3 space-y-3">
          <p className="text-sm text-gray-600">
            Trạng thái lớp sẽ chuyển thành <strong className="text-amber-600">Cần chỉnh sửa</strong>. Giáo viên sẽ nhận được thông báo phản hồi kèm nội dung hướng dẫn bên dưới để hoàn thiện và gửi duyệt lại.
          </p>
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Nội dung yêu cầu chỉnh sửa (bắt buộc) <span className="text-rose-500">*</span>:
            </label>
            <Input.TextArea
              rows={4}
              placeholder="VD: Cần bổ sung đề cương chi tiết các buổi học, điều chỉnh lại mức học phí hoặc cập nhật giáo trình..."
              value={requestChangesNote}
              onChange={(e) => setRequestChangesNote(e.target.value)}
              className="rounded-xl"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
