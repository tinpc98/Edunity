import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  FlagOutlined,
  FullscreenOutlined,
  PlayCircleOutlined,
  SaveOutlined,
  SendOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useAuthStore } from "../../stores/auth.store";
import {
  ASSESSMENT_TYPE_LABELS,
  ATTEMPT_DISPLAY_COLORS,
  QUESTION_TYPE_LABELS,
  assessmentApi,
  assessmentKeys,
  formatAnswerOptionText,
  type ActiveAttemptPayload,
  type StudentAssessmentListItem,
} from "./assessmentApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Paragraph } = Typography;

function formatCountdown(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

async function requestExamFullscreen() {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && typeof el.requestFullscreen === "function") {
      await el.requestFullscreen();
    }
  } catch {
    // Fallback gracefully to full-viewport overlay mode
  }
}

async function exitExamFullscreen() {
  try {
    if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
      await document.exitFullscreen();
    }
  } catch {
    // Ignore if already exited
  }
}

export function StudentAssessmentsPanel({
  assessmentId,
  classId,
  sessionId,
  title = "Bài kiểm tra",
  showFilters = false,
  classroomMode = false,
  classroomMedia,
  onAttemptActiveChange,
  onClassroomSubmitted,
}: {
  assessmentId?: string;
  classId?: string;
  sessionId?: string;
  title?: string;
  showFilters?: boolean;
  classroomMode?: boolean;
  classroomMedia?: ReactNode;
  onAttemptActiveChange?: (active: boolean) => void;
  onClassroomSubmitted?: () => void;
}) {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const viewerId = useAuthStore((state) => state.user?.userId);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [activeAttempt, setActiveAttempt] = useState<ActiveAttemptPayload | null>(null);
  const [pendingStartItem, setPendingStartItem] = useState<StudentAssessmentListItem | null>(null);
  const [viewingResultAttemptId, setViewingResultAttemptId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: [...assessmentKeys, "student-list", classId ?? "all", sessionId ?? "all", statusFilter, assessmentId ?? "all", viewerId],
    queryFn: () =>
      assessmentApi.listStudentAssessments({
        classId,
        sessionId,
        assessmentId,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        pageSize: 50,
      }),
    retry: false,
  });

  const startMutation = useMutation({
    mutationFn: (assessmentId: string) => assessmentApi.startOrResumeAttempt(assessmentId),
    onSuccess: async (payload) => {
      setPendingStartItem(null);
      if (!classroomMode) await requestExamFullscreen();
      setActiveAttempt(payload);
      onAttemptActiveChange?.(true);
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể bắt đầu bài kiểm tra.")),
  });

  const items = query.data?.items ?? [];
  const summary = query.data?.summary;

  if (activeAttempt && classroomMode) {
    return (
      <AssessmentTakerFullscreen
        initialAttempt={activeAttempt}
        classroomMode
        classroomMedia={classroomMedia}
        onSubmitted={() => {
          setActiveAttempt(null);
          onAttemptActiveChange?.(false);
          void queryClient.invalidateQueries({ queryKey: assessmentKeys });
          onClassroomSubmitted?.();
        }}
      />
    );
  }

  return (
    <Card
      className="rounded-2xl border border-slate-200/80 shadow-2xs"
      title={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-900">{title}</span>
          {showFilters && (
            <Select
              aria-label="Lọc trạng thái kiểm tra"
              value={statusFilter}
              onChange={setStatusFilter}
              style={{ width: 190 }}
              options={[
                { value: "ALL", label: "Tất cả trạng thái" },
                { value: "NOT_STARTED", label: "Chưa làm bài" },
                { value: "IN_PROGRESS", label: "Đang làm bài" },
                { value: "PENDING_GRADE", label: "Chờ chấm" },
                { value: "PUBLISHED", label: "Đã công bố điểm" },
              ]}
            />
          )}
        </div>
      }
    >
      {showFilters && summary && (
        <div className="flex flex-wrap gap-2 mb-4">
          <Tag color="default">Tổng số đề: {summary.total}</Tag>
          <Tag color="gold">Đang mở chưa làm: {summary.open}</Tag>
          <Tag color="processing">Đang làm dở: {summary.inProgress}</Tag>
          <Tag color="orange">Chờ chấm: {summary.pendingGrade}</Tag>
          <Tag color="green">Đã công bố điểm: {summary.published}</Tag>
        </div>
      )}

      {query.isError && (
        <Alert
          type="error"
          showIcon
          className="mb-3"
          title={getFriendlyErrorMessage(query.error, "Không tải được danh sách bài kiểm tra.")}
        />
      )}

      {query.isPending ? (
        <Card loading variant="borderless" />
      ) : items.length === 0 ? (
        <Empty description="Hiện chưa có bài kiểm tra nào." />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <StudentAssessmentRow
              key={item.assessment.id}
              item={item}
              starting={startMutation.isPending && startMutation.variables === item.assessment.id}
              onStart={() => setPendingStartItem(item)}
              onViewResult={(attemptId) => setViewingResultAttemptId(attemptId)}
            />
          ))}
        </div>
      )}

      {pendingStartItem && (
        <Modal
          open
          centered
          zIndex={1100}
          title={`Quy định kiểm tra — ${pendingStartItem.assessment.title}`}
          onCancel={() => !startMutation.isPending && setPendingStartItem(null)}
          okText={pendingStartItem.inProgressAttemptId
            ? classroomMode ? "Tiếp tục làm bài trong phòng" : "Tiếp tục làm bài (Toàn màn hình)"
            : classroomMode ? "Bắt đầu làm bài trong phòng" : "Bắt đầu làm bài (Toàn màn hình)"}
          cancelText="Quay lại"
          okButtonProps={{
            loading: startMutation.isPending,
            className: "bg-teal-700 border-none",
          }}
          onOk={() => startMutation.mutate(pendingStartItem.assessment.id)}
        >
          <div className="space-y-3 text-sm text-slate-700">
            <div className="rounded-xl bg-teal-50 border border-teal-100 p-3 flex flex-wrap gap-3 text-xs text-teal-900">
              <span><strong>Số câu:</strong> {pendingStartItem.assessment.questionCount}</span>
              <span><strong>Thời lượng:</strong> {pendingStartItem.assessment.durationMinutes} phút</span>
              <span><strong>Lượt còn lại:</strong> {pendingStartItem.remainingAttempts}/{pendingStartItem.assessment.maxAttempts}</span>
            </div>
            <ul className="m-0 pl-5 space-y-1.5">
              <li>{classroomMode ? "Bài làm hiển thị trong phòng học; camera và micro vẫn được điều khiển tại khung LiveKit bên cạnh." : <>Bài kiểm tra sẽ mở ở <strong>chế độ toàn màn hình</strong> (hoặc toàn trang nếu trình duyệt không hỗ trợ Fullscreen).</>}</li>
              <li>{classroomMode
                ? "Không chuyển tab hoặc rời trang làm bài. Các điều khiển camera, micro và LiveKit trong phòng này vẫn dùng được."
                : "Không chuyển tab, thu nhỏ trình duyệt hoặc thoát toàn màn hình trong lúc làm bài. Hệ thống sẽ ghi nhận số lần cảnh báo gửi giáo viên."}</li>
              <li>Đồng hồ đếm ngược chạy theo giờ máy chủ và <strong>tự động nộp bài khi hết giờ</strong>.</li>
              <li>Câu trả lời được lưu tự động liên tục; tải lại trang không làm mất bài đã lưu.</li>
            </ul>
          </div>
        </Modal>
      )}

      {activeAttempt && (
        <AssessmentTakerFullscreen
          initialAttempt={activeAttempt}
          classroomMode={classroomMode}
          classroomMedia={classroomMedia}
          onSubmitted={async (attemptId) => {
            if (!classroomMode) await exitExamFullscreen();
            setActiveAttempt(null);
            onAttemptActiveChange?.(false);
            void queryClient.invalidateQueries({ queryKey: assessmentKeys });
            if (classroomMode) onClassroomSubmitted?.();
            else setViewingResultAttemptId(attemptId);
          }}
        />
      )}

      {viewingResultAttemptId && (
        <AssessmentResultModal
          attemptId={viewingResultAttemptId}
          onClose={() => setViewingResultAttemptId(null)}
        />
      )}
    </Card>
  );
}

function StudentAssessmentRow({
  item,
  starting,
  onStart,
  onViewResult,
}: {
  item: StudentAssessmentListItem;
  starting: boolean;
  onStart: () => void;
  onViewResult: (attemptId: string) => void;
}) {
  const { assessment, displayState, inProgressAttemptId, latestAttemptId, canStart } = item;

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="space-y-1.5 min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-slate-900 text-sm">{assessment.title}</strong>
          <Tag color={assessment.sessionId ? "teal" : "purple"} className="!m-0">
            {assessment.sessionId
              ? assessment.sessionNumber
                ? `Buổi ${assessment.sessionNumber}`
                : assessment.sessionTitle || "Theo buổi"
              : "Toàn khóa"}
          </Tag>
          <Tag color={ATTEMPT_DISPLAY_COLORS[displayState.code]}>{displayState.label}</Tag>
          <Tag color="cyan">{ASSESSMENT_TYPE_LABELS[assessment.assessmentType] || "Kiểm tra"}</Tag>
          {item.officialScoreIfPublished !== null && (
            <Tag color="green">
              Điểm: {item.officialScoreIfPublished}/{assessment.totalPoints} (Thang 10:{" "}
              {item.officialNormalizedScore10 ?? "—"})
            </Tag>
          )}
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          {assessment.className && <span>Lớp: <strong>{assessment.className}</strong></span>}
          <span>{assessment.questionCount} câu · {assessment.durationMinutes} phút</span>
          <span>Mở: {dayjs(assessment.openAt).format("DD/MM/YYYY HH:mm")}</span>
          <span>Đóng: {dayjs(assessment.closeAt).format("DD/MM/YYYY HH:mm")}</span>
          <span>Còn {item.remainingAttempts}/{assessment.maxAttempts} lượt</span>
        </div>
      </div>

      <Space wrap className="shrink-0">
        {canStart && (
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            className="bg-teal-600 hover:bg-teal-700 border-none rounded-xl font-semibold"
            loading={starting}
            onClick={onStart}
          >
            {inProgressAttemptId ? "Tiếp tục làm bài" : "Bắt đầu làm bài"}
          </Button>
        )}
        {latestAttemptId && !inProgressAttemptId && (
          <Button
            icon={<EyeOutlined />}
            className="rounded-xl"
            onClick={() => onViewResult(latestAttemptId)}
          >
            Xem kết quả
          </Button>
        )}
      </Space>
    </div>
  );
}

interface LocalAnswer {
  selectedKey: string | null;
  textAnswer: string;
  flaggedForReview: boolean;
}

function AssessmentTakerFullscreen({
  initialAttempt,
  onSubmitted,
  classroomMode = false,
  classroomMedia,
}: {
  initialAttempt: ActiveAttemptPayload;
  onSubmitted: (attemptId: string) => void | Promise<void>;
  classroomMode?: boolean;
  classroomMedia?: ReactNode;
}) {
  const { message, modal } = AntdApp.useApp();
  const [currentIdx, setCurrentIdx] = useState(0);
  const restoredLocalDraftRef = useRef(false);
  const [answersMap, setAnswersMap] = useState<Record<string, LocalAnswer>>(() => {
    const map: Record<string, LocalAnswer> = {};
    const existing = new Map((initialAttempt.savedAnswers || []).map((a) => [String(a.questionId), a]));
    for (const q of initialAttempt.questions) {
      const e = existing.get(String(q.questionId));
      map[String(q.questionId)] = {
        selectedKey: e?.selectedKey ?? null,
        textAnswer: e?.textAnswer ?? "",
        flaggedForReview: Boolean(e?.flaggedForReview),
      };
    }
    try {
      const cached = sessionStorage.getItem(`assessment-attempt:${initialAttempt.attemptId}:draft`);
      if (cached) {
        const draft = JSON.parse(cached) as Record<string, LocalAnswer>;
        restoredLocalDraftRef.current = true;
        for (const q of initialAttempt.questions) {
          const answer = draft[String(q.questionId)];
          if (answer) map[String(q.questionId)] = {
            selectedKey: answer.selectedKey ?? null,
            textAnswer: answer.textAnswer ?? "",
            flaggedForReview: Boolean(answer.flaggedForReview),
          };
        }
      }
    } catch {
      // A malformed or unavailable browser draft never blocks restoring the server attempt.
    }
    return map;
  });

  const parseMs = (value?: string | null) => {
    if (!value) return NaN;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : NaN;
  };

  const initialServerNowMs = parseMs(initialAttempt.serverNow);
  const initialExpiresMs = parseMs(initialAttempt.serverExpiresAt);
  const hasValidInitialTime = Number.isFinite(initialServerNowMs) && Number.isFinite(initialExpiresMs);

  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [clockInvalid, setClockInvalid] = useState(!hasValidInitialTime);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    if (hasValidInitialTime) return Math.max(0, Math.floor((initialExpiresMs - initialServerNowMs) / 1000));
    return Number.isFinite(initialAttempt.remainingSeconds) ? Math.max(0, Math.floor(initialAttempt.remainingSeconds)) : NaN;
  });
  const [warningCount, setWarningCount] = useState(0);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));

  const serverOffsetMsRef = useRef<number>(hasValidInitialTime ? initialServerNowMs - Date.now() : 0);
  const expiresMsRef = useRef<number>(hasValidInitialTime ? initialExpiresMs : NaN);
  const answersRef = useRef(answersMap);
  answersRef.current = answersMap;
  const submitKeyRef = useRef<string>(`submit-${initialAttempt.attemptId}-${Date.now()}`);
  const dirtyRef = useRef(restoredLocalDraftRef.current);
  const answersVersionRef = useRef(0);
  const saveInFlightRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const autoSubmitPendingRef = useRef(false);
  const submitRetryAtRef = useRef(0);
  const lastViolationRef = useRef<Record<string, number>>({});
  const lastLeaveWarningAtRef = useRef(0);

  const reportViolation = useCallback(
    (type: "TAB_SWITCH" | "WINDOW_HIDDEN" | "FULLSCREEN_EXIT" | "PAGE_LEAVE", text: string) => {
      if (autoSubmittedRef.current) return;
      const nowMs = Date.now();
      if (["TAB_SWITCH", "WINDOW_HIDDEN", "PAGE_LEAVE"].includes(type)) {
        if (nowMs - lastLeaveWarningAtRef.current < 5000) return;
        lastLeaveWarningAtRef.current = nowMs;
      }
      const last = lastViolationRef.current[type] || 0;
      if (nowMs - last < 5000) return;
      lastViolationRef.current[type] = nowMs;
      setWarningCount((c) => c + 1);
      setWarningBanner(text);
      void assessmentApi.recordViolation(initialAttempt.attemptId, type).catch(() => {
        // Non-blocking warning telemetry
      });
    },
    [initialAttempt.attemptId]
  );

  // Fullscreen changes caused by LiveKit controls are not exam violations in classroom mode.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        reportViolation(
          "TAB_SWITCH",
          "Cảnh báo: Bạn vừa rời khỏi tab làm bài kiểm tra. Hành vi này đã được ghi nhận — đồng hồ vẫn tiếp tục chạy."
        );
      }
    };
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!classroomMode && !active && !autoSubmittedRef.current) {
        reportViolation(
          "FULLSCREEN_EXIT",
          "Cảnh báo: Bạn vừa thoát chế độ toàn màn hình. Vui lòng quay lại chế độ toàn màn hình để tiếp tục làm bài."
        );
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (autoSubmittedRef.current) return;
      reportViolation("PAGE_LEAVE", "Bạn đang rời khỏi trang làm bài kiểm tra.");
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [classroomMode, reportViolation]);

  const buildAnswerPayload = useCallback(() => {
    return Object.entries(answersRef.current).map(([questionId, val]) => ({
      questionId,
      selectedKey: val.selectedKey,
      textAnswer: val.textAnswer,
      flaggedForReview: val.flaggedForReview,
    }));
  }, []);

  const persistAnswers = useCallback(async () => {
    if (saveInFlightRef.current || !dirtyRef.current) return;
    saveInFlightRef.current = true;
    const savedVersion = answersVersionRef.current;
    setSaveState("saving");
    let saved = false;
    try {
      const res = await assessmentApi.saveAttemptAnswers(initialAttempt.attemptId, buildAnswerPayload());
      saved = true;
      if (answersVersionRef.current === savedVersion) {
        dirtyRef.current = false;
        try { sessionStorage.removeItem(`assessment-attempt:${initialAttempt.attemptId}:draft`); } catch { /* ignore */ }
      }
      setSaveState("saved");
      setLastSavedAt(dayjs(res.savedAt).format("HH:mm:ss"));

      // Guard strictly against missing or malformed timestamps (prevents NaN:NaN)
      const nextServerNow = parseMs(res.serverNow);
      const nextExpires = parseMs(res.serverExpiresAt);
      if (Number.isFinite(nextServerNow)) {
        serverOffsetMsRef.current = nextServerNow - Date.now();
      }
      if (Number.isFinite(nextExpires)) {
        expiresMsRef.current = nextExpires;
        setClockInvalid(false);
      }
      if (Number.isFinite(res.remainingSeconds)) {
        setRemainingSeconds(Math.max(0, Math.floor(res.remainingSeconds)));
      }
    } catch (err) {
      setSaveState("error");
      const code = (err as { code?: string })?.code;
      if (code === "ATTEMPT_TIME_EXPIRED_AUTO_SUBMITTED") {
        autoSubmittedRef.current = true;
        try { sessionStorage.removeItem(`assessment-attempt:${initialAttempt.attemptId}:draft`); } catch { /* ignore */ }
        message.info("Đã hết thời gian làm bài. Hệ thống đã tự động nộp bài của bạn.");
        void onSubmitted(initialAttempt.attemptId);
      }
    } finally {
      saveInFlightRef.current = false;
      if (saved && dirtyRef.current) window.setTimeout(() => void persistAnswers(), 250);
    }
  }, [buildAnswerPayload, initialAttempt.attemptId, message, onSubmitted]);

  // Debounced auto-save when answers change
  useEffect(() => {
    if (!dirtyRef.current) return;
    try {
      sessionStorage.setItem(`assessment-attempt:${initialAttempt.attemptId}:draft`, JSON.stringify(answersMap));
    } catch {
      // Server autosave remains the source of truth when browser storage is unavailable.
    }
    const timer = window.setTimeout(() => {
      void persistAnswers();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [answersMap, initialAttempt.attemptId, persistAnswers]);

  useEffect(() => {
    const retryWhenOnline = () => {
      if (dirtyRef.current) void persistAnswers();
    };
    window.addEventListener("online", retryWhenOnline);
    return () => window.removeEventListener("online", retryWhenOnline);
  }, [persistAnswers]);

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (dirtyRef.current) {
        try {
          await assessmentApi.saveAttemptAnswers(initialAttempt.attemptId, buildAnswerPayload());
          dirtyRef.current = false;
        } catch {
          // Proceed to submit; backend finalizes latest saved answers or auto-submits if expired
        }
      }
      return assessmentApi.submitAttempt(initialAttempt.attemptId, submitKeyRef.current);
    },
    onSuccess: (res) => {
      autoSubmittedRef.current = true;
      autoSubmitPendingRef.current = false;
      try { sessionStorage.removeItem(`assessment-attempt:${initialAttempt.attemptId}:draft`); } catch { /* ignore */ }
      message.success(res.autoSubmitted ? "Hết giờ — bài đã được tự động nộp." : "Đã nộp bài kiểm tra thành công.");
      void onSubmitted(initialAttempt.attemptId);
    },
    onError: (err) => {
      const code = (err as { code?: string })?.code;
      autoSubmitPendingRef.current = false;
      submitRetryAtRef.current = Date.now() + 5000;
      if (code === "ATTEMPT_ALREADY_SUBMITTED") {
        autoSubmittedRef.current = true;
        try { sessionStorage.removeItem(`assessment-attempt:${initialAttempt.attemptId}:draft`); } catch { /* ignore */ }
        void onSubmitted(initialAttempt.attemptId);
        return;
      }
      message.error(getFriendlyErrorMessage(err, "Không thể nộp bài kiểm tra."));
    },
  });

  // Countdown synchronized strictly with server clock
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!Number.isFinite(expiresMsRef.current) || !Number.isFinite(serverOffsetMsRef.current)) {
        setClockInvalid(true);
        return;
      }
      const approxServerNow = Date.now() + serverOffsetMsRef.current;
      const secsLeft = Math.max(0, Math.floor((expiresMsRef.current - approxServerNow) / 1000));
      setRemainingSeconds(secsLeft);
      if (secsLeft <= 0 && !autoSubmittedRef.current && !autoSubmitPendingRef.current && Date.now() >= submitRetryAtRef.current) {
        autoSubmitPendingRef.current = true;
        submitMutation.mutate();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [submitMutation]);

  const questions = initialAttempt.questions;
  const currentQ = questions[currentIdx];
  const currentAns = currentQ ? answersMap[String(currentQ.questionId)] : undefined;

  const isAnswered = (qId: string, type: string) => {
    const a = answersMap[qId];
    if (!a) return false;
    return type === "SHORT_ANSWER" ? a.textAnswer.trim().length > 0 : Boolean(a.selectedKey);
  };

  const unansweredCount = useMemo(
    () => questions.filter((q) => !isAnswered(String(q.questionId), q.questionType)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [questions, answersMap]
  );

  const updateCurrentAnswer = (patch: Partial<LocalAnswer>) => {
    if (!currentQ) return;
    dirtyRef.current = true;
    answersVersionRef.current += 1;
    setAnswersMap((prev) => ({
      ...prev,
      [String(currentQ.questionId)]: {
        ...prev[String(currentQ.questionId)],
        ...patch,
      },
    }));
  };

  const handleRequestSubmit = () => {
    modal.confirm({
      title: "Xác nhận nộp bài kiểm tra",
      zIndex: 1300,
      content:
        unansweredCount > 0
          ? `Bạn còn ${unansweredCount} câu hỏi chưa trả lời. Sau khi nộp bài, bạn không thể chỉnh sửa câu trả lời của lượt này.`
          : "Bạn đã hoàn thành tất cả câu hỏi. Xác nhận nộp bài ngay?",
      okText: "Nộp bài ngay",
      cancelText: "Tiếp tục làm",
      okButtonProps: { className: "bg-teal-700 border-none" },
      onOk: () => submitMutation.mutateAsync(),
    });
  };

  return (
    <div
      className={classroomMode
        ? "fixed inset-0 z-[1050] flex flex-col gap-2 bg-slate-950 p-2 lg:flex-row overflow-hidden"
        : "fixed inset-0 z-[1050] flex flex-col bg-[#f4faf8] overflow-hidden"}
      role="dialog"
      aria-modal={!classroomMode}
      aria-label={`Đang làm bài kiểm tra: ${initialAttempt.assessmentTitle}`}
    >
      {/* Dedicated Top Bar */}
      <div className={classroomMode ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl" : "contents"}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-200 bg-white px-4 py-3 shadow-xs">
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-bold text-slate-900">{initialAttempt.assessmentTitle}</div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span>Lượt #{initialAttempt.attemptNumber}</span>
            <span>•</span>
            <span>
              Đã trả lời: <strong>{questions.length - unansweredCount}/{questions.length}</strong> câu
            </span>
            {warningCount > 0 && (
              <Tag color="warning" className="!m-0" icon={<WarningOutlined />}>
                Cảnh báo rời màn hình: {warningCount}
              </Tag>
            )}
          </div>
        </div>

        <Space wrap>
          {saveState === "saving" && <Tag color="processing" className="!m-0">Đang lưu...</Tag>}
          {saveState === "saved" && <Tag color="green" className="!m-0">Đã lưu {lastSavedAt}</Tag>}
          {saveState === "error" && <Tag color="red" className="!m-0">Lỗi lưu</Tag>}
          <Button size="small" icon={<SaveOutlined />} onClick={() => void persistAnswers()}>
            Lưu nháp
          </Button>
          {!classroomMode && !isFullscreen && typeof document.documentElement.requestFullscreen === "function" && (
            <Button size="small" icon={<FullscreenOutlined />} onClick={() => void requestExamFullscreen()}>
              Toàn màn hình
            </Button>
          )}
          <Tag
            icon={<ClockCircleOutlined />}
            color={Number.isFinite(remainingSeconds) && remainingSeconds <= 120 ? "red" : "teal"}
            className="!m-0 px-3 py-1 text-sm font-bold tabular-nums"
          >
            {clockInvalid ? "Đang đồng bộ giờ..." : `Còn lại: ${formatCountdown(remainingSeconds)}`}
          </Tag>
        </Space>
      </header>

      {/* Main Content */}
      <main className={classroomMode
        ? "flex w-full min-h-0 flex-1 flex-col gap-3 overflow-auto bg-[#f4faf8] p-4 lg:flex-row"
        : "mx-auto flex w-full max-w-6xl flex-1 flex-col gap-3 overflow-auto p-4 lg:flex-row"}>
        <div className="min-w-0 flex-1 space-y-3">
          {warningBanner && (
            <Alert
              type="warning"
              showIcon
              closable
              onClose={() => setWarningBanner(null)}
              title="Cảnh báo quy chế kiểm tra"
              description={warningBanner}
            />
          )}

          {clockInvalid && (
            <Alert
              type="error"
              showIcon
              title="Không đồng bộ được thời gian làm bài"
              description="Vui lòng bấm Lưu nháp để đồng bộ lại thời gian từ máy chủ."
              action={<Button size="small" onClick={() => void persistAnswers()}>Đồng bộ lại</Button>}
            />
          )}

          {currentQ && currentAns && (
            <Card className="rounded-2xl border-teal-100 shadow-xs">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Space wrap>
                    <Tag color="teal">Câu {currentIdx + 1}/{questions.length}</Tag>
                    <Tag>{QUESTION_TYPE_LABELS[currentQ.questionType]}</Tag>
                    <Tag color="blue">{currentQ.points} điểm</Tag>
                  </Space>
                  <Button
                    size="small"
                    icon={<FlagOutlined />}
                    type={currentAns.flaggedForReview ? "primary" : "default"}
                    className={currentAns.flaggedForReview ? "bg-amber-500 border-amber-500" : ""}
                    onClick={() => updateCurrentAnswer({ flaggedForReview: !currentAns.flaggedForReview })}
                  >
                    {currentAns.flaggedForReview ? "Đang đánh dấu xem lại" : "Đánh dấu xem lại"}
                  </Button>
                </div>

                <Paragraph className="!m-0 text-base font-medium text-slate-900 whitespace-pre-wrap">
                  {currentQ.prompt}
                </Paragraph>

                {currentQ.questionType === "SHORT_ANSWER" ? (
                  <Input.TextArea
                    aria-label={`Trả lời câu ${currentIdx + 1}`}
                    rows={6}
                    maxLength={10000}
                    value={currentAns.textAnswer}
                    placeholder="Nhập câu trả lời của bạn..."
                    onChange={(e) => updateCurrentAnswer({ textAnswer: e.target.value })}
                  />
                ) : (
                  <Radio.Group
                    className="flex w-full flex-col gap-2.5"
                    value={currentAns.selectedKey}
                    onChange={(e) => updateCurrentAnswer({ selectedKey: e.target.value })}
                  >
                    {currentQ.options.map((opt) => (
                      <Radio
                        key={opt.key}
                        value={opt.key}
                        className="rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-teal-400"
                      >
                        {currentQ.questionType === "TRUE_FALSE" ? (
                          <span className="font-medium">{formatAnswerOptionText("TRUE_FALSE", opt.key, opt.text)}</span>
                        ) : (
                          <>
                            <span className="mr-1.5 font-semibold">{opt.key}.</span>
                            {opt.text}
                          </>
                        )}
                      </Radio>
                    ))}
                  </Radio.Group>
                )}
              </div>
            </Card>
          )}
        </div>

        {/* Question Navigator Sidebar */}
        <aside className="w-full shrink-0 lg:w-72">
          <Card size="small" className="rounded-2xl border-teal-100 shadow-xs" title="Danh sách câu hỏi">
            <div className="flex flex-wrap gap-1.5">
              {questions.map((q, idx) => {
                const qId = String(q.questionId);
                const answered = isAnswered(qId, q.questionType);
                const flagged = Boolean(answersMap[qId]?.flaggedForReview);
                const isActive = idx === currentIdx;
                return (
                  <Button
                    key={qId}
                    size="small"
                    type={isActive ? "primary" : "default"}
                    className={
                      isActive
                        ? "bg-teal-700 border-teal-700 font-bold"
                        : flagged
                          ? "border-amber-400 bg-amber-50 text-amber-800"
                          : answered
                            ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                            : ""
                    }
                    onClick={() => setCurrentIdx(idx)}
                  >
                    {idx + 1}
                    {flagged ? "⚑" : ""}
                  </Button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-500">
              <span>Xanh: Đã trả lời</span>
              <span>•</span>
              <span>Vàng: Xem lại</span>
              <span>•</span>
              <span>Trắng: Chưa làm</span>
            </div>
          </Card>
        </aside>
      </main>

      {/* Bottom Controls — No close/temporary exit button */}
      <footer className="border-t border-teal-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <Space>
            <Button disabled={currentIdx === 0} onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}>
              ← Câu trước
            </Button>
            <Button
              disabled={currentIdx >= questions.length - 1}
              onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
            >
              Câu tiếp →
            </Button>
          </Space>
          <Button
            type="primary"
            icon={<SendOutlined />}
            className="bg-emerald-600 hover:bg-emerald-700 border-none font-semibold px-6"
            loading={submitMutation.isPending}
            onClick={handleRequestSubmit}
          >
            Nộp bài
          </Button>
        </div>
      </footer>
      </div>
      {classroomMode && classroomMedia}
    </div>
  );
}

function AssessmentResultModal({
  attemptId,
  onClose,
}: {
  attemptId: string;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: [...assessmentKeys, "student-result", attemptId],
    queryFn: () => assessmentApi.getStudentAttemptResult(attemptId),
    retry: false,
  });

  const data = query.data;

  return (
    <Modal
      open
      title={data ? `Kết quả — ${data.assessmentTitle}` : "Kết quả bài kiểm tra"}
      onCancel={onClose}
      footer={<Button onClick={onClose}>Đóng</Button>}
      width={780}
    >
      {query.isPending ? (
        <Card loading />
      ) : query.isError ? (
        <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được kết quả bài kiểm tra.")} />
      ) : data ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-teal-50/70 border border-teal-100 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm text-slate-600">
                Lượt #{data.attemptNumber} · Nộp lúc{" "}
                {data.submittedAt ? dayjs(data.submittedAt).format("DD/MM/YYYY HH:mm") : "—"}
                {data.autoSubmitted ? " (Tự động nộp khi hết giờ)" : ""}
              </div>
              {data.scoreVisible ? (
                <div className="text-lg font-bold text-teal-900 flex items-center gap-2">
                  <CheckCircleOutlined className="text-emerald-600" />
                  Điểm: {data.totalScore}/{data.maxScoreSnapshot} (Thang 10: {data.normalizedScore10 ?? "—"})
                </div>
              ) : (
                <Tag color="orange">Bài làm đã được ghi nhận và đang chờ giáo viên chấm / công bố điểm</Tag>
              )}
            </div>
          </div>

          {data.scoreVisible && data.teacherFeedback && (
            <Alert type="success" showIcon title="Nhận xét của giáo viên" description={data.teacherFeedback} />
          )}

          {!data.answersVisible && (
            <Alert
              type="info"
              showIcon
              title="Đáp án chi tiết chưa mở theo chính sách công bố đáp án của đề kiểm tra."
            />
          )}

          <div className="space-y-3">
            {data.breakdown.map((q, idx) => (
              <Card key={q.questionId} size="small" className="rounded-xl border-slate-200">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Space>
                      <Tag color="teal">Câu {idx + 1}</Tag>
                      <Tag color="blue">{q.points} điểm</Tag>
                    </Space>
                    {data.scoreVisible && q.earnedPoints !== undefined && q.earnedPoints !== null && (
                      <Tag color={q.earnedPoints > 0 ? "green" : "default"}>
                        Đạt: {q.earnedPoints}/{q.points} điểm
                      </Tag>
                    )}
                  </div>
                  <p className="m-0 font-medium text-slate-900 whitespace-pre-wrap">{q.prompt}</p>
                  <div className="text-sm text-slate-700 bg-slate-50 rounded-lg p-2">
                    <strong>Câu trả lời của bạn:</strong>{" "}
                    {q.questionType === "SHORT_ANSWER"
                      ? q.textAnswer || "(Chưa trả lời)"
                      : q.selectedKey
                        ? formatAnswerOptionText(q.questionType, q.selectedKey)
                        : "(Chưa chọn)"}
                  </div>
                  {data.scoreVisible && q.teacherComment && (
                    <div className="text-xs text-teal-800 bg-teal-50 rounded-lg p-2">
                      <strong>Nhận xét câu này:</strong> {q.teacherComment}
                    </div>
                  )}
                  {data.answersVisible && q.correctAnswerKey && (
                    <div className="text-xs text-emerald-800 bg-emerald-50 rounded-lg p-2">
                      <strong>Đáp án đúng:</strong> {formatAnswerOptionText(q.questionType, q.correctAnswerKey)}
                      {q.explanation ? ` — ${q.explanation}` : ""}
                    </div>
                  )}
                  {data.answersVisible && q.sampleAnswerGuide && (
                    <div className="text-xs text-slate-700 bg-amber-50 rounded-lg p-2">
                      <strong>Hướng dẫn đáp án:</strong> {q.sampleAnswerGuide}
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
