import { useEffect, useState } from "react";
import { useAuthStore } from "../../stores/auth.store";
import { getMe } from "../../services/auth.service";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isHydrating, setIsHydrating] = useState(true);

  useEffect(() => {
    // Runs once on mount, so it reads the store snapshot instead of subscribing to it
    const { isAuthenticated, accessToken, setAuth, logout } = useAuthStore.getState();
    const hydrate = async () => {
      // If store says authenticated but we need to verify with Backend
      if (isAuthenticated && accessToken) {
        try {
          const user = await getMe();
          // Update user with fresh data from Backend
          const latest = useAuthStore.getState();
          if (latest.accessToken) {
            setAuth(user, latest.accessToken, latest.refreshToken);
          }
        } catch (error) {
          // apiClient already ends the session when the refresh token is rejected. What is left here is either
          // an account the server refuses (403/404) or a temporary failure, which must not sign the user out.
          const status = (error as { status?: number }).status;
          if (status === 403 || status === 404) logout();
        }
      } else if (accessToken || useAuthStore.getState().refreshToken) {
        // If not authenticated, ensure we don't have dangling tokens
        logout();
      }
      setIsHydrating(false);
    };

    hydrate();
  }, []); // Run once on mount

  if (isHydrating) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#F5FAF9]">
        <div className="flex flex-col items-center gap-4">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#CCFBF1] border-t-[#0D9488]"></div>
          <p className="text-sm font-medium text-slate-500">Đang tải phiên đăng nhập...</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
