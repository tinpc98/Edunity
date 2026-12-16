import { Tag } from "antd";
import type { NominationStatus } from "../../../services/scholarshipNomination.service";

const presentation: Record<NominationStatus, [string, string]> = {
  NOT_STARTED: ["Chưa lập danh sách", "default"],
  IN_PREPARATION: ["Đang lập danh sách", "cyan"],
  SUBMITTED: ["Đã gửi danh sách", "blue"],
  ADMIN_REVIEWING: ["Admin đang kiểm tra", "processing"],
  REVISION_REQUIRED: ["Yêu cầu chỉnh sửa", "warning"],
  ACCEPTED: ["Đã được chấp nhận", "success"],
  CAMPAIGN_LOCKED: ["Đã chốt toàn chiến dịch", "purple"],
  AWARDED: ["Đã cấp học bổng", "success"],
};

export function NominationStatusTag({ status }: { status: NominationStatus }) {
  const [label, color] = presentation[status];
  return <Tag color={color}>{label}</Tag>;
}
