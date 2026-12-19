export type UserRole = "STUDENT" | "TEACHER" | "SPONSOR" | "ADMIN" | "VERIFIER" | "PARENT";

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  role: "STUDENT" | "PARENT";
  dateOfBirth?: string;
  schoolGrade?: number;
  parent?: { phone: string; relationship: "FATHER" | "MOTHER" | "GUARDIAN" | "OTHER"; fullName?: string };
}

export type StudentRegisterPayload = Omit<RegisterPayload, "role"> & { role: "STUDENT" };

export type SponsorType = "INDIVIDUAL" | "ORGANIZATION";

/** POST /api/auth/register with role SPONSOR. fullName is stored as sponsorProfile.representativeName. */
export interface SponsorRegisterRequest {
  fullName: string;
  email: string;
  password: string;
  sponsorType: SponsorType;
  /** Only sent for ORGANIZATION */
  organizationName?: string;
}

/** POST /api/auth/register response (same shape for every registrable role). */
export interface RegisterResponse {
  userId: string;
  status: "ACTIVE";
  email: string;
  fullName: string;
  role: UserRole;
  parentInvitation?: { id: string; status: string; phoneMasked: string };
}

export interface LoginPayload {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface AuthUser {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
  mustChangePassword?: boolean;
  verifierProfile?: {
    fullName: string;
    phone?: string;
    position?: string;
    avatarUrl?: string;
  };
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
  user: AuthUser;
}

export interface StudentRegisterResponse extends RegisterResponse {
  authSession: LoginResponse;
}

export type TeacherVerificationStatus = "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";

export interface TeacherRegisterRequest {
  fullName: string;
  email: string;
  password: string;
}

/** Step 1 data carried over to step 2 (verification documents). */
export interface TeacherRegistrationDraft {
  userId: string;
  fullName: string;
  email: string;
  qualificationSummary: string;
  biography?: string;
}
