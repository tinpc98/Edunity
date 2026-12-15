import { useState } from 'react';
import { 
  Typography, Tabs, Tag, Button, Row, Col, Card, 
  Modal, Form, Input, Skeleton, Alert, message, Dropdown, DatePicker, Popconfirm, Table,
  Avatar, Empty, Tooltip
} from 'antd';
import { 
  CalendarOutlined, 
  TeamOutlined, 
  ClockCircleOutlined, 
  EditOutlined, 
  EllipsisOutlined,
  StarFilled, 
  SendOutlined,
  BookOutlined,
  UserOutlined,
  MessageOutlined,
  DownOutlined,
  RightOutlined,
} from '@ant-design/icons';

import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { ROUTES } from '../../../../routes/routePaths';
import { classService, classKeys } from '../../../../services/class.service';
import { messageService } from '../../../../services/message.service';
import { sessionService, sessionKeys } from '../../../../services/session.service';
import type { UpdateClassPayload, ClassStudentRosterItem, PaymentSourceType, ScheduleEntry } from '../../../../types/class';
import { CLASS_STATUS_LABELS, CLASS_STATUS_COLORS } from '../../../../types/class';
import { deriveScheduleText } from '../../../../api/classAdapters';
import type { Session } from '../../../../types/session';
import { 
  SESSION_STATUS_LABELS, 
  SESSION_STATUS_COLORS 
} from '../../../../types/session';
import { formatOpensAt, formatSessionTimeRange, getTeacherRoomGate, isSessionOverdueNotHosted, JOIN_EARLY_MINUTES } from '../../../../api/sessionAdapters';
import { useNow } from '../../../../hooks/useNow';
import {
  getVerificationGuidanceMessage,
  useTeacherVerification,
} from '../../../../hooks/useTeacherVerification';
import { getFriendlyErrorMessage } from '../../../../utils/apiErrorMap';
import { classScheduleDate, sessionPlanNotice } from '../../../../utils/classForm';
import ClassReadinessCard from '../../../../components/common/ClassReadinessCard';
import ClassRecommendationStatusCard from '../../../../components/common/ClassRecommendationStatusCard';
import AiSessionTools from '../../../ai-assist/AiSessionTools';
import AiCourseCommentButton from '../../../ai-assist/AiCourseCommentButton';
import TeacherAssignmentsTab from '../../../learning/TeacherAssignmentsTab';
import TeacherAssessmentsTab from '../../../learning/TeacherAssessmentsTab';
import TeacherEvaluationsTab from '../../../learning/TeacherEvaluationsTab';
import TeacherGradebookTab from '../../../learning/TeacherGradebookTab';
import { usePermissions } from '../../../family/permissions';
import { learningApi, learningKeys } from '../../../learning/learningApi';
import { evaluationKeys, sessionEvaluationApi } from '../../../learning/sessionEvaluationApi';
import { useAuthStore } from '../../../../stores/auth.store';
import { formatSessionHeading, partitionTeacherSessions, sessionErrorMessage } from './sessionListHelpers';
import ClassConfigForm from '../components/ClassConfigForm';
import EndSessionModal from '../../../../components/common/EndSessionModal';
import ClassEnrollmentPolicyCard from '../../../../components/common/ClassEnrollmentPolicyCard';
import { CLASS_FORM_DEFAULTS, classFormPayload, planBlocker, useClassPlan } from '../components/classConfigFormLogic';

const { Title, Text, Paragraph } = Typography;

export default function TeacherClassDetailPage() {
  const { classId } = useParams<{ classId: string }>();
  const { can } = usePermissions();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isVerified, verificationStatus } = useTeacherVerification();
  const lockTooltip = getVerificationGuidanceMessage(verificationStatus);

  const [params, setParams] = useSearchParams();
  const tab = params.get('tab');
  const activeTab = tab && ['sessions', 'students', 'assignments', 'assessments',
    ...(can('teacher.evaluation') ? ['evaluations'] : []), ...(can('teacher.gradebook') ? ['gradebook'] : []),
    'overview',
  ].includes(tab) ? tab : 'sessions';
  const now = useNow(30_000);
  const viewerId = useAuthStore((state) => state.user?.userId);
  const sessionSummaries = useQuery({ queryKey: [...learningKeys, 'session-summaries', classId, viewerId],
    queryFn: () => learningApi.sessionSummaries(classId!), enabled: Boolean(classId && activeTab === 'sessions'), retry: false });
  const evaluationSummary = useQuery({ queryKey: [...evaluationKeys, 'teacher-summary', classId],
    queryFn: () => sessionEvaluationApi.getClassSummary(classId!, 'teacher'),
    enabled: Boolean(classId && activeTab === 'sessions' && can('teacher.evaluation')), retry: false });
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editForm] = Form.useForm();
  const [editSchedule, setEditSchedule] = useState<ScheduleEntry[]>([]);

  // Student roster & messaging state
  const [isOpeningChat, setIsOpeningChat] = useState<string | null>(null);

  const {
    data: students = [],
    isLoading: isLoadingStudents,
    isError: isStudentsError,
  } = useQuery({
    queryKey: classKeys.teacherStudents(classId!),
    queryFn: () => classService.getClassStudents(classId!),
    enabled: Boolean(classId && isVerified),
  });

  const handleMessageStudent = async (studentId: string | null) => {
    if (!studentId) {
      message.warning("Không thể trò chuyện với học viên này do thiếu thông tin tài khoản");
      return;
    }
    setIsOpeningChat(studentId);
    try {
      const conv = await messageService.openConversation({
        participantId: studentId,
        classId,
      });
      navigate(`${ROUTES.TEACHER.MESSAGES}?id=${conv.id}`);
    } catch (err: any) {
      message.error(err?.message || "Không thể mở cuộc trò chuyện với học viên");
    } finally {
      setIsOpeningChat(null);
    }
  };

  // Session management state

  // 1. Fetch Class Detail via React Query
  const { 
    data: cls, 
    isLoading, 
    isError, 
    error
  } = useQuery({
    queryKey: classKeys.teacherDetail(classId!),
    queryFn: () => classService.getMyClass(classId!),
    enabled: Boolean(classId),
    staleTime: 1000 * 30,
    // Session statuses change by Start / End and the automatic end after +30 minutes
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  // Conditions still to meet, for a class that is not open yet
  const editPlan = useClassPlan(editForm, editSchedule, classId, cls?.standardSessionCount);
  const isEditableStatus = cls?.status === 'DRAFT' || cls?.status === 'NEED_CHANGES';
  const policyQuery = useQuery({
    queryKey: classKeys.teacherPolicy(),
    queryFn: () => classService.getTeacherEnrollmentPolicy(),
    enabled: Boolean(isVerified && isEditableStatus),
    staleTime: 60_000,
  });
  const policyConfig = policyQuery.data;
  const showReadiness = ['DRAFT', 'NEED_CHANGES', 'PENDING_APPROVAL'].includes(cls?.status ?? '');
  const readinessQuery = useQuery({
    queryKey: classKeys.teacherReadiness(classId!),
    queryFn: () => classService.getMyClassReadiness(classId!),
    enabled: Boolean(classId && showReadiness),
  });

  // 2. Mutation: Update Class
  const updateMutation = useMutation({
    mutationFn: (payload: UpdateClassPayload) => classService.updateClass(classId!, payload),
    onSuccess: (updated) => {
      message.success("Cập nhật thông tin lớp học thành công!");
      const notice = sessionPlanNotice(updated.sessionPlan);
      if (notice) message[notice.type](notice.text, notice.type === 'warning' ? 8 : 4);
      setIsEditModalOpen(false);
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: classKeys.teacherList() });
    },
    onError: (err: any) => {
      message.error(getFriendlyErrorMessage(err, "Không thể cập nhật lớp học."));
    },
  });

  // 3. Mutation: Submit Class for Approval
  const submitMutation = useMutation({
    mutationFn: () => classService.submitClass(classId!),
    onSuccess: () => {
      message.success("Đã gửi lớp học cho Quản trị viên duyệt!");
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: classKeys.teacherList() });
    },
    onError: (err: any) => {
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      message.error(getFriendlyErrorMessage(err, "Không thể gửi duyệt lớp học."));
    },
  });

  // 7. Mutation: Cancel Session
  const cancelSessionMutation = useMutation({
    mutationFn: (sessionId: string) => sessionService.cancelSession(sessionId),
    onSuccess: () => {
      message.success("Đã hủy buổi học!");
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: sessionKeys.classSessions(classId!) });
    },
    onError: (err: any) => {
      message.error(sessionErrorMessage(err, "Không thể hủy buổi học."));
    },
  });

  // Renaming a session: only its title changes, its time stays as planned
  const [renamingSession, setRenamingSession] = useState<Session | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState<boolean | null>(null);
  const [reschedulingSession, setReschedulingSession] = useState<Session | null>(null);
  const rescheduleMutation = useMutation({
    mutationFn: ({ id, range, reason }: { id: string; range: [dayjs.Dayjs, dayjs.Dayjs]; reason: string }) =>
      sessionService.requestSessionReschedule(id, { proposedStartDatetime: range[0].toISOString(), proposedEndDatetime: range[1].toISOString(), reason }),
    onSuccess: () => {
      setReschedulingSession(null);
      message.success('Đã gửi đề xuất đổi lịch để quản trị viên xét duyệt.');
    },
  });
  const [sessionTitle, setSessionTitle] = useState('');
  const renameSessionMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => sessionService.updateSession(id, { title }),
    onSuccess: () => {
      message.success("Đã đổi tên buổi học.");
      setRenamingSession(null);
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: sessionKeys.classSessions(classId!) });
    },
    onError: (err: any) => {
      message.error(sessionErrorMessage(err, "Không thể đổi tên buổi học."));
    },
  });

  // 9. Mutation: End Session (IN_PROGRESS only)
  const [endingSessionId, setEndingSessionId] = useState<string | null>(null);
  const endSessionMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => sessionService.endSession(id, reason),
    onSuccess: () => {
      setEndingSessionId(null);
      message.success("Đã kết thúc buổi học và hoàn tất điểm danh!");
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: sessionKeys.classSessions(classId!) });
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể kết thúc buổi học.");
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
          message="Không tìm thấy lớp học"
          description={(error as any)?.message || "Lớp học không tồn tại hoặc bạn không có quyền truy cập."}
          action={
            <Link to={ROUTES.TEACHER.CLASSES}>
              <Button type="primary">Quay lại danh sách lớp</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const isEditable = isVerified && (cls.status === 'DRAFT' || cls.status === 'NEED_CHANGES');
  const isClassActiveForLive = isVerified && (cls.status === 'OPEN' || cls.status === 'IN_PROGRESS');
  const scheduleDisplay = cls.schedule.length ? deriveScheduleText(cls.schedule) : 'Chưa thiết lập';
  const recruiting = cls.status === 'OPEN' && Boolean(cls.enrollmentPolicy);
  const confirmedSeats = cls.enrollmentPolicy?.confirmedCount ?? cls.confirmedCount ?? 0;
  const reservedSeats = cls.enrollmentPolicy?.reservedCount ?? cls.reservedCount ?? 0;
  const displayCount = recruiting ? confirmedSeats : cls.enrolledCount;
  const needsV4DraftUpgrade = Boolean(
    isEditable &&
      policyConfig?.v4PolicyEnabled &&
      (cls.minimumEnrollment !== policyConfig.limits.PAID.minimumEnrollment ||
        cls.capacity < (cls.classType === 'FREE' ? policyConfig.limits.FREE.minCapacity : policyConfig.limits.PAID.minCapacity) ||
        (policyConfig.limits[cls.classType]?.maxCapacity != null &&
          cls.capacity > policyConfig.limits[cls.classType].maxCapacity!))
  );

  const handleOpenEdit = () => {
    const planned = (cls.sessions || []).filter((session) => session.status !== 'CANCELLED').length;
    const v4TargetMin = policyConfig?.v4PolicyEnabled
      ? policyConfig.limits[cls.classType].minimumEnrollment
      : undefined;
    editForm.setFieldsValue({
      className: cls.className,
      classType: cls.classType,
      description: cls.description,
      capacity: cls.capacity,
      minimumEnrollment: v4TargetMin ?? cls.minimumEnrollment ?? undefined,
      price: cls.price,
      enrollmentStart: cls.enrollmentStart ? classScheduleDate(cls.enrollmentStart) : null,
      enrollmentEnd: cls.enrollmentEnd ? classScheduleDate(cls.enrollmentEnd) : null,
      startDate: cls.startDate ? classScheduleDate(cls.startDate) : null,
      sessionCount: planned || CLASS_FORM_DEFAULTS.sessionCount,
    });
    setEditSchedule(cls.schedule);
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async () => {
    try {
      await editForm.validateFields();
    } catch {
      message.error("Vui lòng kiểm tra lại các thông tin được đánh dấu.");
      return;
    }
    const blocker = planBlocker(editSchedule, editPlan);
    if (blocker) {
      message.error(blocker);
      return;
    }
    const payload: UpdateClassPayload = classFormPayload(editForm, editSchedule, editPlan);
    updateMutation.mutate(payload);
  };

  // ---------------- Tab 1: Overview ----------------
  const renderOverview = () => (
    <div className="flex flex-col gap-6 mt-6">
      {needsV4DraftUpgrade && (
        <Alert
          type="warning"
          showIcon
          className="rounded-xl border-amber-300 bg-amber-50"
          message="Cần cập nhật sĩ số lớp trước khi gửi duyệt"
          description="Lớp đang sử dụng mức sĩ số cũ. Bấm Chỉnh sửa lớp để đặt sĩ số tối thiểu 5 học viên và sĩ số tối đa 5–20 (lớp có phí) hoặc 5–35 (lớp miễn phí) trước khi gửi Admin duyệt."
        />
      )}
      {showReadiness && (
        <ClassReadinessCard
          readiness={readinessQuery.data}
          isFetching={readinessQuery.isFetching}
          isError={readinessQuery.isError}
          onRefresh={() => void readinessQuery.refetch()}
          showSubmitHint
        />
      )}

      {classId && ['PENDING_APPROVAL', 'OPEN'].includes(cls?.status ?? '') && (
        <ClassRecommendationStatusCard classId={classId} />
      )}

      {/* Overview Stats */}
      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}>
          <Card className="rounded-2xl shadow-sm border-gray-100 bg-white">
            <div className="flex justify-between items-start mb-2">
              <Text className="text-gray-500 text-xs font-bold uppercase tracking-wider">{recruiting ? 'Đã xác nhận / Tối đa' : 'Sĩ số lớp'}</Text>
              <div className="w-8 h-8 rounded bg-teal-50 flex items-center justify-center text-teal-500">
                <TeamOutlined />
              </div>
            </div>
            <div className="flex items-end gap-2 mb-2">
              <Title level={2} className="!text-2xl !m-0 text-gray-900">{displayCount}</Title>
              <span className="text-gray-500 text-lg mb-1">/ {cls.capacity}</span>
            </div>
            <div className="flex items-center justify-between text-xs font-medium gap-2 flex-wrap">
              <span className="text-amber-600 font-semibold">Giữ chỗ: {reservedSeats}</span>
              <span className="text-gray-500">Còn {cls.seatsLeft} chỗ</span>
            </div>
          </Card>
        </Col>

        <Col xs={12} md={6}>
          <Card className="rounded-2xl shadow-sm border-gray-100 bg-white">
            <div className="flex justify-between items-start mb-2">
              <Text className="text-gray-500 text-xs font-bold uppercase tracking-wider">Loại hình</Text>
              <div className="px-2.5 py-0.5 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-700 font-semibold text-xs whitespace-nowrap">
                {classTypeLabel}
              </div>
            </div>
            <div className="flex items-end gap-2 mb-2">
              <Title level={3} className={`!m-0 ${cls.classType === 'FREE' ? 'text-emerald-600' : 'text-teal-700'}`}>
                {cls.formattedPrice}
              </Title>
            </div>
            <div className="text-xs text-gray-500 font-medium">
              {cls.classType === 'FREE' ? 'Lớp học cộng đồng miễn phí' : 'Học phí trọn khóa'}
            </div>
          </Card>
        </Col>

        <Col xs={12} md={6}>
          <Card className="rounded-2xl shadow-sm border-gray-100 bg-white">
            <div className="flex justify-between items-start mb-2">
              <Text className="text-gray-500 text-xs font-bold uppercase tracking-wider">Số buổi học</Text>
              <div className="w-8 h-8 rounded bg-amber-50 flex items-center justify-center text-amber-500">
                <ClockCircleOutlined />
              </div>
            </div>
            <div className="flex items-end gap-2 mb-2">
              <Title level={2} className="!text-2xl !m-0 text-gray-900">{(cls.sessions || []).length}</Title>
              <span className="text-gray-500 text-lg mb-1">buổi</span>
            </div>
            <div className="text-xs text-gray-500 font-medium">
              Đã lên lịch trong hệ thống
            </div>
          </Card>
        </Col>

        <Col xs={12} md={6}>
          <Card className="rounded-2xl shadow-sm border-gray-100 bg-white">
            <div className="flex justify-between items-start mb-2">
              <Text className="text-gray-500 text-xs font-bold uppercase tracking-wider">Đánh giá trung bình</Text>
              <div className="w-8 h-8 rounded bg-rose-50 flex items-center justify-center text-rose-500">
                <StarFilled />
              </div>
            </div>
            <div className="flex items-end gap-2 mb-2">
              <Title level={2} className="!text-2xl !m-0 text-gray-900">{cls.ratingAverage?.toFixed(1) || '0.0'}</Title>
              <StarFilled className="text-amber-400 text-lg mb-1" />
            </div>
            <div className="text-xs text-gray-500 font-medium">
              {cls.ratingCount || 0} lượt đánh giá từ học viên
            </div>
          </Card>
        </Col>
      </Row>

      {/* Main Details Card */}
      <Card className="rounded-2xl shadow-sm border-gray-100">
        <Title level={4} className="!text-base !mb-4">Thông tin khóa học & Giảng dạy</Title>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
          <div>
            <Text className="text-gray-400 block mb-1">Khóa học chuẩn:</Text>
            <div className="font-semibold text-teal-700 text-base">{cls.courseTitle}</div>
          </div>
          <div>
            <Text className="text-gray-400 block mb-1">Lịch học cố định:</Text>
            <div className="font-semibold text-gray-800">{scheduleDisplay}</div>
          </div>
          <div>
            <Text className="text-gray-400 block mb-1">Thời gian khai giảng:</Text>
            <div className="font-semibold text-gray-800">
              {cls.startDate ? new Date(cls.startDate).toLocaleDateString('vi-VN') : 'Chưa đặt'}
            </div>
          </div>
          <div>
            <Text className="text-gray-400 block mb-1">Thời gian kết thúc:</Text>
            <div className="font-semibold text-gray-800">
              {cls.endDate ? new Date(cls.endDate).toLocaleDateString('vi-VN') : 'Chưa đặt'}
            </div>
          </div>
        </div>

        {cls.description && (
          <div className="mt-6 pt-6 border-t border-gray-100">
            <Text className="text-gray-400 block mb-2 font-medium">Mô tả chi tiết lớp học:</Text>
            <Paragraph className="text-gray-700 leading-relaxed whitespace-pre-line !m-0">
              {cls.description}
            </Paragraph>
          </div>
        )}
      </Card>
    </div>
  );

  // ---------------- Tab 2: Sessions List ----------------
  const sessionsList = (cls.sessions || []) as Session[];
  const { upcoming: upcomingSessions, history: historySessions, nearestUpcomingId } = partitionTeacherSessions(sessionsList, now);
  const showHistory = historyExpanded ?? (upcomingSessions.length === 0 || historySessions.length <= 3);
  const summariesById = new Map(sessionSummaries.data?.sessions.map((session) => [session.id, session]));
  const evaluationsById = new Map(evaluationSummary.data?.sessions.map((session) => [session.sessionId, session]));
  const classTypeLabel = cls.classType === 'FREE' ? 'Miễn phí' : 'Có học phí';
  // Same rule as the Backend: a scheduled session of a class that is not waiting for approval or closed
  const canRenameSessions = isVerified && !['PENDING_APPROVAL', 'REJECTED', 'COMPLETED', 'CANCELLED'].includes(cls.status);

  const renderSessionCard = (session: Session, number: number) => {
    const scheduled = session.status === 'SCHEDULED';
    const live = session.status === 'IN_PROGRESS';
    const completed = session.status === 'COMPLETED';
    const cancelled = session.status === 'CANCELLED';
    const roomGate = getTeacherRoomGate(session, now);
    const overdueNotHosted = isSessionOverdueNotHosted(session, now);
    const canEnterRoom = scheduled || live || session.status === 'WAITING' || (session.status === 'INTERRUPTED' && session.roomState !== 'ENDED');
    const opensAt = roomGate.opensAt;
    const timing = formatSessionTimeRange(session.startDatetime, session.endDatetime);
    const heading = formatSessionHeading(number, session.title);
    const displayLabel = heading ? `Buổi ${number} · ${heading}` : `Buổi ${number}`;
    const isNearestUpcoming = session.id === nearestUpcomingId;
    const summary = summariesById.get(session.id);
    const evaluation = evaluationsById.get(session.id);
    const menuItems = [
      ...(canRenameSessions && scheduled ? [{ key: 'rename', label: 'Đổi tên', onClick: () => {
        setRenamingSession(session);
        setSessionTitle(session.title || '');
      } }] : []),
      ...(isClassActiveForLive && scheduled && can('teacher.schedule') ? [{
        key: 'reschedule', label: 'Đề xuất đổi lịch', onClick: () => {
          rescheduleMutation.reset();
          setReschedulingSession(session);
        },
      }] : []),
      ...(isClassActiveForLive && live ? [{ key: 'end', label: 'Kết thúc buổi', danger: true,
        onClick: () => setEndingSessionId(session.id) }] : []),
      ...(isClassActiveForLive && scheduled ? [{ key: 'cancel', label: 'Hủy buổi', danger: true, onClick: () => {
        Modal.confirm({
          title: 'Hủy buổi học',
          content: 'Học viên sẽ thấy buổi học ở trạng thái Đã hủy.',
          okText: 'Hủy buổi',
          cancelText: 'Đóng',
          okButtonProps: { danger: true },
          onOk: () => cancelSessionMutation.mutateAsync(session.id),
        });
      } }] : []),
    ];

    return <Card key={session.id} size="small"
      className={`min-w-0 rounded-2xl shadow-2xs transition-colors ${live ? 'border-teal-400 bg-teal-50/40' : isNearestUpcoming ? 'border-teal-300 bg-teal-50/20' : 'border-teal-100 bg-white'}`}
      styles={{ body: { padding: '14px 16px' } }}>
      <section aria-label={displayLabel}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center rounded-md bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800 border border-teal-100">
                Buổi {number}
              </span>
              {heading && <Title level={5} className="!m-0 !text-[15px] !font-semibold text-slate-900 break-words">{heading}</Title>}
              <Tag className="!m-0" color={overdueNotHosted ? 'volcano' : SESSION_STATUS_COLORS[session.status]}>
                {overdueNotHosted ? 'Quá giờ — chưa tổ chức' : (SESSION_STATUS_LABELS[session.status] || session.status)}
              </Tag>
              {isNearestUpcoming && !live && (
                <Tag className="!m-0 border-teal-200 bg-teal-50 text-teal-700">Buổi gần nhất</Tag>
              )}
            </div>
            <p className="mb-0 mt-1 text-xs sm:text-sm text-slate-600">
              {session.startDatetime ? new Date(session.startDatetime).toLocaleDateString('vi-VN') : 'Chưa có lịch'} · {timing}
            </p>
          </div>
          {menuItems.length > 0 && <Dropdown menu={{ items: menuItems }} trigger={['click']}>
            <Button size="small" aria-label={`Thao tác buổi ${number}`} icon={<EllipsisOutlined />} />
          </Dropdown>}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Tag className="!m-0 border-teal-100 bg-teal-50/50 text-teal-800">{summary?.materialsCount ?? session.contents?.filter((item) => item.type === 'MATERIAL').length ?? 0} tài liệu</Tag>
            <Tag className="!m-0 border-slate-200 bg-slate-50 text-slate-700">{summary?.assignmentsCount ?? '—'} bài tập</Tag>
            <Tag className="!m-0 border-slate-200 bg-slate-50 text-slate-700">{summary?.assessmentsCount ?? '—'} bài kiểm tra</Tag>
            {can('teacher.evaluation') && !cancelled && !overdueNotHosted && <Tag className="!m-0" color={evaluation?.completed ? 'green' : 'default'}>
              {evaluation ? `Đã đánh giá ${evaluation.evaluatedCount}/${evaluation.eligibleCount}`
                : completed ? 'Chưa đánh giá' : 'Đánh giá sau buổi'}
            </Tag>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEnterRoom && (isClassActiveForLive && roomGate.canEnter
              ? <Link className="rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-800 hover:text-white transition-colors"
                to={`/classroom/${session.id}`}>{live ? 'Vào lớp (LIVE)' : 'Vào lớp học'}</Link>
              : <Tooltip title={!isVerified ? lockTooltip : !isClassActiveForLive
                ? 'Lớp học cần được Quản trị viên phê duyệt và mở hoạt động trước khi vào phòng học trực tuyến.'
                : roomGate.expired
                  ? 'Buổi học đã quá thời gian giảng dạy nên phòng học đã đóng.'
                  : `Phòng học mở ${JOIN_EARLY_MINUTES} phút trước giờ học.`}>
                <Button type="primary" size="small" disabled>{roomGate.expired
                  ? 'Đã quá giờ'
                  : live
                    ? 'Vào lớp (LIVE)'
                    : isClassActiveForLive && opensAt
                      ? `Mở lúc ${formatOpensAt(opensAt)}`
                      : 'Vào lớp học'}</Button>
              </Tooltip>)}
            {isVerified && !cancelled && <AiSessionTools sessionId={session.id} sessionLabel={displayLabel} completed={completed} />}
            <Link
              to={`/teacher/classes/${cls.id}/sessions/${session.id}`}
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-teal-500 hover:text-teal-700 transition-colors"
            >
              Xem chi tiết
            </Link>
          </div>
        </div>
      </section>
    </Card>;
  };

  const renderSessions = () => (
    <div className="mt-3 flex flex-col gap-5">
      {sessionsList.length === 0 ? (
        <Card className="rounded-2xl text-center py-12 border-dashed border-teal-200 bg-white">
          <ClockCircleOutlined className="text-4xl text-teal-300 mb-3" />
          <Title level={4} className="!text-base text-gray-700 !mb-2">Chưa có buổi học nào</Title>
          <Paragraph className="text-gray-500 text-sm max-w-md mx-auto mb-0">
            Buổi học sẽ được tạo tự động khi lớp có lịch học hàng tuần, ngày khai giảng và ngày kết thúc.
            {isEditable && ' Bấm "Chỉnh sửa lớp" để bổ sung.'}
          </Paragraph>
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <Text className="text-xs font-bold uppercase tracking-wider text-teal-800">
                Buổi học hiện tại và sắp tới ({upcomingSessions.length})
              </Text>
            </div>
            {upcomingSessions.length === 0 ? (
              <Card size="small" className="rounded-2xl border-dashed border-slate-200 bg-slate-50/50 text-center py-4">
                <Text className="text-sm text-slate-500">Không còn buổi học nào sắp diễn ra.</Text>
              </Card>
            ) : (
              <div className="flex flex-col gap-3">
                {upcomingSessions.map(({ session, sessionNumber }) => renderSessionCard(session, sessionNumber))}
              </div>
            )}
          </div>

          {historySessions.length > 0 && (
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => setHistoryExpanded(!showHistory)}
                aria-expanded={showHistory}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-left hover:bg-slate-100/80 transition-colors"
              >
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Lịch sử buổi học ({historySessions.length})
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700">
                  {showHistory ? (
                    <>Thu gọn <DownOutlined /></>
                  ) : (
                    <>Mở rộng <RightOutlined /></>
                  )}
                </span>
              </button>
              {showHistory && (
                <div className="flex flex-col gap-3">
                  {historySessions.map(({ session, sessionNumber }) => renderSessionCard(session, sessionNumber))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  // ---------------- Tab 3: Students Roster ----------------
  const getPaymentSourceTag = (source: PaymentSourceType) => {
    switch (source) {
      case "FREE":
        return <Tag color="default">Miễn phí</Tag>;
      case "DIRECT_PAYMENT":
        return <Tag color="blue">Tự thanh toán</Tag>;
      case "SCHOLARSHIP":
        return <Tag color="green">Học bổng</Tag>;
      case "MIXED":
        return <Tag color="cyan">Hỗn hợp</Tag>;
      default:
        return <Tag>Khác</Tag>;
    }
  };

  const getEnrollmentStatusTag = (status: string) => {
    switch (status) {
      case "CONFIRMED":
        return <Tag color="success">Đã xác nhận</Tag>;
      case "COMPLETED":
        return <Tag color="blue">Đã hoàn thành</Tag>;
      case "PENDING":
        return <Tag color="warning">Chờ xử lý</Tag>;
      case "CANCELLED":
        return <Tag color="default">Đã hủy</Tag>;
      default:
        return <Tag>Khác</Tag>;
    }
  };

  const studentColumns = [
    {
      title: "Học viên",
      key: "student",
      render: (_: unknown, record: ClassStudentRosterItem) => (
        <div className="flex items-center gap-3">
          <Avatar
            src={record.avatarUrl}
            icon={!record.avatarUrl && <UserOutlined />}
            size={40}
            className="border border-slate-200 shrink-0"
          />
          <div className="min-w-0">
            <div className="font-semibold text-slate-800 text-sm truncate">
              {record.fullName || "Học viên"}
            </div>
            <div className="text-xs text-slate-400 truncate">{record.email || "—"}</div>
          </div>
        </div>
      ),
    },
    {
      title: "Trạng thái đăng ký",
      dataIndex: "enrollmentStatus",
      key: "enrollmentStatus",
      render: (status: string) => getEnrollmentStatusTag(status),
    },
    {
      title: "Nguồn thanh toán",
      dataIndex: "paymentSource",
      key: "paymentSource",
      render: (source: PaymentSourceType) => getPaymentSourceTag(source),
    },
    {
      title: "Ngày tham gia",
      dataIndex: "enrolledAt",
      key: "enrolledAt",
      render: (date: string) => (
        <span className="text-xs text-slate-600">
          {date ? dayjs(date).format("DD/MM/YYYY HH:mm") : "—"}
        </span>
      ),
    },
    {
      title: "Thao tác",
      key: "actions",
      render: (_: unknown, record: ClassStudentRosterItem) => (
        <div className="flex flex-wrap gap-2">
          <Button
            type="primary"
            ghost
            size="small"
            icon={<MessageOutlined />}
            loading={isOpeningChat === record.studentId}
            disabled={!record.studentId}
            onClick={() => handleMessageStudent(record.studentId)}
            className="rounded-lg text-xs"
          >
            Nhắn tin
          </Button>
          {isVerified && record.studentId && ['IN_PROGRESS', 'COMPLETED'].includes(cls.status)
            && ['CONFIRMED', 'COMPLETED'].includes(record.enrollmentStatus) && (
            <AiCourseCommentButton classId={classId!} studentId={record.studentId} studentName={record.fullName || 'Học viên'} />
          )}
        </div>
      ),
    },
  ];

  const renderStudents = () => (
    <div className="mt-6">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Text className="font-semibold text-slate-800 text-base">Danh sách học viên</Text>
          <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 text-xs font-bold">
            {students.length} học viên
          </span>
        </div>
      </div>

      {isStudentsError ? (
        <Alert
          type="error"
          message="Không thể tải danh sách học viên"
          description="Đã xảy ra lỗi khi tải danh sách học viên của lớp học. Vui lòng kiểm tra quyền truy cập hoặc thử lại sau."
          className="rounded-xl"
        />
      ) : students.length === 0 && !isLoadingStudents ? (
        <Card className="rounded-2xl border-slate-200 text-center py-12 bg-white">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <span className="text-slate-500 font-medium">
                Chưa có học viên đăng ký lớp này.
              </span>
            }
          />
        </Card>
      ) : (
        <Card className="rounded-2xl border-slate-200 bg-white overflow-hidden p-0 shadow-sm">
          <Table
            rowKey="enrollmentId"
            columns={studentColumns}
            dataSource={students}
            loading={isLoadingStudents}
            pagination={{ pageSize: 10, showTotal: (t) => `Tổng số ${t} học viên` }}
            scroll={{ x: 700 }}
          />
        </Card>
      )}
    </div>
  );

  return (
    <div className="flex flex-col w-full pb-10">
      {/* Top Banner Alert if REJECTED */}
      {cls.status === 'REJECTED' && (
        <Alert
          type="error"
          showIcon
          className="mb-6 rounded-xl border-rose-300 bg-rose-50"
          message={<span className="font-bold text-rose-900">Lớp học bị từ chối xét duyệt</span>}
          description={
            <div className="text-rose-800 text-sm mt-1">
              <div><strong>Lý do từ chối:</strong> {cls.reviewNote || "Cần bổ sung thêm thông tin theo yêu cầu của Quản trị viên."}</div>
              <div className="mt-2">Lớp bị từ chối không thể chỉnh sửa hoặc gửi duyệt lại. Bạn có thể tạo một lớp mới.</div>
            </div>
          }
        />
      )}

      {/* Top Banner Alert if NEED_CHANGES */}
      {cls.status === 'NEED_CHANGES' && (
        <Alert
          type="warning"
          showIcon
          className="mb-6 rounded-xl border-amber-300 bg-amber-50"
          message={<span className="font-bold text-amber-900">Quản trị viên yêu cầu chỉnh sửa lớp</span>}
          description={
            <div className="text-amber-800 text-sm mt-1">
              <div className="whitespace-pre-line"><strong>Nội dung cần sửa:</strong> {cls.reviewNote}</div>
              <div className="mt-2">Hãy chỉnh sửa rồi bấm gửi duyệt lại.</div>
            </div>
          }
        />
      )}

      {/* Top Banner Alert if PENDING_APPROVAL */}
      {cls.status === 'PENDING_APPROVAL' && (
        <Alert
          type="warning"
          showIcon
          className="mb-6 rounded-xl border-amber-300 bg-amber-50"
          message={<span className="font-bold text-amber-900">Lớp học đang chờ Ban quản trị duyệt</span>}
          description="Hồ sơ lớp học đã được gửi tới Ban quản trị. Sau khi được duyệt, lớp sẽ tự động mở tuyển sinh công khai."
        />
      )}

      {/* Header Info & Actions */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 mb-6">
        <div>
          <Title level={2} className="!text-2xl !m-0 mb-3 text-gray-900">{cls.className}</Title>
          <div className="flex flex-wrap items-center gap-3">
            <Tag color={cls.classType === 'PAID' ? 'cyan' : 'green'} className="!m-0 px-2.5 py-0.5 rounded font-bold">
              {classTypeLabel}
            </Tag>
            <Tag color={CLASS_STATUS_COLORS[cls.status]} className="!m-0 px-2.5 py-0.5 rounded font-bold">
              {CLASS_STATUS_LABELS[cls.status] || cls.status}
            </Tag>
            {cls.startDate && (
              <Tag className="!m-0 px-2.5 py-0.5 border-0 bg-gray-100 text-gray-600 font-medium">
                Khai giảng: {new Date(cls.startDate).toLocaleDateString('vi-VN')}
              </Tag>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-6 mt-4 text-sm text-gray-600 font-medium">
            <span className="flex items-center gap-1.5">
              <TeamOutlined /> {recruiting ? 'Đã xác nhận' : 'Sĩ số'}: <strong className="text-gray-900">{displayCount}/{cls.capacity}</strong> học viên
            </span>
            <span className="text-gray-300">•</span>
            <span className="flex items-center gap-1.5">
              <CalendarOutlined /> Lịch học: <strong className="text-gray-900">{scheduleDisplay}</strong>
            </span>
            <span className="text-gray-300">•</span>
            <span className="flex items-center gap-1.5">
              <BookOutlined /> Khóa học: <strong className="text-teal-600">{cls.courseTitle}</strong>
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {/* Submit for approval if DRAFT or NEED_CHANGES */}
          {isEditable && (
            <Popconfirm
              title="Gửi duyệt lớp học"
              description="Admin sẽ kiểm tra học phí, quyền giảng dạy và hợp đồng trước khi mở lớp. Bạn không thể sửa lớp trong lúc chờ duyệt."
              onConfirm={() => submitMutation.mutate()}
              okText="Gửi duyệt"
              cancelText="Hủy"
              okButtonProps={{ loading: submitMutation.isPending, className: 'bg-teal-600' }}
            >
              <Button 
                type="primary" 
                
                icon={<SendOutlined />}
                loading={submitMutation.isPending}
                className="bg-emerald-600 hover:bg-emerald-700 rounded-xl font-bold px-6 shadow-sm border-none"
              >
                {cls.status === 'NEED_CHANGES' ? 'Gửi duyệt lại' : 'Gửi duyệt lớp'}
              </Button>
            </Popconfirm>
          )}

          {/* Edit class if DRAFT or NEED_CHANGES */}
          {isEditable && (
            <Button 
             
              icon={<EditOutlined />} 
              onClick={handleOpenEdit}
              className="rounded-xl font-medium"
            >
              Chỉnh sửa lớp
            </Button>
          )}
        </div>
      </div>

      <ClassEnrollmentPolicyCard cls={cls} />

      <Tabs
        activeKey={activeTab}
        onChange={(key) => setParams({ tab: key })}
       
        className="font-medium"
        items={[
          { key: 'sessions', label: `Buổi học (${sessionsList.length})`, children: renderSessions() },
          { key: 'students', label: `Học viên (${students.length})`, children: renderStudents() },
          {
            key: 'assignments',
            label: `Bài tập`,
            children: (
              <TeacherAssignmentsTab
                key={params.get('assignmentId') ?? 'assignments'}
                initialAssignmentId={params.get('assignmentId')}
                classId={cls.id}
                classStatus={cls.status}
                sessions={sessionsList.map((s) => ({
                  id: s.id,
                  title: s.title,
                  sessionNumber: s.sessionNumber,
                  status: s.status,
                }))}
                canManage={isVerified}
              />
            ),
          },
          {
            key: 'assessments',
            label: `Kiểm tra`,
            children: (
              <TeacherAssessmentsTab
                key={params.get('assessmentId') ?? 'assessments'}
                initialAssessmentId={params.get('assessmentId')}
                classId={cls.id}
                classStatus={cls.status}
                sessions={sessionsList.map((s) => ({
                  id: s.id,
                  title: s.title,
                  sessionNumber: s.sessionNumber,
                  status: s.status,
                }))}
                canManage={isVerified}
              />
            ),
          },
          ...(can('teacher.evaluation') ? [{
            key: 'evaluations',
            label: `Đánh giá`,
            children: (
              <TeacherEvaluationsTab
                key={params.get('sessionId') ?? 'evaluations'}
                initialSessionId={params.get('sessionId')}
                classId={cls.id}
                canManage={isVerified}
              />
            ),
          }] : []),
          ...(can('teacher.gradebook') ? [{
            key: 'gradebook',
            label: `Bảng điểm`,
            children: (
              <TeacherGradebookTab
                classId={cls.id}
                canManage={isVerified}
              />
            ),
          }] : []),
          { key: 'overview', label: `Tổng quan`, children: renderOverview() },
        ]}
      />

      {endingSessionId && <EndSessionModal sessionId={endingSessionId} saving={endSessionMutation.isPending}
        onClose={() => setEndingSessionId(null)} onConfirm={(reason) => endSessionMutation.mutate({ id: endingSessionId, reason })} />}
      {/* Edit Class Modal: the same form as creating a class */}
      <Modal
        title="Chỉnh sửa thông tin lớp học"
        open={isEditModalOpen}
        onCancel={() => setIsEditModalOpen(false)}
        onOk={handleSaveEdit}
        confirmLoading={updateMutation.isPending}
        okText="Lưu thay đổi"
        cancelText="Hủy"
        okButtonProps={{ className: 'bg-teal-600' }}
        width={900}
        forceRender
      >
        <div className="mt-4">
          {needsV4DraftUpgrade && (
            <Alert
              type="info"
              showIcon
              className="mb-4 rounded-xl"
              message="Áp dụng quy định sĩ số mới khi lưu"
              description="Sĩ số tối thiểu sẽ cố định là 5 học viên. Kiểm tra lại sĩ số tối đa (5–20 cho lớp trả phí, 5–35 cho lớp miễn phí) trước khi lưu."
            />
          )}
          <ClassConfigForm
            form={editForm}
            schedule={editSchedule}
            onScheduleChange={setEditSchedule}
            plan={editPlan}
            lockClassType
            createdOn={cls.createdAt ? classScheduleDate(cls.createdAt) : undefined}
            managedEnrollment={cls.minimumEnrollment != null}
            standardSessionCount={cls.standardSessionCount}
            policyConfig={policyConfig}
            classPolicyVersion={cls.enrollmentPolicyVersion}
          />
        </div>
      </Modal>

      <Modal
        title="Đổi tên buổi học"
        open={Boolean(renamingSession)}
        onCancel={() => setRenamingSession(null)}
        onOk={() => {
          const title = sessionTitle.trim();
          if (!title) {
            message.error("Tên buổi học không được để trống.");
            return;
          }
          renameSessionMutation.mutate({ id: renamingSession!.id, title });
        }}
        confirmLoading={renameSessionMutation.isPending}
        okText="Lưu"
        cancelText="Hủy"
        okButtonProps={{ className: 'bg-teal-600' }}
        destroyOnHidden
      >
        <Input
          aria-label="Tên buổi học"
          value={sessionTitle}
          maxLength={200}
          showCount
          onChange={(event) => setSessionTitle(event.target.value)}
          placeholder="VD: Buổi 1 – Đa thức và phép nhân đa thức"
          className="mt-2"
        />
      </Modal>

      {reschedulingSession && <Modal open title={`Đề xuất đổi lịch · ${reschedulingSession.title}`} footer={null}
        onCancel={() => !rescheduleMutation.isPending && setReschedulingSession(null)}>
        <Form layout="vertical" onFinish={({ range, reason }) => rescheduleMutation.mutate({ id: reschedulingSession.id, range, reason })}>
          <Form.Item name="range" label="Giờ bắt đầu và kết thúc mới" rules={[{ required: true, message: 'Chọn thời gian đề xuất.' }]}>
            <DatePicker.RangePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
          </Form.Item>
          <Form.Item name="reason" label="Lý do" rules={[{ required: true, whitespace: true, message: 'Nhập lý do đổi lịch.' }]}>
            <Input.TextArea rows={3} maxLength={500} />
          </Form.Item>
          {rescheduleMutation.error && <Alert className="mb-3" type="error" showIcon title={sessionErrorMessage(rescheduleMutation.error, 'Không thể gửi đề xuất đổi lịch.')} />}
          <Button type="primary" htmlType="submit" loading={rescheduleMutation.isPending}>Gửi đề xuất</Button>
        </Form>
      </Modal>}
    </div>
  );
}
