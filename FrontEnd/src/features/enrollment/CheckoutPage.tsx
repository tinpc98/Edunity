import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  Divider,
  Radio,
  Skeleton,
  Tag,
  Typography,
  message,
} from "antd";
import {
  ArrowLeftOutlined,
  BookOutlined,
  CheckCircleOutlined,
  GiftOutlined,
  UserOutlined,
  ExperimentOutlined,
  CheckOutlined,
  CloseOutlined,
} from "@ant-design/icons";
import { enrollmentService, enrollmentKeys } from "../../services/enrollment.service";
import { classDiscoveryService } from "../../services/classDiscovery.service";
import { classKeys } from "../../services/class.service";
import { sessionKeys } from "../../services/session.service";
import { gatewayPaymentService, paymentKeys } from "../../services/gatewayPayment.service";
import { scholarshipService, scholarshipKeys } from "../../services/scholarship.service";
import { usePaymentPolling, derivePaymentUiState } from "../../hooks/usePaymentPolling";
import { useNow } from "../../hooks/useNow";
import {
  PaymentQrPanel,
  PaymentInstructions,
  PaymentErrorState,
  PaymentResult,
} from "../../components/payment";
import { FetchError } from "../../api/apiClient";
import { formatVND, type CreatePaymentResponse } from "../../types/payment";
import { ROUTES } from "../../routes/routePaths";
import { useAuthStore } from "../../stores/auth.store";
import { familyApi } from "../family/familyApi";
import { tuitionEnrollmentAction } from "../class/hooks/useTuitionEnrollmentAccess";

const { Title, Text } = Typography;

const IS_DEV_OR_TEST =
  typeof import.meta !== "undefined" &&
  Boolean(import.meta.env?.DEV || import.meta.env?.MODE === "test");


// The seat hold set by the platform (SEAT_HOLD_MINUTES): the time between reserving the seat and its expiry
const holdDurationText = (enrollment: { createdAt: string; holdExpiresAt: string | null }) => {
  if (!enrollment.holdExpiresAt) return "thời gian giữ chỗ";
  const minutes = Math.round((new Date(enrollment.holdExpiresAt).getTime() - new Date(enrollment.createdAt).getTime()) / 60000);
  return minutes > 0 ? `${minutes} phút` : "thời gian giữ chỗ";
};

export default function CheckoutPage() {
  const { enrollmentId } = useParams<{ enrollmentId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const isParent = user?.role === "PARENT";
  const isStudent = user?.role === "STUDENT";

  const [selectedScholarshipId, setSelectedScholarshipId] = useState<string | null>(null);
  const [appliedScholarshipAmount, setAppliedScholarshipAmount] = useState<number>(0);
  const [intent, setIntent] = useState<{ userId?: string; payment: CreatePaymentResponse } | null>(null);
  const [isClientTimerZero, setIsClientTimerZero] = useState<boolean>(false);
  const autoIntentTriggeredRef = useRef<string | null>(null);

  // 1. Fetch Enrollment details
  const {
    data: enrollment,
    isLoading: isEnrollmentLoading,
    isError: isEnrollmentError,
    error: enrollmentError,
    refetch: refetchEnrollment,
  } = useQuery({
    queryKey: [...enrollmentKeys.detail(enrollmentId || ""), user?.userId],
    queryFn: () => enrollmentService.getEnrollmentById(enrollmentId!),
    enabled: Boolean(enrollmentId),
    refetchInterval: (query) => isStudent && query.state.data?.enrollmentStatus === "PENDING_PAYMENT" &&
      query.state.data.tuitionCheckoutMode === "PARENT" ? 5_000 : false,
  });
  const mode = enrollment?.tuitionCheckoutMode;
  const studentNeedsParent = isStudent && mode === "PARENT";
  const requiredAction = isStudent && enrollment ? tuitionEnrollmentAction(mode, enrollment.classId) : null;
  const canPay = isParent || (isStudent && !studentNeedsParent && !requiredAction);
  const parentMustConfirm = isParent && (mode === "PARENT" || mode === "DOB_REQUIRED");
  const backToPortal = isParent
    ? enrollment?.studentId ? ROUTES.PARENT.CHILD_PAYMENTS.replace(":studentId", encodeURIComponent(enrollment.studentId)) : ROUTES.PARENT.PAYMENTS
    : ROUTES.STUDENT.ENROLLMENTS;

  // 2. Fetch Class details
  const { data: classDetail } = useQuery({
    queryKey: ["classDetail", enrollment?.classId],
    queryFn: () => classDiscoveryService.fetchClassById(enrollment!.classId),
    enabled: Boolean(enrollment?.classId),
  });

  // 3. Fetch Student's active scholarships
  const { data: myScholarships = [] } = useQuery({
    queryKey: parentMustConfirm ? [...scholarshipKeys.all, "child", user?.userId, enrollment?.studentId] : scholarshipKeys.myList(),
    queryFn: () => parentMustConfirm ? familyApi.childScholarships(enrollment!.studentId) : scholarshipService.getMyScholarships(),
    enabled: Boolean(
      ((isStudent && canPay) || parentMustConfirm) && enrollment &&
        enrollment.enrollmentStatus === "PENDING_PAYMENT" &&
        enrollment.paymentSource === "DIRECT_PAYMENT"
    ),
  });

  // Filter eligible scholarships matching class scope
  const now = useNow(1000);
  const courseId = enrollment?.courseId;
  const subjectId = classDetail?.subjectId;
  const categoryId = classDetail?.categoryId;
  const eligibleScholarships = useMemo(() => {
    return myScholarships.filter((s) => {
      if (s.status !== "ACTIVE" || s.remainingAmount <= 0) return false;
      if (s.expiresAt && new Date(s.expiresAt).getTime() <= now) return false;
      const scope = s.campaign?.scope;
      if (!scope) return true;
      const hasCourseScope = Array.isArray(scope.courseIds) && scope.courseIds.length > 0;
      const hasSubjectScope = Array.isArray(scope.subjectIds) && scope.subjectIds.length > 0;
      const hasCategoryScope = Array.isArray(scope.categoryIds) && scope.categoryIds.length > 0;
      if (!hasCourseScope && !hasSubjectScope && !hasCategoryScope) return true;
      if (hasCourseScope && courseId && scope.courseIds!.includes(courseId)) {
        return true;
      }
      if (
        hasSubjectScope &&
        subjectId &&
        scope.subjectIds!.includes(subjectId)
      ) {
        return true;
      }
      if (
        hasCategoryScope &&
        categoryId &&
        scope.categoryIds!.includes(categoryId)
      ) {
        return true;
      }
      return false;
    });
  }, [myScholarships, now, courseId, subjectId, categoryId]);

  // 4. Create / reuse Unified TUITION Payment Intent mutation
  const createIntentMutation = useMutation({
    mutationFn: async (targetEnrollmentId: string) => ({
      userId: user?.userId,
      payment: await gatewayPaymentService.createPayment(targetEnrollmentId),
    }),
    onSuccess: (result) => {
      setIntent(result);
      setIsClientTimerZero(false);
    },
  });
  const { mutate: createIntent } = createIntentMutation;
  const pendingEnrollment = enrollment?.enrollmentStatus === "PENDING_PAYMENT" ? enrollment : null;
  const pendingId = pendingEnrollment?.id;
  const pendingPaymentSource = pendingEnrollment?.paymentSource;
  const pendingHoldExpiry = pendingEnrollment?.holdExpiresAt;

  // Automatically create/retrieve Payment Intent when Enrollment is PENDING_PAYMENT
  useEffect(() => {
    if (!canPay || parentMustConfirm || !pendingId || !enrollmentId) return;
    if (pendingPaymentSource === "FREE" || pendingPaymentSource === "SCHOLARSHIP") return;

    if (pendingHoldExpiry && new Date(pendingHoldExpiry).getTime() <= Date.now()) return;

    const triggerKey = `${user?.userId}:${pendingId}:${pendingPaymentSource}`;
    if (autoIntentTriggeredRef.current === triggerKey) return;
    autoIntentTriggeredRef.current = triggerKey;

    createIntent(pendingId);
  }, [enrollmentId, pendingId, pendingPaymentSource, pendingHoldExpiry, createIntent, canPay, parentMustConfirm, user?.userId]);

  // 5. Apply Scholarship mutation (100% full coverage OR partial MIXED co-pay)
  const applyScholarshipMutation = useMutation({
    mutationFn: (scholarshipId: string) =>
      scholarshipService.payWithScholarship(enrollmentId!, scholarshipId),
    onSuccess: async (res) => {
      setIntent(null);
      setAppliedScholarshipAmount(res.scholarshipAmount || 0);
      await queryClient.invalidateQueries({ queryKey: enrollmentKeys.all });
      await queryClient.invalidateQueries({ queryKey: scholarshipKeys.all });
      await refetchEnrollment();

      if (res.enrollmentStatus === "CONFIRMED" || res.remainingDue <= 0) {
        message.success("Áp dụng học bổng 100% thành công! Bạn đã được ghi danh vào lớp.");
      } else {
        message.success(
          `Đã áp dụng học bổng ${formatVND(res.scholarshipAmount)}. Bạn có thể thanh toán phần còn lại ${formatVND(res.remainingDue)} bằng VietQR.`
        );
      }
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể áp dụng học bổng cho đơn đăng ký này.");
    },
  });

  // 6. Poll Payment status every 3s via Unified usePaymentPolling hook
  const activeIntent = canPay && intent?.userId === user?.userId && intent?.payment.enrollmentId === enrollmentId
    ? intent?.payment ?? null
    : null;
  const activePaymentId = activeIntent?.paymentId || null;
  const {
    payment: polledPayment,
    uiState: polledUiState,
    isPolling,
    isFetching: isPollingFetching,
    refetch: refetchPayment,
  } = usePaymentPolling({
    paymentId: activePaymentId,
    enabled: Boolean(activePaymentId),
    isClientTimerZero,
  });

  // Merge initial intent data with polled status
  const activePayment = useMemo(() => {
    if (polledPayment) {
      return {
        ...activeIntent,
        ...polledPayment,
        qrCode: polledPayment.qrCode || activeIntent?.qrCode || null,
        checkoutUrl: polledPayment.checkoutUrl || activeIntent?.checkoutUrl || null,
        orderCode: polledPayment.orderCode ?? activeIntent?.orderCode ?? null,
      };
    }
    return activeIntent;
  }, [activeIntent, polledPayment]);

  const effectiveUiState = useMemo(() => {
    if (polledPayment) return polledUiState;
    if (activeIntent) return derivePaymentUiState(activeIntent as any, isClientTimerZero);
    return "PENDING";
  }, [polledPayment, polledUiState, activeIntent, isClientTimerZero]);

  // Refresh enrollment & class cache when payment reaches terminal state
  useEffect(() => {
    if (
      effectiveUiState === "COMPLETED" ||
      effectiveUiState === "LATE_PAYMENT_REVIEW" ||
      effectiveUiState === "RECONCILIATION_REQUIRED"
    ) {
      queryClient.invalidateQueries({ queryKey: enrollmentKeys.all });
      queryClient.invalidateQueries({ queryKey: classKeys.all });
      queryClient.invalidateQueries({ queryKey: sessionKeys.all });
      queryClient.invalidateQueries({ queryKey: paymentKeys.all });
      refetchEnrollment();
    }
  }, [effectiveUiState, queryClient, refetchEnrollment]);

  // 7. Sandbox Webhook Simulation (DEV/TEST + SANDBOX provider only)
  const sandboxWebhookMutation = useMutation({
    mutationFn: (status: "SUCCESS" | "FAILED") =>
      gatewayPaymentService.simulateWebhook(activePayment!.gatewayReference, status),
    onSuccess: async () => {
      await refetchPayment();
      await refetchEnrollment();
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể mô phỏng webhook trong môi trường này.");
    },
  });

  // Loading state
  if (isEnrollmentLoading) {
    return (
      <div className="max-w-4xl mx-auto p-6 md:p-8 space-y-6">
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    );
  }

  // Error loading enrollment (401/403/404/network)
  if (isEnrollmentError || !enrollment) {
    const status = enrollmentError instanceof FetchError ? enrollmentError.status : 0;
    if (status === 401) {
      return (
        <div className="max-w-3xl mx-auto p-6 md:p-8">
          <PaymentErrorState
            kind="FORBIDDEN"
            purpose="TUITION"
            message="Phiên đăng nhập đã hết hạn"
            description="Đăng nhập bằng tài khoản học sinh hoặc phụ huynh đã liên kết để tiếp tục thanh toán."
            onBack={() => navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`)}
            backLabel="Đăng nhập lại"
          />
        </div>
      );
    }
    const errorKind =
      status === 403 ? "FORBIDDEN" : status === 404 ? "NOT_FOUND" : "NETWORK_ERROR";
    return (
      <div className="max-w-3xl mx-auto p-6 md:p-8">
        <PaymentErrorState
          kind={errorKind}
          purpose="TUITION"
          onRetry={() => refetchEnrollment()}
          onBack={() => navigate(backToPortal)}
          backLabel="Về danh sách đơn đăng ký"
        />
      </div>
    );
  }

  const classTitle =
    classDetail?.className || enrollment.class?.className || `Lớp học #${enrollment.classId.slice(-6)}`;
  const teacherName = classDetail?.teacherName || enrollment.class?.teacherName || "Giảng viên Edunity";

  // Case A: Full Scholarship (100%) or FREE class already CONFIRMED without needing a QR payment
  const isConfirmedWithoutGateway =
    (enrollment.enrollmentStatus === "CONFIRMED" || enrollment.enrollmentStatus === "COMPLETED") &&
    (enrollment.paymentSource === "SCHOLARSHIP" ||
      enrollment.paymentSource === "FREE" ||
      (!activePayment && enrollment.amountPaidViaPayment === 0));

  if (isConfirmedWithoutGateway) {
    return (
      <div className="max-w-3xl mx-auto p-6 md:p-8 space-y-6" data-testid="checkout-full-scholarship-success">
        <PaymentResult
          payment={{
            purpose: "TUITION",
            paymentStatus: "COMPLETED",
            enrollmentStatus: enrollment.enrollmentStatus,
            paymentSource: enrollment.paymentSource,
            amount: 0,
            tuitionAmount: enrollment.tuitionAmount,
            scholarshipAmount:
              enrollment.pendingScholarshipAmount ||
    enrollment.amountPaidViaScholarship ||
              appliedScholarshipAmount ||
              enrollment.tuitionAmount,
            className: classTitle,
          }}
          uiState="COMPLETED"
          purpose="TUITION"
          classTitle={classTitle}
          onPrimaryAction={() => navigate(isParent ? backToPortal : `/student/classes/${enrollment.classId}`)}
          primaryActionLabel={isParent ? "Về Thanh toán & Hoàn tiền" : "Vào lớp của tôi"}
          onSecondaryAction={isParent ? undefined : () => navigate(backToPortal)}
          secondaryActionLabel="Đơn đăng ký của tôi"
        />
      </div>
    );
  }

  // Case B: Terminal Payment Result (Confirmed Tuition OR Late Payment Review / Reconciliation)
  if (
    activePayment &&
    (effectiveUiState === "COMPLETED" ||
      effectiveUiState === "LATE_PAYMENT_REVIEW" ||
      effectiveUiState === "RECONCILIATION_REQUIRED")
  ) {
    return (
      <div className="max-w-3xl mx-auto p-6 md:p-8 space-y-6">
        <PaymentResult
          payment={activePayment as any}
          uiState={effectiveUiState}
          purpose="TUITION"
          classTitle={classTitle}
          onPrimaryAction={
            effectiveUiState === "COMPLETED"
              ? () => navigate(isParent ? backToPortal : `/student/classes/${enrollment.classId}`)
              : undefined
          }
          primaryActionLabel={isParent ? "Về Thanh toán & Hoàn tiền" : "Vào lớp của tôi"}
        />
      </div>
    );
  }

  if (["CONFIRMED", "COMPLETED"].includes(enrollment.enrollmentStatus)) {
    return <div className="mx-auto max-w-3xl p-6">
      <Alert type="success" showIcon title="Lớp đã được ghi danh"
        action={<Button onClick={() => navigate(isParent ? backToPortal : `/student/classes/${enrollment.classId}`)}>
          {isParent ? "Quay lại" : "Vào lớp của tôi"}
        </Button>} />
    </div>;
  }

  // Case C: Enrollment already EXPIRED or CANCELLED before payment
  if (enrollment.enrollmentStatus === "EXPIRED" || enrollment.enrollmentStatus === "CANCELLED" ||
    (!canPay && pendingHoldExpiry && Date.parse(pendingHoldExpiry) <= now)) {
    return (
      <div className="max-w-3xl mx-auto p-6 md:p-8 space-y-6">
        <PaymentErrorState
          kind="EXPIRED"
          purpose="TUITION"
          message={
            enrollment.enrollmentStatus === "CANCELLED"
              ? "Đơn giữ chỗ đã được hủy"
              : `Đơn giữ chỗ đã hết thời hạn ${holdDurationText(enrollment)}`
          }
          description="Chỗ ngồi tạm giữ của bạn đã được giải phóng. Nếu lớp vẫn còn chỗ trống, bạn có thể quay lại trang chi tiết lớp để đăng ký lại."
          onBack={() => navigate(`/classes/${enrollment.classId}`)}
          backLabel="Quay lại trang lớp học"
        />
      </div>
    );
  }

  if (studentNeedsParent || requiredAction) {
    return <div className="mx-auto max-w-3xl space-y-4 p-6">
      <Title level={3}>{classTitle}</Title>
      <Alert showIcon type="info"
        title={studentNeedsParent ? "Đang chờ phụ huynh xác nhận và thanh toán" : requiredAction?.label}
        description={studentNeedsParent
          ? <>Phụ huynh có thể mở mục Thanh toán &amp; Hoàn tiền trong tài khoản của mình để hoàn tất yêu cầu.
              {pendingHoldExpiry && <> Giữ chỗ đến {new Date(pendingHoldExpiry).toLocaleString("vi-VN")}.</>}</>
          : mode === "LINK_REQUIRED" ? "Liên kết phụ huynh để phụ huynh có thể xác nhận và thanh toán yêu cầu này."
            : "Cập nhật ngày sinh trong hồ sơ để hệ thống xác định cách thanh toán."}
        action={requiredAction && <Button onClick={() => navigate(requiredAction.to)}>{requiredAction.label}</Button>} />
      <Button onClick={() => navigate(backToPortal)}>Về đơn đăng ký</Button>
    </div>;
  }

  const scholarshipDeduction =
    activePayment?.scholarshipAmount ||
    appliedScholarshipAmount ||
    enrollment.pendingScholarshipAmount ||
    enrollment.amountPaidViaScholarship ||
    (activePayment ? Math.max(0, enrollment.tuitionAmount - activePayment.amount) : 0);

  const amountDue = activePayment
    ? activePayment.amount
    : Math.max(0, enrollment.tuitionAmount - scholarshipDeduction);

  const canShowSandboxControls =
    IS_DEV_OR_TEST &&
    import.meta.env.VITE_ENABLE_PAYMENT_SANDBOX === "true" &&
    Boolean(activePayment?.gatewayReference) &&
    (activePayment?.provider === "SANDBOX" ||
      activePayment?.gateway === "SANDBOX" ||
      activePayment?.gatewayReference?.startsWith("SBX-"));

  return (
    <div className="max-w-5xl mx-auto p-6 md:p-8 space-y-6">
      {/* Top Navigation */}
      <div className="flex items-center justify-between gap-3">
        <Button
          type="text"
          icon={<ArrowLeftOutlined />}
          onClick={() => navigate(backToPortal)}
          className="text-xs font-semibold text-[#64748B] hover:text-[#0D9488] px-0"
        >
          {isParent ? "Quay lại Thanh toán & Hoàn tiền" : "Quay lại danh sách đơn đăng ký"}
        </Button>
        <Tag className="font-bold text-xs px-3 py-0.5 rounded-full bg-[#CCFBF1] text-[#0F766E] border-none">
          Thanh toán học phí VietQR
        </Tag>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Class Info & Scholarship Option */}
        <div className="lg:col-span-5 space-y-5">
          <Card className="rounded-2xl border border-[#D6E5E2] shadow-xs">
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#CCFBF1] border border-[#99F6E4] flex items-center justify-center text-[#0D9488] text-lg shrink-0">
                  <BookOutlined />
                </div>
                <div>
                  <Text className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488]">
                    Thông tin lớp học đăng ký
                  </Text>
                  <Title level={4} className="!m-0 !text-base font-extrabold text-[#163B40]">
                    {classTitle}
                  </Title>
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                    <UserOutlined />
                    <span>Giảng viên:</span>
                    <strong className="text-[#163B40]">{teacherName}</strong>
                  </div>
                </div>
              </div>

              <Divider className="!my-3 border-[#D6E5E2]/60" />

              {/* Pricing Summary */}
              <div className="space-y-2 text-xs">
                <div className="flex justify-between items-center text-slate-600">
                  <span>Học phí niêm yết:</span>
                  <span className="font-bold text-[#163B40]">
                    {formatVND(enrollment.tuitionAmount)}
                  </span>
                </div>

                {scholarshipDeduction > 0 && (
                  <div className="flex justify-between items-center text-[#0F766E]">
                    <span>Học bổng áp dụng ({enrollment.paymentSource === "MIXED" ? "Đồng chi trả" : "Học bổng"}):</span>
                    <span className="font-bold">- {formatVND(scholarshipDeduction)}</span>
                  </div>
                )}

                <div className="flex justify-between items-baseline pt-2 border-t border-[#D6E5E2]/60">
                  <span className="font-bold text-[#163B40]">Số tiền cần thanh toán:</span>
                  <span className="text-lg font-black text-[#0D9488]">
                    {formatVND(amountDue)}
                  </span>
                </div>
              </div>
            </div>
          </Card>

          {/* Scholarship Selection Card (when DIRECT_PAYMENT and eligible scholarships exist) */}
          {enrollment.paymentSource === "DIRECT_PAYMENT" && eligibleScholarships.length > 0 && (
            <Card
              className="rounded-2xl border border-emerald-200 bg-emerald-50/20 shadow-xs"
              data-testid="checkout-scholarship-panel"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                  <GiftOutlined className="text-emerald-600 text-base" />
                  <span>{parentMustConfirm ? "Sử dụng học bổng của học sinh" : "Sử dụng học bổng của bạn"}</span>
                </div>
                <p className="text-xs text-slate-600 m-0 leading-relaxed">
                  Có <strong>{eligibleScholarships.length}</strong> suất học bổng khả dụng cho lớp này. Nếu học bổng chi trả toàn bộ học phí, đơn đăng ký được xác nhận ngay khi áp dụng.
                </p>

                <Radio.Group
                  value={selectedScholarshipId}
                  onChange={(e) => setSelectedScholarshipId(e.target.value)}
                  className="w-full space-y-2"
                >
                  {eligibleScholarships.map((sch) => {
                    const coversFull = sch.remainingAmount >= enrollment.tuitionAmount;
                    return (
                      <div
                        key={sch.id}
                        className="p-3 rounded-xl bg-white border border-emerald-200/80 flex items-start justify-between gap-2"
                      >
                        <Radio value={sch.id} className="text-xs">
                          <div className="font-bold text-slate-800">
                            {sch.campaign?.title || "Học bổng Edunity"}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Số dư khả dụng:{" "}
                            <strong className="text-emerald-700">
                              {formatVND(sch.remainingAmount)}
                            </strong>{" "}
                            {coversFull ? "(Đủ 100% học phí)" : "(Hỗ trợ đồng chi trả MIXED)"}
                          </div>
                        </Radio>
                      </div>
                    );
                  })}
                </Radio.Group>

                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  disabled={!selectedScholarshipId || createIntentMutation.isPending}
                  loading={applyScholarshipMutation.isPending}
                  onClick={() =>
                    selectedScholarshipId && applyScholarshipMutation.mutate(selectedScholarshipId)
                  }
                  className="w-full bg-emerald-600 hover:bg-emerald-700 border-none font-bold text-xs h-9 rounded-xl"
                  data-testid="checkout-apply-scholarship-btn"
                >
                  {parentMustConfirm ? "Xác nhận và áp dụng học bổng" : "Áp dụng học bổng đã chọn"}
                </Button>
              </div>
            </Card>
          )}

          {/* Instructions */}
          {canPay && <PaymentInstructions purpose="TUITION" />}
        </div>

        {/* Right Column: Unified VietQR Panel */}
        <div className="lg:col-span-7 space-y-5">
          {!canPay ? (
            <Alert type="info" showIcon title="Đăng nhập tài khoản học sinh hoặc phụ huynh để thanh toán." />
          ) : createIntentMutation.isPending && !activePayment ? (
            <Card className="rounded-2xl border border-slate-200 p-6">
              <Skeleton active paragraph={{ rows: 8 }} />
            </Card>
          ) : createIntentMutation.isError && !activePayment ? (
            <PaymentErrorState
              kind={
                (createIntentMutation.error as any)?.code === "PAYMENT_PROVIDER_DISABLED" ||
                (createIntentMutation.error as any)?.status === 503
                  ? "PAYMENT_PROVIDER_DISABLED"
                  : "CREATE_INTENT_ERROR"
              }
              purpose="TUITION"
              message={
                (createIntentMutation.error as any)?.code === "PAYMENT_PROVIDER_DISABLED" ||
                (createIntentMutation.error as any)?.status === 503
                  ? "Cổng thanh toán trực tuyến tạm thời chưa kích hoạt"
                  : undefined
              }
              description={
                (createIntentMutation.error as any)?.code === "PAYMENT_PROVIDER_DISABLED" ||
                (createIntentMutation.error as any)?.status === 503
                  ? "Hệ thống thanh toán tự động qua VietQR (payOS) hiện đang tạm dừng hoặc chưa được kích hoạt trên hệ thống thử nghiệm này. Vị trí giữ chỗ của bạn trong lớp học vẫn được bảo lưu an toàn. Bạn có thể sử dụng học bổng khả dụng (ở cột bên trái) hoặc quay lại sau."
                  : (createIntentMutation.error as any)?.message ||
                    "Không thể tạo mã thanh toán học phí lúc này. Vui lòng thử lại."
              }
              onRetry={() => createIntentMutation.mutate(enrollment.id)}
              retryLoading={createIntentMutation.isPending}
              onBack={() => navigate(backToPortal)}
              backLabel={isParent ? "Về Thanh toán & Hoàn tiền" : "Về danh sách đơn đăng ký"}
            />
          ) : activePayment ? (
            <>
              <PaymentQrPanel
                purpose="TUITION"
                uiState={effectiveUiState}
                amount={activePayment.amount}
                tuitionAmount={enrollment.tuitionAmount}
                scholarshipAmount={scholarshipDeduction}
                qrCode={activePayment.qrCode}
                checkoutUrl={activePayment.checkoutUrl}
                orderCode={activePayment.orderCode}
                gatewayReference={activePayment.gatewayReference}
                provider={activePayment.provider}
                gateway={activePayment.gateway}
                expiredAt={activePayment.expiredAt || enrollment.holdExpiresAt}
                title={`Thanh toán học phí: ${classTitle}`}
                subtitle={
                  scholarshipDeduction > 0
                    ? "Đơn đồng chi trả — Học bổng đã được tạm giữ cho chỗ ngồi của bạn"
                    : `Chỗ ngồi của bạn đang được giữ tạm thời trong ${holdDurationText(enrollment)}; mã QR hết hiệu lực cùng lúc`
                }
                isPolling={isPolling}
                isRefreshing={isPollingFetching}
                onExpire={() => {
                  setIsClientTimerZero(true);
                  refetchPayment();
                  refetchEnrollment();
                }}
                onManualRefresh={() => {
                  refetchPayment();
                  refetchEnrollment();
                }}
                onRecreateIntent={() => {
                  autoIntentTriggeredRef.current = `${enrollment.id}:RETRY:${Date.now()}`;
                  createIntentMutation.mutate(enrollment.id);
                }}
                recreateLoading={createIntentMutation.isPending}
              />

              {/* Developer Sandbox Controls (Strictly DEV/TEST + SANDBOX only) */}
              {canShowSandboxControls && effectiveUiState === "PENDING" && (
                <Card
                  size="small"
                  className="rounded-2xl border-dashed border-amber-300 bg-amber-50/40"
                  data-testid="checkout-sandbox-simulator"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                        <ExperimentOutlined />
                        Công cụ mô phỏng Webhook (Chỉ hiển thị ở SANDBOX / DEV)
                      </div>
                      <div className="text-[11px] text-amber-700">
                        Giả lập callback xác nhận từ cổng thanh toán để kiểm thử luồng học phí.
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="small"
                        type="primary"
                        icon={<CheckOutlined />}
                        loading={sandboxWebhookMutation.isPending}
                        onClick={() => sandboxWebhookMutation.mutate("SUCCESS")}
                        className="bg-emerald-600 hover:bg-emerald-700 border-none text-xs font-semibold rounded-lg"
                        data-testid="sandbox-simulate-success-btn"
                      >
                        Giả lập Thành công
                      </Button>
                      <Button
                        size="small"
                        danger
                        icon={<CloseOutlined />}
                        loading={sandboxWebhookMutation.isPending}
                        onClick={() => sandboxWebhookMutation.mutate("FAILED")}
                        className="text-xs font-semibold rounded-lg"
                        data-testid="sandbox-simulate-failed-btn"
                      >
                        Giả lập Thất bại
                      </Button>
                    </div>
                  </div>
                </Card>
              )}
            </>
          ) : parentMustConfirm ? (
            <Card title="Xác nhận thanh toán học phí">
              <p className="mb-4 text-sm text-slate-600">Xem thông tin lớp và số tiền cần trả trước khi tạo mã VietQR cho học sinh.</p>
              <Button type="primary" disabled={applyScholarshipMutation.isPending ||
                Boolean(pendingHoldExpiry && Date.parse(pendingHoldExpiry) <= now)} onClick={() => createIntentMutation.mutate(enrollment.id)}>
                Xác nhận và tạo mã VietQR
              </Button>
            </Card>
          ) : (
            <Alert
              type="info"
              showIcon
              message="Đang chuẩn bị thông tin thanh toán"
              description="Vui lòng nhấn Tạo mã QR nếu mã thanh toán chưa tự động hiển thị."
              action={
                <Button
                  size="small"
                  type="primary"
                  onClick={() => createIntentMutation.mutate(enrollment.id)}
                  loading={createIntentMutation.isPending}
                >
                  Tạo mã QR
                </Button>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
