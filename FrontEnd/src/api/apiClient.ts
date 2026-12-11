import { useAuthStore } from "../stores/auth.store";

export interface ApiError {
  status?: number;
  code?: string;
  message: string;
  details?: unknown;
}

export class FetchError extends Error {
  status?: number;
  code?: string;
  details?: unknown;

  constructor(error: ApiError) {
    super(error.message);
    this.status = error.status;
    this.code = error.code;
    this.details = error.details;
    this.name = "FetchError";
  }
}

export const BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:3000/api";

const NO_REFRESH_ENDPOINTS = ["/auth/login", "/auth/register", "/auth/refresh", "/auth/logout"];

const REFRESH_LOCK = "edunity-auth-refresh";

let refreshPromise: Promise<string | null> | null = null;

/**
 * Checks whether a 3-part JWT access token is expired (or within `skewMs` of expiring).
 * Returns false for non-JWT tokens (e.g. test/mock strings) so they proceed normally.
 */
function isJwtTokenExpired(token: string, skewMs = 10_000): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof payload.exp !== "number") return false;
    return payload.exp * 1000 <= Date.now() + skewMs;
  } catch {
    return false;
  }
}

/**
 * Refresh tokens are single-use and shared by every tab: the backend treats a second use as theft and ends all
 * sessions. So only one tab refreshes at a time. navigator.locks needs a secure context (HTTPS or localhost).
 */
function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(REFRESH_LOCK, task) : task();
}

async function refreshSession(expiredToken: string | null): Promise<string | null> {
  try {
    return await runExclusive(async () => {
      // Another tab may have rotated the session while this one was waiting for the lock
      await useAuthStore.persist.rehydrate();
      const { accessToken, refreshToken, setTokens, logout } = useAuthStore.getState();
      if (accessToken && accessToken !== expiredToken) return accessToken;

      if (!refreshToken) {
        logout();
        return null;
      }

      const response = await fetch(`${BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });

      // Only the server rejecting the token ends the session. A rate limit or a server error says nothing
      // about it: the session stays and the next request tries again.
      if (response.status === 401 || response.status === 403) {
        logout();
        return null;
      }
      if (!response.ok) return null;

      const result = await response.json();
      if (!result.success || !result.data?.accessToken) return null;

      setTokens(result.data.accessToken, result.data.refreshToken);
      return result.data.accessToken;
    });
  } catch {
    return null; // network failure: same as above, the session is not in doubt
  } finally {
    refreshPromise = null;
  }
}

/**
 * Safely unwrap API response envelope.
 * Standard backend response: { success: boolean, data?: T, message?: string }
 */
export function unwrapApiResponse<T = any>(data: any): T {
  // If null, undefined, primitive, or array, return as is
  if (data === null || data === undefined || typeof data !== "object" || Array.isArray(data)) {
    return data as T;
  }

  // Check if this is a standard API wrapper envelope.
  // Standard Edunity envelopes have a boolean `success` property and a `data` property.
  const hasSuccess = "success" in data && typeof data.success === "boolean";
  const hasData = "data" in data;

  if (hasSuccess && hasData) {
    const allKeys = Object.keys(data);
    const metaKeys = allKeys.filter(
      (k) => k !== "success" && k !== "data" && k !== "message" && k !== "error"
    );

    // If there is no extra metadata at the envelope root, return data.data (including null, false, 0, [], etc.)
    if (metaKeys.length === 0) {
      return data.data as T;
    }

    // If data.data is an object and all metaKeys are already present inside data.data
    // (e.g. res.json({ success: true, data: result, ...result })), return data.data
    if (data.data && typeof data.data === "object" && !Array.isArray(data.data)) {
      const dataKeys = new Set(Object.keys(data.data));
      const hasUniqueMeta = metaKeys.some((k) => !dataKeys.has(k));
      if (!hasUniqueMeta) {
        return data.data as T;
      }
    }

    // There is extra metadata alongside data (e.g. { success: true, data: [...], pagination: { ... } })
    // Do NOT discard metadata! Return the response object.
    return data as T;
  }

  // If there is no `success` boolean wrapper, this is a business payload (even if it has a `data` property)
  return data as T;
}

/**
 * Resolve a valid access token, proactively refreshing an expired JWT so requests do not fail immediately with 401.
 */
export async function resolveAccessToken(endpoint: string, isRetry: boolean): Promise<string | null> {
  const store = useAuthStore.getState();
  let tokenToUse = store.accessToken;
  if (
    tokenToUse &&
    !isRetry &&
    !NO_REFRESH_ENDPOINTS.includes(endpoint) &&
    isJwtTokenExpired(tokenToUse)
  ) {
    if (!store.refreshToken) {
      store.logout();
      throw new FetchError({
        status: 401,
        code: "UNAUTHORIZED",
        message: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
      });
    }
    if (!refreshPromise) {
      refreshPromise = refreshSession(tokenToUse);
    }
    const refreshed = await refreshPromise;
    if (!refreshed) {
      throw new FetchError({
        status: 401,
        code: "UNAUTHORIZED",
        message: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
      });
    }
    tokenToUse = refreshed;
  }
  return tokenToUse;
}

/**
 * Refresh the access token once after a 401 response for eligible endpoints.
 */
async function refreshAfterUnauthorized(endpoint: string, isRetry: boolean): Promise<string | null> {
  if (isRetry || NO_REFRESH_ENDPOINTS.includes(endpoint)) {
    return null;
  }
  const store = useAuthStore.getState();
  if (!refreshPromise) {
    refreshPromise = refreshSession(store.accessToken);
  }
  return refreshPromise;
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit & { responseType?: "blob" } = {},
  isRetry = false
): Promise<T> {
  const headers = new Headers(options.headers || {});

  // Default to JSON if not FormData
  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const tokenToUse = await resolveAccessToken(endpoint, isRetry);
  if (tokenToUse) {
    headers.set("Authorization", `Bearer ${tokenToUse}`);
  }

  const url = `${BASE_URL}${endpoint}`;

  try {
    const response = await fetch(url, { ...options, headers });

    if (response.status === 401) {
      const newAccessToken = await refreshAfterUnauthorized(endpoint, isRetry);
      if (newAccessToken) {
        const retryHeaders = new Headers(options.headers || {});
        if (!retryHeaders.has("Content-Type") && !(options.body instanceof FormData)) {
          retryHeaders.set("Content-Type", "application/json");
        }
        retryHeaders.set("Authorization", `Bearer ${newAccessToken}`);

        return apiClient<T>(endpoint, { ...options, headers: retryHeaders }, true);
      }
    }

    if (response.ok && options.responseType === "blob") return await response.blob() as T;

    // Parse JSON safely
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      throw new FetchError({
        status: response.status,
        code: data?.error || "API_ERROR",
        message: data?.message || "An unexpected error occurred",
        details: data?.details || data,
      });
    }

    // Backend responds with { success: true, data: T }
    return unwrapApiResponse<T>(data);
  } catch (error) {
    if (error instanceof FetchError) {
      throw error;
    }
    throw new FetchError({
      message: error instanceof Error ? error.message : "Network error",
      code: "NETWORK_ERROR",
    });
  }
}

/**
 * Upload a FormData payload with XMLHttpRequest progress tracking while sharing apiClient auth and error handling.
 */
export async function uploadFormDataWithProgress<T>(
  endpoint: string,
  formData: FormData,
  onProgress?: (percent: number) => void,
  isRetry = false
): Promise<T> {
  const tokenToUse = await resolveAccessToken(endpoint, isRetry);

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE_URL}${endpoint}`);

    if (tokenToUse) {
      xhr.setRequestHeader("Authorization", `Bearer ${tokenToUse}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(percent);
      }
    };

    xhr.onload = async () => {
      let data: any = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }

      if (xhr.status === 401 && !isRetry) {
        try {
          const refreshed = await refreshAfterUnauthorized(endpoint, isRetry);
          if (refreshed) {
            const retried = await uploadFormDataWithProgress<T>(endpoint, formData, onProgress, true);
            resolve(retried);
            return;
          }
        } catch (err) {
          reject(err);
          return;
        }
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        reject(
          new FetchError({
            status: xhr.status,
            code: data?.error || "UPLOAD_ERROR",
            message: data?.message || "Tải lên tệp không thành công",
            details: data?.details || data,
          })
        );
        return;
      }

      if (onProgress) onProgress(100);
      resolve(unwrapApiResponse<T>(data));
    };

    xhr.onerror = () => {
      reject(
        new FetchError({
          message: "Không thể kết nối máy chủ khi tải lên tệp",
          code: "NETWORK_ERROR",
        })
      );
    };

    xhr.send(formData);
  });
}
