import type { GradeLevel } from "./catalog";
import type { PricingPolicySnapshot } from "./courseGovernance";

/**
 * Types for Class Discovery Feature
 * Aligned with Backend MongoDB schema (Class, Course, Subject, User/Teacher)
 */

export type BackendGradeLevel = GradeLevel;

export type BackendClassType = "FREE" | "PAID";

export type BackendClassStatus =
  | "DRAFT"
  | "OPEN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export interface ScheduleEntry {
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  startTime: string; // "HH:mm" e.g. "19:30"
  endTime: string; // "HH:mm" e.g. "21:00"
}

/**
 * Raw Class Entity matching BackEnd/src/models/Class.js
 */
export interface ClassEntity {
  _id: string;
  courseId: string;
  courseTitle: string;
  teacherId: string;
  teacherName: string;
  categoryId: string;
  subjectId: string;
  gradeLevel: BackendGradeLevel | null;
  className: string;
  coverImage?: string;
  classType: BackendClassType;
  price: number;
  capacity: number;
  enrolledCount: number;
  enrollmentStart?: string;
  enrollmentEnd?: string;
  startDate?: string;
  endDate?: string;
  status: BackendClassStatus;
  syllabusVersionNumber?: number | null;
  pricingPolicySnapshot?: PricingPolicySnapshot | null;
  schedule: ScheduleEntry[];
  ratingAverage: number;
  ratingCount: number;
  description?: string;
}

export type TimeOfDay = "MORNING" | "AFTERNOON" | "EVENING";

/**
 * Backend-aligned Session Entity matching BackEnd/src/models/Session.js
 */
export type SessionStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export type RecordingStatus = "RECORDING" | "PROCESSING" | "AVAILABLE" | "FAILED" | "EXPIRED";

export interface SessionRecording {
  providerRecordingId?: string | null;
  storageKey?: string | null;
  status: RecordingStatus;
  durationSeconds?: number | null;
  availableAt?: string | null;
  failureReason?: string | null;
}

export interface SessionEntity {
  _id: string;
  classId: string;
  className: string;
  teacherId: string;
  title: string;
  startDatetime: string;
  endDatetime: string;
  meetingRoomId?: string;
  status: SessionStatus;
  roomState?: string;
  createdAt?: string;
  recording?: SessionRecording | null;
}

/**
 * Frontend View Model for Class Discovery Card & Details
 * Derived cleanly from domain models without corrupting backend contracts.
 */
export interface ClassDiscoveryItem {
  categoryId: string;
  id: string;
  className: string;
  title: string;
  courseId: string;
  courseTitle: string;
  subjectId: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  teacherAvatar?: string;
  teacherTitle?: string;
  qualificationSummary?: string;
  teacherBiography?: string;
  gradeLevel: BackendGradeLevel | null;
  gradeLabel: string;
  coverImage: string;
  classType: BackendClassType;
  price: number;
  formattedPrice: string;
  capacity: number;
  enrolledCount: number;
  seatsLeft: number;
  isFull: boolean;
  status: BackendClassStatus;
  syllabusVersionNumber?: number | null;
  pricingPolicySnapshot?: PricingPolicySnapshot | null;
  statusLabel: string;
  canEnroll: boolean;
  enrollmentStart?: string | null;
  enrollmentEnd?: string | null;
  enrollmentPolicyVersion?: "V3" | "V4" | null;
  minimumEnrollment?: number | null;
  confirmedCount?: number;
  reservedCount?: number;
  occupiedCount?: number;
  availableCount?: number;
  missingToMinimum?: number;
  isReadyToStart?: boolean;
  enrollmentOpen?: boolean;
  v4EnrollmentBlocked?: boolean;
  enrollmentState?: string;
  scheduleVersion?: number;
  startDate: string;
  endDate?: string;
  formattedEndDate?: string;
  scheduleText: string;
  scheduleDays?: string;
  scheduleTime?: string;
  /** Raw weekly slots; empty when the teacher has not set a schedule */
  schedule?: ScheduleEntry[];
  timeOfDay: TimeOfDay;
  ratingAverage: number;
  ratingCount: number;
  teacherRatingAverage?: number | null;
  teacherRatingCount?: number | null;
  teacherRatingAvailable?: boolean;
  totalSessions?: number;
  description?: string;
}

export type SortOption =
  | "relevance"
  | "recommended"
  | "upcoming"
  | "price_asc"
  | "price_desc"
  | "rating";

export interface FilterState {
  search: string;
  subjectId?: string;
  gradeLevels: BackendGradeLevel[];
  courseId?: string;
  classTypes: BackendClassType[];
  minPrice?: number;
  maxPrice?: number;
  timeOfDay: TimeOfDay[];
  statuses: BackendClassStatus[];
  teacherId?: string;
  sort: SortOption;
  page: number;
  pageSize: number;
}

export interface FilterMetadata {
  subjects: Array<{ id: string; name: string; count: number }>;
  grades: Array<{ level: BackendGradeLevel; label: string; count: number }>;
  courses: Array<{ id: string; title: string; count: number }>;
  teachers: Array<{ id: string; name: string; count: number }>;
  minPrice: number;
  maxPrice: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
