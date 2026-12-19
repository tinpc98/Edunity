import { formatSubjectLabel } from "../utils/subjectLabel";
import { getEnrollmentBlock } from "../utils/classEnrollmentWindow";
import type {
  ApiClass,
  ClassModel,
  ClassAvailability,
  PaginatedClasses,
} from "../types/class";
import { CLASS_STATUS_LABELS, formatClassPrice } from "../types/class";
import type {
  ClassDiscoveryItem,
  TimeOfDay,
  BackendGradeLevel,
} from "../types/classDiscovery";
import { GRADE_LEVEL_LABELS } from "../types/catalog";

const DAY_NAMES = [
  "Chủ nhật",
  "Thứ 2",
  "Thứ 3",
  "Thứ 4",
  "Thứ 5",
  "Thứ 6",
  "Thứ 7",
];

export function deriveScheduleText(schedule?: { dayOfWeek: number; startTime: string; endTime: string }[]): string {
  if (!schedule || schedule.length === 0) return "Lịch học linh hoạt";
  const sameTime = schedule.every((s) => s.startTime === schedule[0].startTime && s.endTime === schedule[0].endTime);
  // Slots at different hours: list each day with its own time, so the header matches the generated sessions
  if (!sameTime) return formatScheduleEntries(schedule).join(", ");
  const days = schedule.map((s) => DAY_NAMES[s.dayOfWeek] || `Thứ ${s.dayOfWeek}`).join(" & ");
  const time = `${schedule[0].startTime} - ${schedule[0].endTime}`;
  return `${days} • ${time}`;
}

/**
 * One line per weekly slot, Monday first, each with its own time range
 * (unlike deriveScheduleDaysAndTime which only shows the first slot's time). Empty when no schedule.
 */
export function formatScheduleEntries(schedule?: { dayOfWeek: number; startTime: string; endTime: string }[]): string[] {
  if (!schedule || schedule.length === 0) return [];
  const mondayFirst = (day: number) => (day === 0 ? 7 : day);
  return [...schedule]
    .sort((a, b) => mondayFirst(a.dayOfWeek) - mondayFirst(b.dayOfWeek) || a.startTime.localeCompare(b.startTime))
    .map((s) => `${DAY_NAMES[s.dayOfWeek] || `Thứ ${s.dayOfWeek}`} · ${s.startTime} – ${s.endTime}`);
}

export function deriveScheduleDaysAndTime(schedule?: { dayOfWeek: number; startTime: string; endTime: string }[]): {
  days: string;
  time: string;
} {
  if (!schedule || schedule.length === 0) {
    // No schedule yet: return empty values rather than a made-up time slot
    return { days: "", time: "" };
  }
  const days = schedule.map((s) => DAY_NAMES[s.dayOfWeek] || `Thứ ${s.dayOfWeek}`).join(" & ");
  const time = `${schedule[0].startTime} – ${schedule[0].endTime}`;
  return { days, time };
}

export function deriveTimeOfDay(schedule?: { dayOfWeek: number; startTime: string; endTime: string }[]): TimeOfDay {
  if (!schedule || schedule.length === 0) return "EVENING";
  const firstStartTime = schedule[0].startTime;
  if (firstStartTime < "12:00") return "MORNING";
  if (firstStartTime < "18:00") return "AFTERNOON";
  return "EVENING";
}

function formatDateVN(dateStr?: string | null): string {
  if (!dateStr) return "sắp công bố";
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export function adaptClassFromApi(apiClass: ApiClass): ClassModel {
  const price = Number(apiClass.price ?? 0);
  const capacity = Number(apiClass.capacity ?? 0);
  const enrolledCount = Number(apiClass.enrolledCount ?? 0);
  const availableCount = apiClass.availableCount !== undefined ? Number(apiClass.availableCount) : undefined;
  const seatsLeft = availableCount !== undefined ? Math.max(0, availableCount) : Math.max(0, capacity - enrolledCount);
  const isFull = apiClass.isFull !== undefined ? Boolean(apiClass.isFull) : (capacity > 0 && seatsLeft <= 0);
  const status = apiClass.status || "DRAFT";
  const classType = apiClass.classType || "FREE";

  return {
    id: apiClass._id || (apiClass as any).id,
    courseId: typeof apiClass.courseId === "object" && (apiClass.courseId as any)?._id
      ? (apiClass.courseId as any)._id
      : String(apiClass.courseId || ""),
    courseTitle: apiClass.courseTitle || (apiClass as any).course?.title || "",
    teacherId: typeof apiClass.teacherId === "object" && (apiClass.teacherId as any)?._id
      ? (apiClass.teacherId as any)._id
      : String(apiClass.teacherId || ""),
    teacherName: apiClass.teacherName || apiClass.teacher?.fullName || "",
    categoryId: typeof apiClass.categoryId === "object" && (apiClass.categoryId as any)?._id
      ? (apiClass.categoryId as any)._id
      : String(apiClass.categoryId || ""),
    subjectId: typeof apiClass.subjectId === "object" && (apiClass.subjectId as any)?._id
      ? (apiClass.subjectId as any)._id
      : String(apiClass.subjectId || ""),
    gradeLevel: apiClass.gradeLevel ?? null,
    className: apiClass.className || "",
    description: apiClass.description || "",
    coverImage: apiClass.coverImage,
    classType,
    price,
    formattedPrice: formatClassPrice(price, classType),
    capacity,
    minimumEnrollment: apiClass.minimumEnrollment,
    enrollmentPolicyVersion: apiClass.enrollmentPolicyVersion,
    confirmedCount: apiClass.confirmedCount,
    reservedCount: apiClass.reservedCount,
    occupiedCount: apiClass.occupiedCount,
    availableCount,
    missingToMinimum: apiClass.missingToMinimum,
    isReadyToStart: apiClass.isReadyToStart,
    enrollmentOpen: apiClass.enrollmentOpen,
    v4EnrollmentBlocked: apiClass.v4EnrollmentBlocked,
    enrollmentState: apiClass.enrollmentState,
    isClosingSoon: apiClass.isClosingSoon,
    isAtRisk: apiClass.isAtRisk,
    cutoffPassed: apiClass.cutoffPassed,
    underfilledAtCutoff: apiClass.underfilledAtCutoff,
    scheduleVersion: apiClass.scheduleVersion,
    standardSessionCount: apiClass.standardSessionCount,
    enrollmentPolicy: apiClass.enrollmentPolicy,
    enrollmentPlan: apiClass.enrollmentPlan,
    enrollmentCancellation: apiClass.enrollmentCancellation,
    enrolledCount,
    seatsLeft,
    isFull,
    enrollmentStart: apiClass.enrollmentStart || null,
    enrollmentEnd: apiClass.enrollmentEnd || null,
    startDate: apiClass.startDate || null,
    endDate: apiClass.endDate || null,
    status,
    syllabusVersionNumber: apiClass.syllabusVersionNumber ?? null,
    pricingPolicySnapshot: apiClass.pricingPolicySnapshot ?? null,
    statusLabel: CLASS_STATUS_LABELS[status] || status,
    schedule: Array.isArray(apiClass.schedule) ? apiClass.schedule : [],
    ratingAverage: Number(apiClass.ratingAverage ?? 0),
    ratingCount: Number(apiClass.ratingCount ?? 0),
    teacherRatingAverage: apiClass.teacherRatingAverage,
    teacherRatingCount: apiClass.teacherRatingCount,
    teacherRatingAvailable: apiClass.teacherRatingAvailable,
    reviewedBy: apiClass.reviewedBy || null,
    reviewedAt: apiClass.reviewedAt || null,
    reviewNote: apiClass.reviewNote || null,
    createdAt: apiClass.createdAt,
    updatedAt: apiClass.updatedAt,
    teacher: apiClass.teacher || null,
    course: apiClass.course || null,
    sessions: apiClass.sessions || [],
    sessionCount: apiClass.sessionCount ?? apiClass.sessions?.length ?? 0,
  };
}

export function adaptClassListFromApi(response: {
  items: ApiClass[];
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
}): PaginatedClasses {
  const items = (response.items || []).map(adaptClassFromApi);
  const total = Number(response.total ?? 0);
  const page = Number(response.page ?? 1);
  const pageSize = Number(response.pageSize ?? 12);
  const totalPages = (response.totalPages ?? Math.ceil(total / pageSize)) || 1;

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}

export function adaptClassAvailability(data: any): ClassAvailability {
  const capacity = Number(data.capacity ?? 0);
  const enrolledCount = Number(data.enrolledCount ?? 0);
  const remaining = Number(data.availableCount ?? data.remaining ?? Math.max(0, capacity - enrolledCount));
  const price = Number(data.price ?? 0);
  const classType = data.classType || (price > 0 ? "PAID" : "FREE");

  return {
    capacity,
    enrolledCount,
    confirmedCount: data.confirmedCount !== undefined ? Number(data.confirmedCount) : undefined,
    reservedCount: data.reservedCount !== undefined ? Number(data.reservedCount) : undefined,
    occupiedCount: data.occupiedCount !== undefined ? Number(data.occupiedCount) : undefined,
    availableCount: data.availableCount !== undefined ? Number(data.availableCount) : remaining,
    remaining,
    minimumEnrollment: data.minimumEnrollment ?? undefined,
    missingToMinimum: data.missingToMinimum !== undefined ? Number(data.missingToMinimum) : undefined,
    isReadyToStart: data.isReadyToStart,
    isFull: data.isFull !== undefined ? Boolean(data.isFull) : remaining <= 0,
    enrollmentOpen: Boolean(data.enrollmentOpen),
    v4EnrollmentBlocked: Boolean(data.v4EnrollmentBlocked),
    enrollmentState: data.enrollmentState,
    enrollmentPolicyVersion: data.enrollmentPolicyVersion,
    enrollmentStart: data.enrollmentStart || null,
    enrollmentEnd: data.enrollmentEnd || null,
    classType,
    price,
  };
}

export function adaptClassModelToDiscoveryItem(cls: ClassModel): ClassDiscoveryItem {
  const scheduleText = deriveScheduleText(cls.schedule);
  const { days: scheduleDays, time: scheduleTime } = deriveScheduleDaysAndTime(cls.schedule);
  const timeOfDay = deriveTimeOfDay(cls.schedule);
  const gradeLevel = (cls.gradeLevel as BackendGradeLevel) || null;
  const gradeLabel = gradeLevel ? GRADE_LEVEL_LABELS[gradeLevel] || gradeLevel : "Khối lớp";
  const canEnroll = getEnrollmentBlock(cls, Date.now()) === null;

  return {
    id: cls.id,
    className: cls.className,
    title: cls.className,
    courseId: cls.courseId,
    courseTitle: cls.courseTitle,
    categoryId: cls.categoryId,
    subjectId: cls.subjectId,
    subjectName: formatSubjectLabel(cls.course?.subjectName, undefined, cls.course?.categoryName),
    teacherId: cls.teacherId,
    teacherName: cls.teacherName || cls.teacher?.fullName || "Giảng viên",
    teacherAvatar: cls.teacher?.avatarUrl || undefined,
    teacherTitle: cls.teacher?.qualificationSummary || "Giảng viên Edunity",
    qualificationSummary: cls.teacher?.qualificationSummary || undefined,
    teacherBiography: cls.teacher?.biography || undefined,
    gradeLevel,
    gradeLabel,
    coverImage:
      cls.coverImage ||
      "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=600&q=80",
    classType: cls.classType,
    price: cls.price,
    formattedPrice: cls.formattedPrice,
    capacity: cls.capacity,
    enrolledCount: cls.enrolledCount,
    seatsLeft: cls.seatsLeft,
    isFull: cls.isFull,
    status: cls.status as any,
    statusLabel: cls.statusLabel,
    syllabusVersionNumber: cls.syllabusVersionNumber,
    pricingPolicySnapshot: cls.pricingPolicySnapshot,
    canEnroll,
    enrollmentStart: cls.enrollmentStart,
    enrollmentEnd: cls.enrollmentEnd,
    enrollmentPolicyVersion: cls.enrollmentPolicyVersion,
    minimumEnrollment: cls.minimumEnrollment,
    confirmedCount: cls.confirmedCount,
    reservedCount: cls.reservedCount,
    occupiedCount: cls.occupiedCount,
    availableCount: cls.availableCount,
    missingToMinimum: cls.missingToMinimum,
    isReadyToStart: cls.isReadyToStart,
    enrollmentOpen: cls.enrollmentOpen,
    v4EnrollmentBlocked: cls.v4EnrollmentBlocked,
    enrollmentState: cls.enrollmentState,
    scheduleVersion: cls.scheduleVersion,
    startDate: formatDateVN(cls.startDate),
    endDate: cls.endDate || undefined,
    formattedEndDate: cls.endDate ? formatDateVN(cls.endDate) : undefined,
    scheduleText,
    scheduleDays,
    scheduleTime,
    schedule: cls.schedule || [],
    timeOfDay,
    ratingAverage: cls.ratingAverage,
    ratingCount: cls.ratingCount,
    teacherRatingAverage: cls.teacherRatingAverage,
    teacherRatingCount: cls.teacherRatingCount,
    teacherRatingAvailable: cls.teacherRatingAvailable,
    totalSessions: cls.sessionCount,
    description: cls.description,
  };
}
