import { Alert, Button, Descriptions, Form, Input, Modal } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ROUTES } from "../../../routes/routePaths";
import { studentClassPolicy } from "../../../services/studentClassPolicy.service";
import { useAuthStore } from "../../../stores/auth.store";
import { formatVND, REFUND_STATUS_LABELS } from "../../../types/payment";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

export default function TuitionRefundRequest({ paymentId, close, openCase }: { paymentId: string; close: () => void; openCase: (id: string) => void }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const preview = useQuery({ queryKey: ["student-tuition-refund", userId, paymentId], queryFn: () => studentClassPolicy.previewRefund(paymentId), retry: false });
  const request = useMutation({ mutationFn: (reason: string) => studentClassPolicy.requestRefund(paymentId, reason),
    onSuccess: (result) => { void client.invalidateQueries({ queryKey: ["student-refunds"] }); openCase(result.id); } });
  const item = preview.data;
  const error = preview.error || request.error;
  return <Modal open title="Đề nghị hoàn học phí" footer={null} onCancel={close} loading={preview.isPending}>
    {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể lập yêu cầu hoàn học phí cho giao dịch này.")} />}
    {item && <>
      <Descriptions className="mb-3" column={1}>
        <Descriptions.Item label="Học phí thực đóng">{formatVND(item.paid)}</Descriptions.Item>
        <Descriptions.Item label="Số tiền đề nghị hoàn">{formatVND(item.eligible)}</Descriptions.Item>
      </Descriptions>
      {item.parentStatus === "WAITING_LINK" && <Alert type="warning" showIcon title={
        <Link to={`${ROUTES.STUDENT.FAMILY}?refundPayment=${encodeURIComponent(paymentId)}`}>Liên kết phụ huynh để xác nhận yêu cầu hoàn</Link>
      } />}
      {item.parentStatus === "WAITING_VERIFICATION" && <Alert type="warning" showIcon title="Cần xác minh một phụ huynh có quyền xác nhận"
        action={<Link to={`${ROUTES.STUDENT.FAMILY}?refundPayment=${encodeURIComponent(paymentId)}`}>Xem liên kết</Link>} />}
      {item.existingId && <Alert className="mb-3" type="info" showIcon title={item.status && REFUND_STATUS_LABELS[item.status]}
        action={<Button size="small" onClick={() => openCase(item.existingId!)}>Xem hồ sơ</Button>} />}
      {item.canSubmit && <Form<{ reason: string }> layout="vertical" onFinish={({ reason }) => request.mutate(reason)}>
        <Form.Item name="reason" label="Lý do đề nghị hoàn học phí" rules={[{ required: true, whitespace: true }]}>
          <Input.TextArea rows={3} maxLength={1000} />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={request.isPending}>{item.existingId ? "Gửi lại cho phụ huynh" : "Gửi yêu cầu"}</Button>
      </Form>}
      {!item.existingId && item.eligible <= 0 && <Alert type="info" showIcon title="Giao dịch đã hết số tiền đủ điều kiện hoàn" />}
    </>}
  </Modal>;
}
