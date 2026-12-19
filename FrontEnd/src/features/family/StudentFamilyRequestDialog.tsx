import { Alert, App, Button, Modal } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, familyKeys, type PendingFamilyRequest } from "./familyApi";
import { usePermissions } from "./permissions";

export default function StudentFamilyRequestDialog() {
  const user = useAuthStore((state) => state.isAuthenticated ? state.user : null);
  return user?.role === "STUDENT" && user.userId ? <StudentRequests key={user.userId} userId={user.userId} /> : null;
}

function StudentRequests({ userId }: { userId: string }) {
  const { can } = usePermissions();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const queryKey = [...familyKeys, userId, "pending-requests"];
  const enabled = can("student.link");
  const requests = useQuery({ queryKey, queryFn: familyApi.pendingStudentRequests, enabled, refetchInterval: 5_000 });
  const request = enabled ? requests.data?.[0] : undefined;
  const respond = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "LINKED" | "DECLINED" }) => familyApi.respondAsStudent(id, decision),
    onSuccess: async (_, { id, decision }) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<PendingFamilyRequest[]>(queryKey, (rows) => rows?.filter((item) => item.id !== id));
      void message.success(decision === "LINKED" ? "Đã liên kết với phụ huynh." : "Đã từ chối yêu cầu liên kết.");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [...familyKeys, userId] }),
  });
  if (!request) return null;
  const answer = (decision: "LINKED" | "DECLINED") => respond.mutate({ id: request.id, decision });
  const error = respond.variables?.id === request.id ? respond.error : null;
  return <Modal open title="Yêu cầu liên kết phụ huynh" closable={false} keyboard={false} mask={{ closable: false }}
    footer={[
      <Button key="decline" disabled={respond.isPending} onClick={() => answer("DECLINED")}>Không đồng ý</Button>,
      <Button key="approve" type="primary" disabled={respond.isPending} onClick={() => answer("LINKED")}>Đồng ý</Button>,
    ]}>
    <p><strong>{request.parent.fullName}</strong> muốn liên kết với tài khoản của bạn. Bạn có đồng ý kết nối không?</p>
    {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể xử lý yêu cầu liên kết.")} />}
  </Modal>;
}
