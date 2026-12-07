import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  Modal,
  Descriptions,
  Tag,
  Table,
  Button,
  Alert,
  Form,
  Input,
  Radio,
  Row,
  Col,
  Statistic,
  Space,
  Typography,
  Empty,
  Divider,
} from "antd";
import {
  HistoryOutlined,
  EyeOutlined,
  SwapOutlined,
  CheckCircleOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import type {
  RankedCandidate,
  RecommendedReplacementCandidate,
  SelectionAdjustmentAction,
  SelectionAdjustmentReasonOption,
  StudentScholarshipHistorySummary,
} from "../../../../types/scholarshipAward";
import {
  SELECTION_STATUS_LABELS,
  SELECTION_STATUS_COLORS,
  SELECTION_ADJUSTMENT_REASONS,
} from "../../../../types/scholarshipAward";
import { HARDSHIP_CATEGORY_LABELS } from "../../../../types/dossierVerification";
import { formatGradeLevelVN } from "../../../../types/verificationAssignment";
import { humanizePriorityText } from "../../../../utils/priorityDisplay";
import { ROUTES } from "../../../../routes/routePaths";

const { Text } = Typography;
const { TextArea } = Input;

const SCHOLARSHIP_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Đang hiệu lực",
  EXHAUSTED: "Đã sử dụng hết",
  EXPIRED: "Hết hạn",
  REVOKED: "Đã thu hồi",
};

const SCHOLARSHIP_STATUS_COLORS: Record<string, string> = {
  ACTIVE: "success",
  EXHAUSTED: "default",
  EXPIRED: "warning",
  REVOKED: "error",
};

interface CandidateDossierModalProps {
  candidate: RankedCandidate | null;
  onClose: () => void;
  onOpenHistory: (candidate: RankedCandidate) => void;
}

export const CandidateDossierModal: React.FC<CandidateDossierModalProps> = ({
  candidate,
  onClose,
  onOpenHistory,
}) => {
  if (!candidate) return null;

  const history = candidate.scholarshipHistory;

  return (
    <Modal
      open={Boolean(candidate)}
      onCancel={onClose}
      width={780}
      title={
        <span className="font-bold text-slate-800 flex items-center gap-2">
          <FileTextOutlined className="text-teal-600" />
          Chi tiết hồ sơ xét chọn — {candidate.applicationCode}
        </span>
      }
      footer={
        <Space wrap>
          <Button
            icon={<HistoryOutlined />}
            onClick={() => {
              onClose();
              onOpenHistory(candidate);
            }}
          >
            Xem lịch sử học bổng ({history?.totalReceivedCount || 0})
          </Button>
          <Link
            to={ROUTES.ADMIN.SCHOLARSHIP_APPLICATION_REVIEW.replace(
              ":applicationId",
              candidate.applicationId
            )}
          >
            <Button type="default" icon={<EyeOutlined />}>
              Mở trang hồ sơ đầy đủ
            </Button>
          </Link>
          <Button
            type="primary"
            className="bg-teal-600 hover:bg-teal-700"
            onClick={onClose}
          >
            Đóng
          </Button>
        </Space>
      }
    >
      <div className="space-y-4">
        <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
          <Descriptions.Item label="Thứ hạng hệ thống">
            <Tag color="gold" className="font-bold">#{candidate.rank}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Điểm ưu tiên chính thức">
            <span className="font-bold text-teal-700">
              {candidate.primaryScore} điểm
              {candidate.tieBreakScore > 0 ? ` (+${candidate.tieBreakScore} tiêu chí phụ)` : ""}
            </span>
          </Descriptions.Item>
          <Descriptions.Item label="Họ và tên">{candidate.studentFullName}</Descriptions.Item>
          <Descriptions.Item label="Mã hồ sơ">{candidate.applicationCode}</Descriptions.Item>
          <Descriptions.Item label="Trường học">
            {candidate.schoolName || "—"} ({formatGradeLevelVN(candidate.gradeLevel)})
          </Descriptions.Item>
          <Descriptions.Item label="Địa bàn cư trú">
            {candidate.wardName ? `${candidate.wardName}, ` : ""}
            {candidate.provinceName || "—"}
          </Descriptions.Item>
          <Descriptions.Item label="Đơn vị xác minh">{candidate.organizationName || "—"}</Descriptions.Item>
          <Descriptions.Item label="Trạng thái xét chọn">
            <Space size={4} wrap>
              <Tag color={SELECTION_STATUS_COLORS[candidate.selectionStatus]}>
                {SELECTION_STATUS_LABELS[candidate.selectionStatus]}
              </Tag>
              <Tag
                className={
                  candidate.isAdminAdjusted
                    ? "!bg-amber-50 !text-amber-700 !border-amber-200"
                    : "!bg-teal-50 !text-teal-700 !border-teal-200"
                }
              >
                {candidate.isAdminAdjusted ? "Admin điều chỉnh" : "Hệ thống đề xuất"}
              </Tag>
            </Space>
          </Descriptions.Item>
          {candidate.adjustment && (
            <Descriptions.Item label="Lý do điều chỉnh" span={2}>
              <div>
                <span className="font-medium text-slate-800">{candidate.adjustment.reasonText}</span>
                <span className="text-xs text-slate-400 ml-2">
                  ({candidate.adjustment.adjustedByName} ·{" "}
                  {new Date(candidate.adjustment.adjustedAt).toLocaleString("vi-VN")})
                </span>
              </div>
            </Descriptions.Item>
          )}
          <Descriptions.Item label="Kết luận xác minh" span={2}>
            {candidate.conclusionReason || "Đủ điều kiện tham gia xét chọn học bổng."}
          </Descriptions.Item>
        </Descriptions>

        {(candidate.verifiedHardshipCategories || []).length > 0 && (
          <div>
            <div className="text-xs font-bold uppercase text-slate-500 mb-1.5">
              Hoàn cảnh đã xác minh
            </div>
            <Space wrap>
              {(candidate.verifiedHardshipCategories || []).map((h, idx) => {
                const key = h.categoryKey || h.categoryCode || "";
                return (
                  <Tag key={`${key}-${idx}`} color="green">
                    {HARDSHIP_CATEGORY_LABELS[key] || key}
                    {h.notes ? ` — ${h.notes}` : ""}
                  </Tag>
                );
              })}
            </Space>
          </div>
        )}

        {(candidate.scoreBreakdown || []).length > 0 && (
          <div>
            <div className="text-xs font-bold uppercase text-slate-500 mb-1.5">
              Cơ cấu điểm ưu tiên (giữ nguyên không thay đổi khi điều chỉnh)
            </div>
            <div className="space-y-1.5">
              {candidate.scoreBreakdown.map((item, idx) => (
                <div
                  key={`${item.criterionCode}-${idx}`}
                  className="flex items-center justify-between text-xs bg-slate-50 border border-slate-200/70 rounded-lg px-3 py-2"
                >
                  <span className="text-slate-700">{humanizePriorityText(item.label)}</span>
                  <span className="font-bold text-teal-700">+{item.awardedPoints} điểm</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

interface ScholarshipHistoryTarget {
  studentName: string;
  applicationCode?: string;
  history: StudentScholarshipHistorySummary;
}

interface CandidateScholarshipHistoryModalProps {
  target: ScholarshipHistoryTarget | null;
  onClose: () => void;
}

export const CandidateScholarshipHistoryModal: React.FC<
  CandidateScholarshipHistoryModalProps
> = ({ target, onClose }) => {
  if (!target) return null;

  const { studentName, applicationCode, history } = target;
  const records = history?.records || [];

  return (
    <Modal
      open={Boolean(target)}
      onCancel={onClose}
      width={860}
      title={
        <span className="font-bold text-slate-800 flex items-center gap-2">
          <HistoryOutlined className="text-teal-600" />
          Lịch sử nhận học bổng — {studentName}
          {applicationCode ? ` (${applicationCode})` : ""}
        </span>
      }
      footer={[
        <Button
          key="close"
          type="primary"
          className="bg-teal-600 hover:bg-teal-700"
          onClick={onClose}
        >
          Đóng
        </Button>,
      ]}
    >
      <div className="space-y-4">
        <Row gutter={[12, 12]}>
          <Col xs={12} sm={6}>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <Statistic
                title={<span className="text-xs text-slate-500">Số lần đã nhận</span>}
                value={history.totalReceivedCount}
                suffix="lần"
                valueStyle={{ color: "#0f172a", fontSize: 18, fontWeight: 700 }}
              />
            </div>
          </Col>
          <Col xs={12} sm={6}>
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
              <Statistic
                title={<span className="text-xs text-slate-500">Tổng giá trị đã nhận</span>}
                value={history.totalReceivedAmount}
                formatter={(val) => Number(val || 0).toLocaleString("vi-VN")}
                suffix="đ"
                valueStyle={{ color: "#0f766e", fontSize: 18, fontWeight: 700 }}
              />
            </div>
          </Col>
          <Col xs={12} sm={6}>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500 mb-1">Nhận gần nhất</div>
              <div className="text-sm font-bold text-slate-800">
                {history.latestReceivedAt
                  ? new Date(history.latestReceivedAt).toLocaleDateString("vi-VN")
                  : "Chưa có"}
              </div>
              {history.latestCampaignTitle && (
                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                  {history.latestCampaignTitle}
                </div>
              )}
            </div>
          </Col>
          <Col xs={12} sm={6}>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <Statistic
                title={<span className="text-xs text-slate-500">Số dư còn lại</span>}
                value={history.totalRemainingBalance}
                formatter={(val) => Number(val || 0).toLocaleString("vi-VN")}
                suffix="đ"
                valueStyle={{ color: "#059669", fontSize: 18, fontWeight: 700 }}
              />
            </div>
          </Col>
        </Row>

        <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <Table
            size="small"
            scroll={{ x: "max-content" }}
            dataSource={records}
            rowKey="scholarshipId"
            pagination={records.length > 8 ? { pageSize: 8 } : false}
            locale={{
              emptyText: (
                <Empty description="Học sinh chưa từng nhận học bổng ở các chiến dịch trước." />
              ),
            }}
            columns={[
              {
                title: "Chiến dịch",
                dataIndex: "campaignTitle",
                key: "campaignTitle",
                width: 220,
                render: (title: string, r) => (
                  <div>
                    <div className="font-semibold text-slate-800">{title}</div>
                    {r.applicationCode && (
                      <div className="text-[11px] text-slate-500">Hồ sơ: {r.applicationCode}</div>
                    )}
                  </div>
                ),
              },
              {
                title: "Mã học bổng",
                dataIndex: "code",
                key: "code",
                width: 130,
                render: (code: string | null) => (
                  <span className="font-mono text-xs">{code || "—"}</span>
                ),
              },
              {
                title: "Giá trị cấp",
                dataIndex: "allocatedAmount",
                key: "allocatedAmount",
                width: 125,
                align: "right",
                render: (val: number) => (
                  <span className="font-semibold text-slate-800 whitespace-nowrap">
                    {Number(val || 0).toLocaleString("vi-VN")} đ
                  </span>
                ),
              },
              {
                title: "Số dư còn lại",
                dataIndex: "remainingAmount",
                key: "remainingAmount",
                width: 125,
                align: "right",
                render: (val: number) => (
                  <span className="font-semibold text-teal-700 whitespace-nowrap">
                    {Number(val || 0).toLocaleString("vi-VN")} đ
                  </span>
                ),
              },
              {
                title: "Ngày nhận",
                dataIndex: "grantedAt",
                key: "grantedAt",
                width: 115,
                render: (d: string | null) =>
                  d ? new Date(d).toLocaleDateString("vi-VN") : "—",
              },
              {
                title: "Trạng thái",
                dataIndex: "status",
                key: "status",
                width: 130,
                render: (st: string) => (
                  <Tag color={SCHOLARSHIP_STATUS_COLORS[st] || "default"}>
                    {SCHOLARSHIP_STATUS_LABELS[st] || st}
                  </Tag>
                ),
              },
            ]}
          />
        </div>
      </div>
    </Modal>
  );
};

interface AdjustSelectionReasonModalProps {
  open: boolean;
  candidate: RankedCandidate | null;
  action: "MOVE_TO_WAITLIST" | "EXCLUDE_THIS_ROUND";
  reasonOptions?: SelectionAdjustmentReasonOption[];
  suggestedReplacement?: RecommendedReplacementCandidate | null;
  loading: boolean;
  onCancel: () => void;
  onSubmit: (values: { reasonCode: string; reasonText: string }) => void;
}

export const AdjustSelectionReasonModal: React.FC<AdjustSelectionReasonModalProps> = ({
  open,
  candidate,
  action,
  reasonOptions = SELECTION_ADJUSTMENT_REASONS,
  suggestedReplacement,
  loading,
  onCancel,
  onSubmit,
}) => {
  const [form] = Form.useForm();
  const hasPrior = (candidate?.scholarshipHistory?.totalReceivedCount || 0) > 0;
  const defaultCode = hasPrior ? "RECEIVED_RECENT_SCHOLARSHIP" : "VOLUNTARY_YIELD";
  const defaultOpt = reasonOptions.find((o) => o.code === defaultCode) || reasonOptions[0];
  const [selectedCode, setSelectedCode] = useState<string>(defaultOpt?.code || "OTHER");

  if (!candidate) return null;

  const isExclude = action === "EXCLUDE_THIS_ROUND";
  const titleText = isExclude
    ? "Không lựa chọn học sinh trong đợt này"
    : "Chuyển học sinh sang danh sách dự phòng";

  return (
    <Modal
      open={open}
      onCancel={onCancel}
      onOk={() => form.submit()}
      afterOpenChange={(isOpen) => {
        if (isOpen && candidate) {
          const code = defaultOpt?.code || "OTHER";
          setSelectedCode(code);
          form.setFieldsValue({
            reasonCode: code,
            reasonText: defaultOpt && code !== "OTHER" ? defaultOpt.label : "",
          });
        }
      }}
      confirmLoading={loading}
      width={620}
      title={
        <span className="font-bold text-slate-800 flex items-center gap-2">
          <SwapOutlined className="text-teal-600" />
          {titleText}
        </span>
      }
      okText={isExclude ? "Xác nhận không chọn đợt này" : "Xác nhận chuyển sang dự phòng"}
      cancelText="Hủy bỏ"
      okButtonProps={{
        className: isExclude ? undefined : "bg-teal-600 hover:bg-teal-700",
        danger: isExclude,
      }}
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-slate-900">{candidate.studentFullName}</span>
              <span className="text-xs text-slate-500 ml-2">({candidate.applicationCode})</span>
            </div>
            <Space size={6}>
              <Tag color="gold" className="font-bold">Hạng #{candidate.rank}</Tag>
              <Tag className="!bg-teal-50 !text-teal-700 !border-teal-200 font-semibold">
                {candidate.primaryScore} điểm
              </Tag>
            </Space>
          </div>
          {(candidate.scholarshipHistory?.totalReceivedCount || 0) > 0 && (
            <div className="text-xs text-slate-600 mt-1.5">
              Lịch sử: Đã nhận{" "}
              <strong>{candidate.scholarshipHistory?.totalReceivedCount} lần</strong> (tổng{" "}
              {Number(candidate.scholarshipHistory?.totalReceivedAmount || 0).toLocaleString("vi-VN")} đ
              {candidate.scholarshipHistory?.latestReceivedAt
                ? `, gần nhất ${new Date(candidate.scholarshipHistory.latestReceivedAt).toLocaleDateString("vi-VN")}`
                : ""}
              ).
            </div>
          )}
        </div>

        <Form
          form={form}
          layout="vertical"
          onFinish={(vals) => onSubmit({ reasonCode: vals.reasonCode, reasonText: vals.reasonText })}
        >
          <Form.Item
            name="reasonCode"
            label={<span className="font-semibold text-slate-700">Lý do gợi ý</span>}
            rules={[{ required: true, message: "Vui lòng chọn lý do" }]}
          >
            <Radio.Group
              className="w-full"
              onChange={(e) => {
                const code = e.target.value as string;
                setSelectedCode(code);
                const opt = reasonOptions.find((o) => o.code === code);
                if (code === "OTHER") {
                  form.setFieldValue("reasonText", "");
                } else if (opt) {
                  form.setFieldValue("reasonText", opt.label);
                }
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {reasonOptions.map((opt) => (
                  <Radio
                    key={opt.code}
                    value={opt.code}
                    className={`!m-0 border rounded-lg px-3 py-2 text-xs ${
                      selectedCode === opt.code
                        ? "border-teal-500 bg-teal-50/50"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    {opt.label}
                  </Radio>
                ))}
              </div>
            </Radio.Group>
          </Form.Item>

          <Form.Item
            name="reasonText"
            label={<span className="font-semibold text-slate-700">Nội dung lý do chi tiết (bắt buộc)</span>}
            rules={[
              { required: true, message: "Vui lòng nhập lý do điều chỉnh" },
              { min: 3, message: "Lý do điều chỉnh phải có ít nhất 3 ký tự" },
            ]}
          >
            <TextArea
              rows={3}
              maxLength={500}
              placeholder="Ghi rõ căn cứ hoặc lý do điều chỉnh để lưu lịch sử kiểm tra..."
            />
          </Form.Item>
        </Form>

        {suggestedReplacement && (
          <Alert
            type="info"
            showIcon
            className="rounded-xl text-xs border-teal-200 bg-teal-50/60"
            message="Đề xuất tự động sau khi trống suất"
            description={`Sau khi xác nhận, hệ thống sẽ đề xuất ứng viên dự phòng thứ hạng cao nhất (#${suggestedReplacement.rank} ${suggestedReplacement.studentFullName} — ${suggestedReplacement.primaryScore} điểm) để bạn quyết định thay thế.`}
          />
        )}
      </div>
    </Modal>
  );
};

interface ConfirmReplacementModalProps {
  open: boolean;
  candidate: RankedCandidate | RecommendedReplacementCandidate | null;
  action: Extract<SelectionAdjustmentAction, "PROMOTE_FROM_WAITLIST" | "RESTORE_TO_SELECTED">;
  awardAmountPerStudent: number;
  selectedCount: number;
  maxSelectableSlots: number;
  loading: boolean;
  onCancel: () => void;
  onConfirm: (note: string) => void;
}

export const ConfirmReplacementModal: React.FC<ConfirmReplacementModalProps> = ({
  open,
  candidate,
  action,
  awardAmountPerStudent,
  selectedCount,
  maxSelectableSlots,
  loading,
  onCancel,
  onConfirm,
}) => {
  const defaultNote =
    action === "PROMOTE_FROM_WAITLIST"
      ? "Xác nhận bổ sung ứng viên dự phòng thứ hạng cao nhất vào suất học bổng còn trống"
      : "Khôi phục ứng viên vào danh sách được chọn nhận học bổng";
  const [note, setNote] = useState(defaultNote);

  if (!candidate) return null;

  const isRestore = action === "RESTORE_TO_SELECTED";
  const nextSelected = selectedCount + 1;
  const nextTotalBudget = nextSelected * awardAmountPerStudent;
  const history = candidate.scholarshipHistory;

  return (
    <Modal
      open={open}
      onCancel={onCancel}
      onOk={() => onConfirm(note.trim())}
      afterOpenChange={(isOpen) => {
        if (isOpen) {
          setNote(defaultNote);
        }
      }}
      confirmLoading={loading}
      width={600}
      title={
        <span className="font-bold text-teal-800 flex items-center gap-2">
          <CheckCircleOutlined className="text-teal-600" />
          {isRestore
            ? "Xác nhận khôi phục vào danh sách được chọn"
            : "Xác nhận thay thế suất học bổng còn trống"}
        </span>
      }
      okText={isRestore ? "Xác nhận khôi phục" : "Xác nhận chọn thay thế"}
      cancelText={isRestore ? "Hủy bỏ" : "Để trống suất / Chọn sau"}
      okButtonProps={{ className: "bg-teal-600 hover:bg-teal-700" }}
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900 text-base">{candidate.studentFullName}</div>
              <div className="text-xs text-slate-600">
                Mã hồ sơ: {candidate.applicationCode} ·{" "}
                {candidate.schoolName || "—"} ({formatGradeLevelVN(candidate.gradeLevel)})
              </div>
            </div>
            <Space>
              <Tag color="gold" className="font-bold">Hạng #{candidate.rank}</Tag>
              <Tag className="!bg-teal-100 !text-teal-800 !border-teal-300 font-bold">
                {candidate.primaryScore} điểm
              </Tag>
            </Space>
          </div>

          <Divider className="my-2" />

          <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
            <div>
              Đơn vị xác minh: <strong className="text-slate-800">{candidate.organizationName || "—"}</strong>
            </div>
            <div>
              Lịch sử học bổng:{" "}
              <strong className="text-slate-800">
                {(history?.totalReceivedCount || 0) > 0
                  ? `${history?.totalReceivedCount} lần (${Number(history?.totalReceivedAmount || 0).toLocaleString("vi-VN")} đ)`
                  : "Chưa từng nhận"}
              </strong>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
          <div className="font-semibold text-slate-800">Dự toán sau khi xác nhận:</div>
          <div className="text-slate-600">
            Số suất được chọn: <strong>{selectedCount}</strong> →{" "}
            <strong className="text-teal-700">{nextSelected} / {maxSelectableSlots} suất</strong>
          </div>
          <div className="text-slate-600">
            Tổng ngân sách phân bổ: <strong className="text-teal-700">{nextTotalBudget.toLocaleString("vi-VN")} đ</strong>{" "}
            (+{awardAmountPerStudent.toLocaleString("vi-VN")} đ)
          </div>
        </div>

        <div>
          <Text className="text-xs font-semibold text-slate-700 block mb-1">
            Ghi chú điều chỉnh (lưu lịch sử):
          </Text>
          <TextArea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ghi chú xác nhận thay thế hoặc khôi phục lựa chọn..."
          />
        </div>
      </div>
    </Modal>
  );
};
