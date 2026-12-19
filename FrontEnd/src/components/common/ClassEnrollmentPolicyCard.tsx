import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Card, Collapse, DatePicker, Input, Modal, Tag } from "antd";
import dayjs from "dayjs";
import { classKeys, classService } from "../../services/class.service";
import type { ClassModel, EnrollmentPlanAction } from "../../types/class";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { useNow } from "../../hooks/useNow";
import { usePermissions } from "../../features/family/permissions";

const actionLabels = {
  CONTINUE: "Tiếp tục dạy với sĩ số hiện tại",
  CANCEL: "Hủy lớp nếu thiếu sĩ số",
  RESCHEDULE: "Dời lịch và gia hạn tuyển sinh",
};
const statusLabels = {
  CHOSEN: "Đã chọn",
  PENDING: "Chờ Admin duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Đã từ chối",
  EXPIRED: "Đã hết hiệu lực",
};
const formatTime = (value: string | dayjs.Dayjs) => dayjs(value).format("HH:mm DD/MM/YYYY");

export default function ClassEnrollmentPolicyCard({ cls, admin = false }: { cls: ClassModel; admin?: boolean }) {
  const { can } = usePermissions();
  const canReschedule = can(admin ? "admin.schedule" : "teacher.schedule");
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [action, setAction] = useState<EnrollmentPlanAction | "APPROVE" | "REJECT" | null>(null);
  const [note, setNote] = useState("");
  const [first, setFirst] = useState<dayjs.Dayjs | null>(null);
  const [reviewingPlanId, setReviewingPlanId] = useState<string | null>(null);
  const policy = cls.enrollmentPolicy;
  const plan = cls.enrollmentPlan;
  const now = useNow(30000);
  const cutoffReached = Boolean(policy?.cutoff && dayjs(policy.cutoff).valueOf() <= now);
  const mutation = useMutation({
    mutationFn: async () => {
      if (action === "APPROVE" || action === "REJECT") {
        if (!reviewingPlanId) return;
        return classService.reviewEnrollmentPlan(cls.id, reviewingPlanId, { decision: action, reviewNote: note });
      }
      if (!action) return;
      return classService.chooseEnrollmentPlan(cls.id, {
        action, reason: note, proposedStartDate: first?.format("YYYY-MM-DD"),
      });
    },
    onSuccess: () => {
      message.success("Đã lưu phương án tuyển sinh.");
      setAction(null);
      void queryClient.invalidateQueries({ queryKey: classKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["teacher-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["teacher-tuition-refunds"] });
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Không lưu được phương án tuyển sinh.")),
  });
  if (!policy || cls.status === "IN_PROGRESS" || cls.status === "COMPLETED") return null;

  const open = (value: typeof action) => {
    setNote("");
    setFirst(null);
    setReviewingPlanId(plan?._id ?? null);
    setAction(value);
  };
  const confirmed = cls.enrollmentCancellation?.confirmedCount ?? policy.confirmedCount;
  const wasCancelledForLowEnrollment =
    cls.status === "CANCELLED" && cls.enrollmentCancellation?.reason === "LOW_ENROLLMENT";
  const proposedFirst = plan?.proposedFirstSessionAt;
  const rules = policy.policy;
  const originalFirst = policy.firstSessionAt ? dayjs(policy.firstSessionAt) : null;
  const selectedKickoff = first && originalFirst
    ? first.hour(originalFirst.hour()).minute(originalFirst.minute()).second(originalFirst.second()).millisecond(originalFirst.millisecond())
    : null;
  const selectedCutoff = selectedKickoff && rules ? selectedKickoff.subtract(rules.cutoffHours, "hour") : null;
  const selectedEnd = selectedKickoff && originalFirst && policy.lastSessionAt
    ? dayjs(policy.lastSessionAt).add(selectedKickoff.diff(originalFirst), "millisecond")
    : null;
  const completeRequest = Boolean(note.trim() && first?.isValid() && selectedKickoff?.isValid() && selectedCutoff?.isValid());
  const previewDelta = selectedKickoff && policy.firstSessionAt ? selectedKickoff.diff(dayjs(policy.firstSessionAt)) :
    plan?.status === "PENDING" && proposedFirst && plan.firstSessionAt ? dayjs(proposedFirst).diff(dayjs(plan.firstSessionAt)) : null;
  const preview = previewDelta && (cls.sessions ?? []).filter((item) => ["SCHEDULED", "WAITING"].includes(item.status));
  const dialogTitle = action === "APPROVE" ? "Duyệt dời lịch"
    : action === "REJECT" ? "Từ chối dời lịch"
      : action && actionLabels[action];

  const summaryStats = {
    minimumEnrollment: cls.minimumEnrollment ?? policy.minimumEnrollment,
    confirmedCount: confirmed,
    reservedCount: policy.reservedCount ?? cls.reservedCount ?? 0,
    availableCount: policy.availableCount ?? cls.seatsLeft,
    missingToStart: Math.max(0, (policy.minimumEnrollment || 0) - confirmed),
  };
  return (
    <Card title="Sĩ số tối thiểu và chốt tuyển sinh" className="mb-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-3">
        <div className="rounded-xl bg-[#F0FDFA] border border-[#99F6E4] px-3 py-2.5">
          <div className="text-xs text-slate-500">Đã xác nhận</div>
          <div className="text-base font-bold text-[#0F766E]">
            {confirmed}/{policy.minimumEnrollment} học sinh
          </div>
        </div>
        <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2.5">
          <div className="text-xs text-slate-500">Đang giữ chỗ (10 phút)</div>
          <div className="text-base font-bold text-amber-700">{summaryStats.reservedCount} học sinh</div>
        </div>
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5">
          <div className="text-xs text-slate-500">Chỗ còn trống</div>
          <div className="text-base font-bold text-slate-800">
            {summaryStats.availableCount}/{cls.capacity}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5">
          <div className="text-xs text-slate-500">Sĩ số tối đa</div>
          <div className="text-base font-bold text-slate-800">{cls.capacity} học sinh</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {cls.status === "OPEN" && (
          <Tag color={policy.underfilledAtCutoff ? "processing" : confirmed >= policy.minimumEnrollment ? "success" : "warning"}>
            {policy.underfilledAtCutoff
              ? "Chờ xử lý thiếu sĩ số"
              : confirmed >= policy.minimumEnrollment
                ? "Đủ điều kiện khai giảng"
                : "Chưa đủ sĩ số khai giảng"}
          </Tag>
        )}
        {cls.status === "OPEN" && !policy.underfilledAtCutoff && summaryStats.missingToStart > 0 && (
          <span className="text-amber-800 font-medium">
            Cần thêm {summaryStats.missingToStart} học sinh đăng ký thành công để đủ điều kiện khai giảng.
          </span>
        )}
        {Boolean(policy.pendingConfirmations) && <span>{policy.pendingConfirmations} học sinh đang xác nhận lịch mới</span>}
        {policy.cutoff && <span>Hạn chốt tuyển sinh: <strong>{formatTime(policy.cutoff)}</strong></span>}
      </div>
      {policy.enrollmentCancellation && (
        <Alert
          className="mt-3"
          showIcon
          type="warning"
          title="Đã hủy lớp trước khai giảng do thiếu sĩ số"
          description={
            <div className="text-xs space-y-1">
              <div>
                Sĩ số tại thời điểm chốt:{" "}
                <strong>
                  {policy.enrollmentCancellation.confirmedCount ?? confirmed}/{policy.minimumEnrollment} học sinh
                </strong>
                {policy.enrollmentCancellation.cancelledAt && (
                  <> · Thời điểm hủy: <strong>{formatTime(policy.enrollmentCancellation.cancelledAt)}</strong></>
                )}
              </div>
              {policy.enrollmentCancellation.choiceDeadlineAt && (
                <div>
                  Hạn cửa sổ chọn lớp/hoàn tiền 48 giờ:{" "}
                  <strong>{formatTime(policy.enrollmentCancellation.choiceDeadlineAt)}</strong>
                </div>
              )}
              {policy.choiceSummary && (
                <div className="flex flex-wrap gap-3 pt-0.5 text-slate-700">
                  <span>Đang chờ học sinh chọn: <strong>{policy.choiceSummary.pendingChoiceCount}</strong></span>
                  <span>Đã chuyển lớp: <strong>{policy.choiceSummary.transferredCount}</strong></span>
                  <span>
                    Đã chuyển hoàn tiền:{" "}
                    <strong>{policy.choiceSummary.refundSelectedCount + policy.choiceSummary.expiredAutoRefundCount}</strong>
                  </span>
                </div>
              )}
            </div>
          }
        />
      )}
      {!policy.enrollmentCancellation && wasCancelledForLowEnrollment && (
        <Alert className="mt-3" showIcon type="warning" title="Đã hủy lớp trước khai giảng do thiếu sĩ số" />
      )}
      {plan && (!policy.fixedMinimumPolicy || plan.action === "RESCHEDULE") && (
        <div className="mt-3 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{actionLabels[plan.action]}</span>
            <Tag color={plan.status === "PENDING" ? "processing" : "default"}>{statusLabels[plan.status]}</Tag>
          </div>
          {proposedFirst && <p className="m-0">Đề xuất buổi đầu lúc {formatTime(proposedFirst)}. {plan.proposedEnrollmentEnd && `Hạn chốt mới lúc ${formatTime(plan.proposedEnrollmentEnd)}.`}</p>}
          {plan.action === "RESCHEDULE" && <p className="m-0">Sĩ số khi gửi {plan.confirmedCount}/{plan.minimumEnrollment} học viên.</p>}
          {plan.reason && <p className="m-0">{plan.reason}</p>}
          {plan.reviewNote && <p className="m-0 text-slate-600">Ghi chú của Admin: {plan.reviewNote}</p>}
          {admin && plan.status === "PENDING" && preview && <Collapse items={[{ key: "preview", label: "Xem các buổi được dời",
            children: preview.map((item) => <p key={item._id ?? item.id}>{item.title} · {formatTime(item.startDatetime)} → {formatTime(dayjs(item.startDatetime).add(previewDelta!, "millisecond"))}</p>) }]} />}
        </div>
      )}
      {!admin && policy.canChoosePlan && (
        <div className="mt-3 space-y-3">
          <p className="text-slate-600">
            Lớp cần tối thiểu {policy.minimumEnrollment} học sinh đã xác nhận trước hạn chốt. Nếu vẫn thiếu sĩ số, lớp sẽ tự động hủy và áp dụng quy trình quyền lợi hiện có.
          </p>
          {policy.canReschedule && canReschedule && (
            <Button onClick={() => open("RESCHEDULE")}>
              Dời lịch khai giảng
            </Button>
          )}
        </div>
      )}
      {admin && canReschedule && cls.status === "OPEN" && plan?.status === "PENDING" && policy.canReviewPlan && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button danger onClick={() => open("REJECT")}>Từ chối dời lịch</Button>
          <Button type="primary" onClick={() => open("APPROVE")}>Duyệt dời lịch</Button>
        </div>
      )}
      <Modal
        title={dialogTitle}
        open={action !== null}
        onCancel={() => !mutation.isPending && setAction(null)}
        onOk={() => mutation.mutate()}
        okText="Xác nhận"
        cancelText="Đóng"
        confirmLoading={mutation.isPending}
        okButtonProps={{ danger: action === "CANCEL" || action === "REJECT", disabled:
          (action === "RESCHEDULE" && (!completeRequest || !canReschedule || !policy.canReschedule)) ||
          (action === "APPROVE" && !policy.canReviewPlan) || (action === "REJECT" && (!note.trim() || !policy.canReviewPlan)) }}
      >
        {action === "RESCHEDULE" && (
          <div className="mb-3 grid gap-2">
            <label>Ngày khai giảng hiện tại</label>
            <p className="m-0">{originalFirst ? formatTime(originalFirst) : "Đang cập nhật"}</p>
            <label htmlFor="class-first-date">Ngày khai giảng mới</label>
            <DatePicker
              id="class-first-date"
              format="DD/MM/YYYY"
              value={first}
              disabledDate={(value) => {
                if (!originalFirst || !rules) return true;
                const kickoff = value.hour(originalFirst.hour()).minute(originalFirst.minute()).second(originalFirst.second());
                return value.startOf("day").valueOf() <= originalFirst.startOf("day").valueOf() ||
                  kickoff.subtract(rules.cutoffHours, "hour").valueOf() < now + rules.responseHours * 60 * 60 * 1000;
              }}
              onChange={setFirst}
            />
            <p className="m-0">Giờ học giữ nguyên: {originalFirst?.format("HH:mm") || "Đang cập nhật"}</p>
            <label>Hạn tuyển sinh mới</label>
            <p className="m-0">{selectedCutoff ? formatTime(selectedCutoff) : "Tự tính theo buổi đầu tiên mới"}</p>
            <label>Ngày kết thúc mới</label>
            <p className="m-0">{selectedEnd ? formatTime(selectedEnd) : "Tự tính theo lịch các buổi học"}</p>
            <p className="m-0">Các buổi học được dời đồng bộ, giữ nguyên giờ, thời lượng, số buổi và học phí. Học viên có {rules?.responseHours ?? 48} giờ để phản hồi.</p>
          </div>
        )}
        {action === "CANCEL" && (
          <p>{cutoffReached ? "Lớp sẽ được hủy và học viên sẽ nhận thông báo." : "Lớp sẽ được hủy tại thời điểm chốt nếu vẫn thiếu học viên xác nhận."}</p>
        )}
        <Input.TextArea value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000}
          aria-label="Lý do hoặc ghi chú" placeholder={action === "RESCHEDULE" || action === "REJECT" ? "Nhập lý do" : "Ghi chú (không bắt buộc)"} />
      </Modal>
    </Card>
  );
}
