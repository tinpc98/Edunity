import { useMemo, useState } from "react";
import { Alert, App, Button, Card, Input, Space, Switch, Table, Tooltip, Typography } from "antd";
import { LockOutlined, ReloadOutlined, SaveOutlined, SearchOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../../api/apiClient";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import type { UserRole } from "../../types/auth";
import { json } from "./familyApi";
import { permissionsKey, type PermissionAction, type RoleMatrix } from "./permissions";

const roleLabel: Record<UserRole, string> = { ADMIN: "Admin", STUDENT: "Học sinh", PARENT: "Phụ huynh",
  TEACHER: "Giáo viên", SPONSOR: "Nhà tài trợ", VERIFIER: "Đơn vị xác minh" };
const matrixKey = ["role-permissions-matrix"] as const;

export default function AdminPermissionsPage() {
  const { message } = App.useApp();
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<{ version: number; overrides: Record<string, boolean> }>();
  const query = useQuery({ queryKey: matrixKey, queryFn: () => apiClient<RoleMatrix>("/admin/permissions") });
  const matrix = query.data;
  const overrides = draft?.overrides ?? matrix?.overrides ?? {};
  const save = useMutation({ mutationFn: (request: NonNullable<typeof draft>) => json<RoleMatrix>("/admin/permissions", "PUT", request),
    onSuccess: (updated) => {
      client.setQueryData(matrixKey, updated);
      void client.invalidateQueries({ queryKey: permissionsKey });
      setDraft(undefined);
      void message.success("Đã lưu phân quyền.");
    } });
  const conflict = (save.error as { code?: string } | null)?.code === "PERMISSION_VERSION_CONFLICT" || Boolean(draft && matrix && draft.version !== matrix.version);
  const normalize = (term: string) => term.trim().toLocaleLowerCase("vi").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("đ", "d");
  const filtered = useMemo(() => matrix?.actions.filter((row) => normalize(`${row.label} ${roleLabel[row.role]}`).includes(normalize(search))) ?? [], [matrix, search]);

  function toggle(key: string, enabled: boolean) {
    if (!matrix) return;
    const values = { ...overrides };
    if (enabled) delete values[key];
    else values[key] = false;
    setDraft({ version: draft?.version ?? matrix.version, overrides: values });
  }
  const effective = (action: PermissionAction, role: UserRole) => action.fixedRoles.includes(role) || (action.role === role && overrides[action.key] !== false);
  const error = save.error || query.error;
  return <div className="space-y-4 pb-8">
    <Typography.Title level={2}>Phân quyền</Typography.Title>
    {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể tải hoặc lưu phân quyền.")} />}
    {conflict && <Alert showIcon type="warning" title="Cấu hình đã thay đổi. Tải lại để sửa trên phiên bản mới." action={<Button onClick={async () => {
      const result = await query.refetch();
      if (result.isSuccess) { setDraft(undefined); save.reset(); }
    }}>Tải lại cấu hình</Button>} />}
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {matrix?.roles.map((role) => <Card key={role} size="small" className="!border-teal-100">
        <p className="mb-1 font-semibold text-teal-900">{roleLabel[role]}</p>
        <span className="text-xl font-bold text-teal-700">{matrix.actions.filter((action) => effective(action, role)).length}</span> quyền bật
      </Card>)}
    </div>
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Input aria-label="Tìm chức năng" className="!max-w-xs" allowClear placeholder="Tìm chức năng" prefix={<SearchOutlined />} value={search} onChange={(event) => setSearch(event.target.value)} />
        <Space wrap>
          <Button disabled={!matrix || save.isPending || conflict} icon={<ReloadOutlined />} onClick={() => matrix && setDraft({ version: draft?.version ?? matrix.version, overrides: {} })}>Khôi phục mặc định</Button>
          <Button disabled={!draft || conflict} type="primary" icon={<SaveOutlined />} loading={save.isPending} onClick={() => draft && save.mutate(draft)}>Lưu thay đổi</Button>
        </Space>
      </div>
      <Table<PermissionAction> rowKey="key" size="middle" loading={query.isPending} pagination={false} scroll={{ x: 1000 }} dataSource={filtered} columns={[
        { title: "Chức năng", dataIndex: "label", width: 260 },
        ...(matrix?.roles.map((role) => ({ title: roleLabel[role], key: role, align: "center" as const,
          render: (_: unknown, action: PermissionAction) => {
            const fixed = action.fixedRoles.includes(role);
            if (role !== action.role || fixed) {
              const reason = fixed ? action.key === "admin.permissions" ? "Admin luôn được quản lý phân quyền." : "Admin giữ quyền giám sát theo nghiệp vụ." :
                "Chức năng dành cho vai trò và phạm vi dữ liệu được chỉ định.";
              return <Tooltip title={reason}><span tabIndex={0} aria-label={reason} className={fixed ? "text-teal-700" : "text-slate-400"}><LockOutlined /></span></Tooltip>;
            }
            return <Switch aria-label={`${roleLabel[role]} · ${action.label}`} checked={effective(action, role)} disabled={save.isPending || conflict}
              onChange={(checked) => toggle(action.key, checked)} />;
          } })) ?? []),
      ]} />
    </Card>
  </div>;
}
