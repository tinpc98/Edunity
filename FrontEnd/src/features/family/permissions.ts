import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../api/apiClient";
import { useAuthStore } from "../../stores/auth.store";
import type { UserRole } from "../../types/auth";

export interface PermissionAction { key: string; label: string; role: UserRole; fixedRoles: UserRole[] }
export interface RoleMatrix { roles: UserRole[]; actions: PermissionAction[]; version: number; overrides: Record<string, boolean> }
export const permissionsKey = ["current-permissions"] as const;

export function usePermissions() {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({ queryKey: [...permissionsKey, userId], enabled: Boolean(userId), staleTime: 5000, refetchInterval: 10_000,
    queryFn: () => apiClient<{ version: number; permissions: string[] }>("/me/permissions") });
  return { ...query, can: (key: string) => query.data?.permissions.includes(key) ?? false };
}

