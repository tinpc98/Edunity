import { apiClient } from "../api/apiClient";
import type {
  LoginPayload,
  LoginResponse,
  RegisterResponse,
  StudentRegisterPayload,
  StudentRegisterResponse,
  TeacherRegisterRequest,
  SponsorRegisterRequest,
  AuthUser,
} from "../types/auth";

export function registerUser(payload: StudentRegisterPayload): Promise<StudentRegisterResponse> {
  return apiClient<StudentRegisterResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function loginUser(payload: LoginPayload): Promise<LoginResponse> {
  return apiClient<LoginResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: payload.email, password: payload.password }),
  });
}

export function requestPasswordReset(email: string) {
  return apiClient<{ accepted: boolean }>("/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function resetPassword(token: string, password: string) {
  return apiClient<{ changed: boolean }>("/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, password }),
  });
}

/**
 * POST /api/auth/register with role TEACHER. The backend only stores fullName/email/password here;
 * qualificationSummary and biography are submitted later with POST /api/teacher/verification.
 */
export function registerTeacher(payload: TeacherRegisterRequest): Promise<RegisterResponse> {
  return apiClient<RegisterResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify({
      fullName: payload.fullName,
      email: payload.email,
      password: payload.password,
      role: "TEACHER",
    }),
  });
}

/** POST /api/auth/register with role SPONSOR; the account is ACTIVE right away. */
export function registerSponsor(payload: SponsorRegisterRequest): Promise<RegisterResponse> {
  return apiClient<RegisterResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify({
      fullName: payload.fullName,
      email: payload.email,
      password: payload.password,
      role: "SPONSOR",
      sponsorType: payload.sponsorType,
      ...(payload.sponsorType === "ORGANIZATION" ? { organizationName: payload.organizationName } : {}),
    }),
  });
}

export function logoutUser(refreshToken: string | null): Promise<{ loggedOut: boolean }> {
  return apiClient<{ loggedOut: boolean }>("/auth/logout", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });
}

export function getMe(): Promise<AuthUser> {
  return apiClient<AuthUser>("/auth/me", {
    method: "GET",
  });
}

export function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ changed: boolean; user: AuthUser }> {
  return apiClient<{ changed: boolean; user: AuthUser }>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}
