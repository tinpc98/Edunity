import { Alert, App, Button, Card, Collapse, List, Popconfirm, QRCode, Space, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, familyKeys, time } from "./familyApi";
import { usePermissions } from "./permissions";
import { StudentParentPhonePanel } from "./ParentPhonePanels";
import { enrollmentKeys } from "../../services/enrollment.service";

export default function StudentFamilyPage() {
  const userId = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const { message } = App.useApp();
  const [search] = useSearchParams();
  const refundPayment = search.get("refundPayment");
  const highlighted = search.get("request");
  const returnTo = search.get("returnTo");
  const { can } = usePermissions();
  const canLink = can("student.link");
  const flow = useQuery({ queryKey: [...familyKeys, userId, "flow"], queryFn: familyApi.flow, refetchInterval: 30_000 });
  const accepting = flow.data?.acceptingV4Requests === true;
  const links = useQuery({ queryKey: [...familyKeys, userId, "student"], queryFn: familyApi.studentLinks, refetchInterval: 10_000 });
  const codeKey = [...familyKeys, userId, "fixed-code", accepting];
  const code = useQuery({
    queryKey: codeKey,
    enabled: canLink && flow.data?.v4 === true,
    queryFn: async () => {
      const { activeInvite } = await familyApi.currentStudentInvite();
      return activeInvite ?? (accepting ? familyApi.ensureStudentInvite() : null);
    },
  });
  const rotate = useMutation({ mutationFn: familyApi.rotateStudentInvite,
    onMutate: () => client.cancelQueries({ queryKey: codeKey }),
    onSuccess: (invite) => client.setQueryData(codeKey, invite),
    onError: () => void client.invalidateQueries({ queryKey: codeKey }),
  });
  const remove = useMutation({ mutationFn: (id: string) => familyApi.remove("student", id),
    onSettled: () => client.invalidateQueries({ queryKey: [...familyKeys, userId] }),
  });
  const rows = links.data ?? [];
  const history = rows.filter(({ status }) => ["DECLINED", "CANCELLED", "REMOVED"].includes(status));
  const error = links.error || flow.error || code.error || rotate.error || remove.error;
  const invite = code.data;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      void message.success("Đã sao chép mã liên kết.");
    } catch {
      void message.warning("Bạn có thể chọn và sao chép mã nhập tay.");
    }
  };

  return <div className="mx-auto max-w-3xl space-y-4">
    {returnTo && /^\/classes\/[\w-]+$/.test(returnTo) &&
      <Link to={returnTo} onClick={() => void client.invalidateQueries({ queryKey: enrollmentKeys.tuitionAccess(userId) })}>
        Quay lại lớp học
      </Link>}
    {refundPayment && <Link to={`${ROUTES.STUDENT.PAYMENTS}?refundPayment=${encodeURIComponent(refundPayment)}`}>
      Quay lại giao dịch đề nghị hoàn học phí
    </Link>}
    <Typography.Title level={2}>Gia đình</Typography.Title>
    {canLink && <StudentParentPhonePanel />}
    {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể tải hoặc cập nhật liên kết.")} />}
    {canLink && flow.isSuccess && !accepting && <Alert showIcon type="info"
      title={flow.data.v4 ? "Edunity đang tạm dừng nhận yêu cầu liên kết mới." : "Luồng liên kết bằng mã của học sinh chưa đến thời điểm mở."} />}
    {canLink && flow.data?.v4 && <Card className="border-teal-100" title="Mã liên kết của tôi" loading={code.isPending}>
      {invite ? <>
        <p className="mb-4 text-slate-600">Để phụ huynh quét QR hoặc nhập mã bên dưới. Bạn xác nhận yêu cầu trước khi liên kết.</p>
        <div className="flex flex-wrap items-start gap-5">
          <QRCode aria-label="Mã QR liên kết gia đình" value={JSON.stringify({ v: 4, type: "EDU_FAMILY_LINK", token: invite.qrToken })} />
          <div className="space-y-3">
            <div>Mã nhập tay</div>
            <strong className="block select-all text-2xl tracking-widest text-teal-900" aria-label="Mã liên kết">{invite.code}</strong>
            <Space wrap>
              <Button onClick={() => void copy(invite.code)}>Sao chép mã</Button>
              {accepting && <Popconfirm title="Đổi mã liên kết?" description="Mã và QR hiện tại sẽ mất hiệu lực."
                okText="Đổi mã" cancelText="Giữ mã" onConfirm={() => rotate.mutateAsync(invite.inviteId)}>
                <Button loading={rotate.isPending}>Đổi mã</Button>
              </Popconfirm>}
            </Space>
          </div>
        </div>
      </> : code.isError && <Button onClick={() => void code.refetch()}>Tải lại mã</Button>}
    </Card>}
    <Card className="border-teal-100" title="Phụ huynh đã liên kết">
      <List loading={links.isPending} dataSource={rows.filter(({ status }) => status === "LINKED")} rowKey="id"
        locale={{ emptyText: "Chưa có phụ huynh đã liên kết" }} renderItem={(link) => <List.Item>
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Space wrap><strong>{link.parent?.fullName}</strong>
              <Tag color={link.financialVerified ? "success" : "default"}>
                {link.financialVerified ? "Đã xác minh quyền hoàn tiền" : "Chờ xác minh quyền hoàn tiền"}
              </Tag>
            </Space>
            {!link.phoneRegistration && <Popconfirm title="Bỏ liên kết với phụ huynh này?" okText="Bỏ liên kết" cancelText="Giữ liên kết"
              onConfirm={() => remove.mutateAsync(link.id)}><Button danger loading={remove.isPending}>Bỏ liên kết</Button></Popconfirm>}
          </div>
        </List.Item>} />
    </Card>
    <Card className="border-teal-100" title="Yêu cầu đang chờ xác nhận">
      <List loading={links.isPending} dataSource={rows.filter(({ status }) => status === "PENDING")} rowKey="id"
        locale={{ emptyText: "Chưa có yêu cầu đang chờ" }} renderItem={(link) => <List.Item
          className={highlighted === link.id ? "!rounded-lg !bg-teal-50 !px-3" : ""}>
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div><strong>{link.parent?.fullName || "Tài khoản phụ huynh"}</strong>
              {link.parentEmailMasked && <div>{link.parentEmailMasked}</div>}
              <div className="text-sm text-slate-600">Đã gửi {time(link.createdAt)}</div>
            </div>
            {link.initiatedByRole === "PARENT_CLAIM" ? <Tag>Chờ học sinh xác nhận</Tag> : <Space wrap>
              <Tag>Chờ phụ huynh xác nhận</Tag>
              <Button onClick={() => remove.mutate(link.id)} loading={remove.isPending}>Hủy yêu cầu</Button>
            </Space>}
          </div>
        </List.Item>} />
    </Card>
    {history.length > 0 && <Collapse defaultActiveKey={history.some(({ id }) => id === highlighted) ? ["history"] : []}
      items={[{ key: "history", label: "Lịch sử liên kết", children: <List dataSource={history} rowKey="id" renderItem={(link) => <List.Item
        className={highlighted === link.id ? "!rounded-lg !bg-teal-50 !px-3" : ""}>
        <Space wrap><strong>{link.parent?.fullName || "Tài khoản phụ huynh"}</strong>
          <Tag>{link.closedReason ? "Đã hết hạn" : link.status === "DECLINED" ? "Đã từ chối" : link.status === "REMOVED" ? "Đã bỏ liên kết" : "Đã hủy"}</Tag>
          <span className="text-sm text-slate-600">{time(link.respondedAt || link.createdAt)}</span>
        </Space>
      </List.Item>} /> }]} />}
  </div>;
}
