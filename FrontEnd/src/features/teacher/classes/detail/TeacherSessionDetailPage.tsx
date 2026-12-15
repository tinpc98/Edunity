import { useState } from "react";
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  DatePicker,
  Dropdown,
  Form,
  Input,
  Modal,
  Skeleton,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  ArrowLeftOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  EllipsisOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ROUTES } from "../../../../routes/routePaths";
import { classKeys, classService } from "../../../../services/class.service";
import { sessionKeys, sessionService } from "../../../../services/session.service";
import type { Session } from "../../../../types/session";
import { SESSION_STATUS_COLORS, SESSION_STATUS_LABELS } from "../../../../types/session";
import {
  JOIN_EARLY_MINUTES,
  formatOpensAt,
  formatSessionTimeRange,
  getTeacherRoomGate,
  isSessionOverdueNotHosted,
} from "../../../../api/sessionAdapters";
import { useNow } from "../../../../hooks/useNow";
import {
  getVerificationGuidanceMessage,
  useTeacherVerification,
} from "../../../../hooks/useTeacherVerification";
import { usePermissions } from "../../../family/permissions";
import AiSessionTools from "../../../ai-assist/AiSessionTools";
import EndSessionModal from "../../../../components/common/EndSessionModal";
import TeacherSessionWorkspace from "./TeacherSessionWorkspace";
import { formatSessionHeading, sessionErrorMessage } from "./sessionListHelpers";

const { Title, Text } = Typography;

const SESSION_DETAIL_TABS = new Set([
  "content",
  "materials",
  "assignments",
  "assessments",
  "attendance",
  "evaluation",
]);

export default function TeacherSessionDetailPage() {
  const { classId, sessionId } = useParams<{ classId: string; sessionId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { can } = usePermissions();
  const { isVerified, verificationStatus } = useTeacherVerification();
  const lockTooltip = getVerificationGuidanceMessage(verificationStatus);
  const now = useNow(30_000);

  const rawTab = params.get("tab");
  const activeTab = rawTab && SESSION_DETAIL_TABS.has(rawTab) ? rawTab : "content";

  const {
    data: cls,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: classKeys.teacherDetail(classId!),
    queryFn: () => classService.getMyClass(classId!),
    enabled: Boolean(classId),
    staleTime: 1000 * 30,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  const [renamingSession, setRenamingSession] = useState<Session | null>(null);
  const [sessionTitle, setSessionTitle] = useState("");
  const [reschedulingSession, setReschedulingSession] = useState<Session | null>(null);
  const [endingSessionId, setEndingSessionId] = useState<string | null>(null);

  const renameSessionMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => sessionService.updateSession(id, { title }),
    onSuccess: () => {
      message.success("Đã đổi tên buổi học.");
      setRenamingSession(null);
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: sessionKeys.classSessions(classId!) });
    },
    onError: (err: { code?: string; message?: string }) => {
      message.error(sessionErrorMessage(err, "Không thể đổi tên buổi học."));
    },
  });

  const rescheduleMutation = useMutation({
    mutationFn: ({ id, range, reason }: { id: string; range: [dayjs.Dayjs, dayjs.Dayjs]; reason: string }) =>
      sessionService.requestSessionReschedule(id, {
        proposedStartDatetime: range[0].toISOString(),
        proposedEndDatetime: range[1].toISOString(),
        reason,
      }),
    onSuccess: () => {
      setReschedulingSession(null);
      message.success("Đã gửi đề xuất đổi lịch để quản trị viên xét duyệt.");
    },
  });

  const cancelSessionMutation = useMutation({
    mutationFn: (id: string) => sessionService.cancelSession(id),
    onSuccess: () => {
      message.success("Đã hủy buổi học!");
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: sessionKeys.classSessions(classId!) });
    },
    onError: (err: { code?: string; message?: string }) => {
      message.error(sessionErrorMessage(err, "Không thể hủy buổi học."));
    },
  });

  const endSessionMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => sessionService.endSession(id, reason),
    onSuccess: () => {
      setEndingSessionId(null);
      message.success("Đã kết thúc buổi học và hoàn tất điểm danh!");
      queryClient.invalidateQueries({ queryKey: classKeys.teacherDetail(classId!) });
      queryClient.invalidateQueries({ queryKey: sessionKeys.classSessions(classId!) });
    },
    onError: (err: { message?: string }) => {
      message.error(err?.message || "Không thể kết thúc buổi học.");
    },
  });

  if (isLoading) {
    return (
      <div className="site-container py-8 min-h-screen">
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
          description={(error as { message?: string } | null)?.message || "Lớp học không tồn tại hoặc bạn không có quyền truy cập."}
          action={
            <Link to={ROUTES.TEACHER.CLASSES}>
              <Button type="primary">Quay lại danh sách lớp</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const sessionsList = (cls.sessions || []) as Session[];
  const sessionIndex = sessionsList.findIndex((item) => item.id === sessionId);
  const session = sessionIndex >= 0 ? sessionsList[sessionIndex] : undefined;

  if (!session) {
    return (
      <div className="site-container py-10 min-h-screen">
        <Alert
          type="error"
          showIcon
          message="Không tìm thấy buổi học"
          description="Buổi học không thuộc lớp này hoặc bạn không có quyền truy cập."
          action={
            <Link to={`/teacher/classes/${cls.id}?tab=sessions`}>
              <Button type="primary">Quay lại danh sách buổi học</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const sessionNumber = session.sessionNumber || sessionIndex + 1;
  const heading = formatSessionHeading(sessionNumber, session.title);
  const displayLabel = heading ? `Buổi ${sessionNumber} · ${heading}` : `Buổi ${sessionNumber}`;
  const scheduled = session.status === "SCHEDULED";
  const live = session.status === "IN_PROGRESS";
  const completed = session.status === "COMPLETED";
  const cancelled = session.status === "CANCELLED";
  const isClassActiveForLive = isVerified && (cls.status === "OPEN" || cls.status === "IN_PROGRESS");
  const canRenameSessions = isVerified && !["PENDING_APPROVAL", "REJECTED", "COMPLETED", "CANCELLED"].includes(cls.status);
  const canManageMaterials = isVerified && !["REJECTED", "COMPLETED", "CANCELLED"].includes(cls.status);
  const canEditContent = isVerified && !cancelled && !["REJECTED", "CANCELLED", "PENDING_APPROVAL"].includes(cls.status);

  const roomGate = getTeacherRoomGate(session, now);
  const overdueNotHosted = isSessionOverdueNotHosted(session, now);
  const canEnterRoom = scheduled || live || session.status === "WAITING" || (session.status === "INTERRUPTED" && session.roomState !== "ENDED");
  const timing = formatSessionTimeRange(session.startDatetime, session.endDatetime);

  const menuItems = [
    ...(canRenameSessions && scheduled
      ? [
          {
            key: "rename",
            label: "Đổi tên",
            onClick: () => {
              setRenamingSession(session);
              setSessionTitle(session.title || "");
            },
          },
        ]
      : []),
    ...(isClassActiveForLive && scheduled && can("teacher.schedule")
      ? [
          {
            key: "reschedule",
            label: "Đề xuất đổi lịch",
            onClick: () => {
              rescheduleMutation.reset();
              setReschedulingSession(session);
            },
          },
        ]
      : []),
    ...(isClassActiveForLive && live
      ? [
          {
            key: "end",
            label: "Kết thúc buổi",
            danger: true,
            onClick: () => setEndingSessionId(session.id),
          },
        ]
      : []),
    ...(isClassActiveForLive && scheduled
      ? [
          {
            key: "cancel",
            label: "Hủy buổi",
            danger: true,
            onClick: () => {
              Modal.confirm({
                title: "Hủy buổi học",
                content: "Học viên sẽ thấy buổi học ở trạng thái Đã hủy.",
                okText: "Hủy buổi",
                cancelText: "Đóng",
                okButtonProps: { danger: true },
                onOk: () => cancelSessionMutation.mutateAsync(session.id),
              });
            },
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col w-full pb-10 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Breadcrumb
          items={[
            { title: <Link to={ROUTES.TEACHER.CLASSES}>Lớp học của tôi</Link> },
            { title: <Link to={`/teacher/classes/${cls.id}?tab=sessions`}>{cls.className}</Link> },
            { title: `Buổi ${sessionNumber}` },
          ]}
        />
        <Button
          icon={<ArrowLeftOutlined />}
          onClick={() => navigate(`/teacher/classes/${cls.id}?tab=sessions`)}
          className="rounded-lg"
        >
          Quay lại danh sách buổi học
        </Button>
      </div>

      <Card className="rounded-2xl border-teal-100 shadow-2xs bg-white" styles={{ body: { padding: "16px 20px" } }}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <Text className="text-xs font-semibold uppercase tracking-wide text-teal-700 block mb-1">
              {cls.className}
            </Text>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800 border border-teal-100">
                Buổi {sessionNumber}
              </span>
              {heading && (
                <Title level={3} className="!m-0 !text-lg sm:!text-xl text-slate-900 break-words">
                  {heading}
                </Title>
              )}
              <Tag className="!m-0" color={overdueNotHosted ? "volcano" : SESSION_STATUS_COLORS[session.status]}>
                {overdueNotHosted ? "Quá giờ — chưa tổ chức" : SESSION_STATUS_LABELS[session.status] || session.status}
              </Tag>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <CalendarOutlined className="text-teal-600" />
                {session.startDatetime ? new Date(session.startDatetime).toLocaleDateString("vi-VN") : "Chưa có lịch"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ClockCircleOutlined className="text-teal-600" />
                {timing}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canEnterRoom &&
              (isClassActiveForLive && roomGate.canEnter ? (
                <Link
                  className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 hover:text-white transition-colors"
                  to={`/classroom/${session.id}`}
                >
                  {live ? "Vào lớp (LIVE)" : "Vào lớp học"}
                </Link>
              ) : (
                <Tooltip
                  title={
                    !isVerified
                      ? lockTooltip
                      : !isClassActiveForLive
                        ? "Lớp học cần được Quản trị viên phê duyệt và mở hoạt động trước khi vào phòng học trực tuyến."
                        : roomGate.expired
                          ? "Buổi học đã quá thời gian giảng dạy nên phòng học đã đóng."
                          : `Phòng học mở ${JOIN_EARLY_MINUTES} phút trước giờ học.`
                  }
                >
                  <Button type="primary" size="small" disabled>
                    {roomGate.expired
                      ? "Đã quá giờ"
                      : live
                        ? "Vào lớp (LIVE)"
                        : isClassActiveForLive && roomGate.opensAt
                          ? `Mở lúc ${formatOpensAt(roomGate.opensAt)}`
                          : "Vào lớp học"}
                  </Button>
                </Tooltip>
              ))}
            {isVerified && !cancelled && (
              <AiSessionTools sessionId={session.id} sessionLabel={displayLabel} completed={completed} />
            )}
            {menuItems.length > 0 && (
              <Dropdown menu={{ items: menuItems }} trigger={["click"]}>
                <Button size="small" aria-label={`Thao tác buổi ${sessionNumber}`} icon={<EllipsisOutlined />} />
              </Dropdown>
            )}
          </div>
        </div>
      </Card>

      <Card className="rounded-2xl border-teal-100 shadow-2xs bg-white" styles={{ body: { padding: "12px 20px 20px" } }}>
        <TeacherSessionWorkspace
          session={session}
          classId={cls.id}
          classStatus={cls.status}
          verified={isVerified}
          canEvaluate={can("teacher.evaluation")}
          canManageMaterials={canManageMaterials && !cancelled}
          canEditContent={canEditContent}
          activeTab={activeTab}
          onTabChange={(key) => {
            const next = new URLSearchParams(params);
            next.set("tab", key);
            setParams(next, { replace: true });
          }}
        />
      </Card>

      {endingSessionId && (
        <EndSessionModal
          sessionId={endingSessionId}
          saving={endSessionMutation.isPending}
          onClose={() => setEndingSessionId(null)}
          onConfirm={(reason) => endSessionMutation.mutate({ id: endingSessionId, reason })}
        />
      )}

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
        okButtonProps={{ className: "bg-teal-600" }}
        destroyOnHidden
      >
        <Input
          aria-label="Tên buổi học"
          value={sessionTitle}
          maxLength={200}
          showCount
          onChange={(event) => setSessionTitle(event.target.value)}
          placeholder="VD: Đa thức và phép nhân đa thức"
          className="mt-2"
        />
      </Modal>

      {reschedulingSession && (
        <Modal
          open
          title={`Đề xuất đổi lịch · ${reschedulingSession.title}`}
          footer={null}
          onCancel={() => !rescheduleMutation.isPending && setReschedulingSession(null)}
        >
          <Form
            layout="vertical"
            onFinish={({ range, reason }) => rescheduleMutation.mutate({ id: reschedulingSession.id, range, reason })}
          >
            <Form.Item
              name="range"
              label="Giờ bắt đầu và kết thúc mới"
              rules={[{ required: true, message: "Chọn thời gian đề xuất." }]}
            >
              <DatePicker.RangePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
            </Form.Item>
            <Form.Item
              name="reason"
              label="Lý do"
              rules={[{ required: true, whitespace: true, message: "Nhập lý do đổi lịch." }]}
            >
              <Input.TextArea rows={3} maxLength={500} />
            </Form.Item>
            {rescheduleMutation.error && (
              <Alert
                className="mb-3"
                type="error"
                showIcon
                title={sessionErrorMessage(rescheduleMutation.error as { code?: string; message?: string }, "Không thể gửi đề xuất đổi lịch.")}
              />
            )}
            <Button type="primary" htmlType="submit" loading={rescheduleMutation.isPending}>
              Gửi đề xuất
            </Button>
          </Form>
        </Modal>
      )}
    </div>
  );
}
