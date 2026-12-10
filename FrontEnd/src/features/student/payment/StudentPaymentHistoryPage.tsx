import { Alert, Card, Typography } from "antd";
import { Link } from "react-router-dom";
import { ROUTES } from "../../../routes/routePaths";

export default function StudentPaymentHistoryPage() {
  return <div className="mx-auto max-w-3xl space-y-4">
    <Typography.Title level={2}>Thanh toán &amp; Hoàn tiền</Typography.Title>
    <Card>
      <Alert type="info" showIcon title="Phụ huynh quản lý học phí"
        description="Bạn có thể thanh toán ngay khi đăng ký lớp. Phụ huynh đã liên kết xem lịch sử giao dịch và đề nghị hoàn học phí trong cổng phụ huynh."
        action={<Link to={ROUTES.STUDENT.FAMILY}>Xem liên kết phụ huynh</Link>} />
    </Card>
  </div>;
}
