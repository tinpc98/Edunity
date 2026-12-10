import type { ReactNode } from "react";
import { Alert, Spin } from "antd";
import { usePermissions } from "./permissions";

export default function PermissionGate({ permission, children }: { permission: string; children: ReactNode }) {
  const { can, isPending, isError } = usePermissions();
  if (isPending) return <Spin />;
  if (isError) return <Alert showIcon type="error" title="Không tải được quyền truy cập. Hãy thử tải lại trang." />;
  return can(permission) ? children : <Alert showIcon type="warning" title="Tài khoản của bạn chưa có quyền dùng chức năng này." />;
}
