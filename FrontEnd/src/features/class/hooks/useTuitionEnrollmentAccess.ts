import { useQuery } from "@tanstack/react-query";
import { ROUTES } from "../../../routes/routePaths";
import { enrollmentKeys, enrollmentService } from "../../../services/enrollment.service";
import type { TuitionEnrollmentAccess } from "../../../types/enrollment";

export function useTuitionEnrollmentAccess(studentId: string | undefined, isPaid: boolean) {
  return useQuery({
    queryKey: enrollmentKeys.tuitionAccess(studentId),
    queryFn: enrollmentService.getTuitionAccess,
    enabled: Boolean(studentId && isPaid),
    staleTime: 15_000,
    retry: false,
  });
}

export function tuitionEnrollmentAction(mode: TuitionEnrollmentAccess | undefined, classId: string) {
  if (mode === "LINK_REQUIRED") {
    return { label: "Liên kết phụ huynh", to: `${ROUTES.STUDENT.FAMILY}?returnTo=${encodeURIComponent(`/classes/${classId}`)}` };
  }
  if (mode === "DOB_REQUIRED") return { label: "Cập nhật ngày sinh", to: ROUTES.STUDENT.PROFILE };
  return null;
}
