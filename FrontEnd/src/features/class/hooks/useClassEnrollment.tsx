import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { App as AntdApp, Button } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../../stores/auth.store";
import { enrollmentService, enrollmentKeys } from "../../../services/enrollment.service";
import { sessionKeys } from "../../../services/session.service";
import { scholarshipService, scholarshipKeys } from "../../../services/scholarship.service";
import { FetchError } from "../../../api/apiClient";
import { ROUTES } from "../../../routes/routePaths";
import FreeEnrollmentModal from "../components/FreeEnrollmentModal";
import EnrollmentConfirmModal from "../components/EnrollmentConfirmModal";
import type { ClassDiscoveryItem } from "../../../types/classDiscovery";
import { tuitionEnrollmentAction, useTuitionEnrollmentAccess } from "./useTuitionEnrollmentAccess";

export interface EnrollableClassTarget {
  scheduleVersion?: number;
  id: string;
  className?: string;
  title: string;
  courseTitle?: string;
  teacherName?: string;
  scheduleText?: string;
  classType: "FREE" | "PAID" | string;
  formattedPrice?: string;
  canEnroll?: boolean;
}

export function useClassEnrollment(isPaid: boolean) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notification } = AntdApp.useApp();
  const { user, isAuthenticated } = useAuthStore();
  const tuitionAccess = useTuitionEnrollmentAccess(user?.role === "STUDENT" ? user.userId : undefined, isPaid);
  const tuitionMode = tuitionAccess.data?.mode;

  const [freeClassTarget, setFreeClassTarget] = useState<EnrollableClassTarget | null>(null);
  // PAID: the same confirmation as the class page (scholarship or direct payment), opened from the card
  // Kept mounted after closing: the dialog shows its own success message once the confirmation closes
  const [paidClassTarget, setPaidClassTarget] = useState<ClassDiscoveryItem | null>(null);
  const [paidModalOpen, setPaidModalOpen] = useState(false);

  // Query existing student enrollments to derive confirmed enrollment state
  const { data: studentEnrollmentsData } = useQuery({
    queryKey: enrollmentKeys.myList(1, 100),
    queryFn: () => enrollmentService.getMyEnrollments(1, 100, "class"),
    enabled: Boolean(user?.userId && user?.role === "STUDENT"),
  });
  const studentEnrollments = studentEnrollmentsData?.items || [];

  // Only a student with a usable scholarship has a payment choice to make before checkout
  const { data: myScholarships } = useQuery({
    queryKey: scholarshipKeys.myList(),
    queryFn: () => scholarshipService.getMyScholarships(),
    enabled: Boolean(user?.userId && user?.role === "STUDENT"),
  });
  const hasUsableScholarship = (myScholarships ?? []).some((scholarship) => scholarship.isUsable);

  const isEnrolled = (classId: string): boolean => {
    return Boolean(
      studentEnrollments?.some(
        (e) =>
          e.classId === classId &&
          (e.enrollmentStatus === "CONFIRMED" || e.enrollmentStatus === "COMPLETED")
      )
    );
  };

  // A PAID enrollment still holding its seat: the card offers "Tiếp tục thanh toán" instead of a new registration
  const getPendingEnrollment = (classId: string) =>
    studentEnrollments?.find(
      (e) =>
        e.classId === classId &&
        e.enrollmentStatus === "PENDING_PAYMENT" &&
        (!e.holdExpiresAt || new Date(e.holdExpiresAt).getTime() > Date.now())
    );

  // Seats, the student's enrollment list and their schedule all change after an enrollment
  const refreshAfterEnrollment = (classId: string) => {
    queryClient.invalidateQueries({ queryKey: enrollmentKeys.all });
    queryClient.invalidateQueries({ queryKey: enrollmentKeys.availability(classId) });
    queryClient.invalidateQueries({ queryKey: ["classDetail", classId] });
    queryClient.invalidateQueries({ queryKey: ["classDiscovery"] });
    queryClient.invalidateQueries({ queryKey: sessionKeys.all });
  };

  /**
   * The backend answers DUPLICATE_ENROLLMENT with the existing enrollment: a PENDING_PAYMENT hold is resumed
   * at checkout instead of being reported as an error. Returns true when the error was handled.
   */
  const handleDuplicateEnrollment = (error: unknown, classId: string): boolean => {
    if (!(error instanceof FetchError) || error.code !== "DUPLICATE_ENROLLMENT") return false;
    const details = (error.details || {}) as { existingEnrollmentId?: string; enrollmentStatus?: string };
    refreshAfterEnrollment(classId);
    if (details.enrollmentStatus === "PENDING_PAYMENT" && details.existingEnrollmentId) {
      notification.info({
        message: "Bạn đang có đơn đăng ký chờ thanh toán",
        description: "Chuyển tới trang thanh toán để hoàn tất đăng ký.",
        placement: "topRight",
      });
      navigate(`/checkout/${details.existingEnrollmentId}`);
      return true;
    }
    notification.info({
      message: "Đã đăng ký lớp",
      description: "Bạn đã đăng ký lớp học này trước đó. Vui lòng kiểm tra trong mục Học tập của tôi.",
      placement: "topRight",
    });
    return true;
  };

  // 2. FREE Class Enrollment Mutation -> directly CONFIRMED without Payment/Checkout
  const freeEnrollMutation = useMutation({
    mutationFn: (payload: { classId: string; studentId: string; scheduleVersion?: number }) =>
      enrollmentService.createFreeEnrollment(payload),
    onSuccess: (enrollment) => {
      setFreeClassTarget(null);

      refreshAfterEnrollment(enrollment.classId);

      // Immediate success feedback with link to My Learning
      notification.success({
        message: "Đăng ký lớp thành công!",
        description: "Bạn đã đăng ký tham gia lớp học thành công. Lớp học đã được thêm vào mục Học tập của tôi.",
        btn: (
          <Button
            type="primary"
            size="small"
            onClick={() => navigate(ROUTES.STUDENT.HOME)}
            className="bg-[#0D9488] hover:bg-[#0F766E] font-semibold text-xs rounded-md border-none"
          >
            Đến Học tập của tôi
          </Button>
        ),
        duration: 6,
        placement: "topRight",
      });
    },
    onError: (error: Error, variables) => {
      setFreeClassTarget(null);
      if (handleDuplicateEnrollment(error, variables.classId)) return;
      notification.error({
        message: "Đăng ký không thành công",
        description: error.message || "Đã xảy ra lỗi khi xác nhận đăng ký lớp học miễn phí.",
        placement: "topRight",
      });
    },
  });

  // PAID without a scholarship: hold the seat and go straight to the tuition checkout
  const directCheckoutMutation = useMutation({
    mutationFn: (target: ClassDiscoveryItem) => enrollmentService.createEnrollment(target.id, target.scheduleVersion),
    onSuccess: (enrollment, { id: classId }) => {
      refreshAfterEnrollment(classId);
      navigate(`/checkout/${enrollment.id}`);
    },
    onError: (error: Error, { id: classId }) => {
      if (handleDuplicateEnrollment(error, classId)) return;
      notification.error({
        message: "Đăng ký không thành công",
        description: error.message || "Không thể giữ chỗ cho lớp học này.",
        placement: "topRight",
      });
    },
  });

  const handleEnrollClass = (target: ClassDiscoveryItem) => {
    if (target.canEnroll === false) return;

    // 1. Authentication check
    if (!isAuthenticated || !user) {
      navigate(`/login?redirect=${encodeURIComponent(`/classes/${target.id}`)}`);
      return;
    }

    // 2. Role authorization check
    if (user.role !== "STUDENT") {
      notification.error({
        message: "Quyền truy cập bị từ chối",
        description: "Chỉ tài khoản học viên mới có thể đăng ký tham gia lớp học.",
        placement: "topRight",
      });
      return;
    }

    // 3. Duplicate enrollment check
    if (isEnrolled(target.id)) {
      notification.info({
        message: "Đã đăng ký lớp",
        description: "Bạn đã đăng ký lớp học này trước đó. Vui lòng kiểm tra trong mục Học tập của tôi.",
        placement: "topRight",
      });
      return;
    }

    // 4. A seat already held for this student: resume its checkout
    const pending = getPendingEnrollment(target.id);
    if (pending) {
      navigate(`/checkout/${pending.id}`);
      return;
    }

    // 5. Confirmation dialog: FREE enrolls at once; PAID offers scholarship or direct payment (seat hold + checkout)
    if (target.classType === "FREE") {
      setFreeClassTarget(target);
      return;
    }
    const requiredAction = tuitionEnrollmentAction(tuitionMode, target.id);
    if (requiredAction) {
      navigate(requiredAction.to);
    } else if (tuitionMode !== "PARENT" && (myScholarships === undefined || hasUsableScholarship)) {
      // Scholarships not known yet, or one to choose: the confirmation offers the choice
      setPaidClassTarget(target);
      setPaidModalOpen(true);
    } else if (!directCheckoutMutation.isPending) {
      directCheckoutMutation.mutate(target);
    }
  };

  const handleConfirmFreeEnrollment = () => {
    if (!freeClassTarget || !user) return;
    freeEnrollMutation.mutate({
      classId: freeClassTarget.id,
      studentId: user.userId,
      scheduleVersion: freeClassTarget.scheduleVersion,
    });
  };

  const freeEnrollModal = (
    <FreeEnrollmentModal
      open={Boolean(freeClassTarget)}
      classItem={freeClassTarget}
      loading={freeEnrollMutation.isPending}
      onConfirm={handleConfirmFreeEnrollment}
      onCancel={() => setFreeClassTarget(null)}
    />
  );

  const paidEnrollModal = paidClassTarget ? (
    <EnrollmentConfirmModal item={paidClassTarget} open={paidModalOpen} onClose={() => setPaidModalOpen(false)} />
  ) : null;

  return {
    handleEnrollClass,
    isEnrolled,
    getPendingEnrollment,
    tuitionMode,
    checkingTuitionAccess: Boolean(user?.role === "STUDENT" && isPaid && tuitionAccess.isPending),
    isEnrolling: freeEnrollMutation.isPending || directCheckoutMutation.isPending,
    enrollingClassId: directCheckoutMutation.isPending ? directCheckoutMutation.variables?.id : freeEnrollMutation.variables?.classId,
    freeEnrollModal,
    paidEnrollModal,
  };
}
