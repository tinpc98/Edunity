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
  const [cutoff, setCutoff] = useState<dayjs.Dayjs | null>(null);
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
        action, reason: note, proposedFirstSessionAt: first?.toISOString(), proposedEnrollmentEnd: cutoff?.toISOString(),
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
    setCutoff(null);
    setReviewingPlanId(plan?._id ?? null);
    setAction(value);
  };
  const confirmed = cls.enrollmentCancellation?.confirmedCount ?? policy.confirmedCount;
  const proposedFirst = plan?.proposedFirstSessionAt;
  const completeRequest = Boolean(note.trim() && first?.isValid() && cutoff?.isValid());
  const rules = policy.policy;
  const previewDelta = first && policy.firstSessionAt ? first.diff(dayjs(policy.firstSessionAt)) :
    plan?.status === "PENDING" && proposedFirst && plan.firstSessionAt ? dayjs(proposedFirst).diff(dayjs(plan.firstSessionAt)) : null;
  const preview = previewDelta && (cls.sessions ?? []).filter((item) => ["SCHEDULED", "WAITING"].includes(item.status));
  const dialogTitle = action === "APPROVE" ? "Duyệt dời lịch"
    : action === "REJECT" ? "Từ chối dời lịch"
      : action && actionLabels[action];

  return (
    <Card title="Sĩ số tối thiểu và chốt tuyển sinh" className="mb-5">
      <div className="flex flex-wrap items-center gap-3">
        <strong>{confirmed}/{cls.capacity} học viên hợp lệ</strong>
        <span>Tối thiểu {policy.minimumEnrollment} học viên</span>
        {cls.status === "OPEN" && Boolean(policy.missingCount) && <span>Cần thêm {policy.missingCount} học viên</span>}
        {Boolean(policy.pendingConfirmations) && <span>{policy.pendingConfirmations} học viên đang xác nhận lịch mới</span>}
        {cls.status === "OPEN" && (
          <Tag color={confirmed >= policy.minimumEnrollment ? "success" : "warning"}>
            {confirmed >= policy.minimumEnrollment ? "Đủ sĩ số" : "Thiếu sĩ số"}
          </Tag>
        )}
        {policy.cutoff && <span>Chốt tuyển sinh lúc {formatTime(policy.cutoff)}</span>}
      </div>
      {cls.enrollmentCancellation && <Alert className="mt-3" showIcon type="warning" title="Đã hủy lớp trước khai giảng do thiếu sĩ số" />}
      {plan && (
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
        <>
          <p className="mt-3 text-slate-600">Nếu thiếu sĩ số khi chốt, lớp cần quyết định tiếp tục dạy với ít nhất một học viên hoặc lịch dời đã được duyệt trước hạn.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => open("CONTINUE")} disabled={!policy.canContinue}>Tiếp tục dạy</Button>
            {canReschedule && <Button onClick={() => open("RESCHEDULE")} disabled={!policy.canReschedule || cutoffReached || plan?.status === "PENDING"}>Đề nghị dời lịch và gia hạn</Button>}
            <Button danger onClick={() => open("CANCEL")}>{cutoffReached ? "Hủy lớp" : "Hủy nếu thiếu sĩ số lúc chốt"}</Button>
          </div>
        </>
      )}
      {admin && canReschedule && cls.status === "OPEN" && plan?.status === "PENDING" && !cutoffReached && (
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
          (action === "RESCHEDULE" && (!completeRequest || !canReschedule)) ||
          (action === "APPROVE" && !canReschedule) || (action === "REJECT" && (!note.trim() || !canReschedule)) }}
      >
        {action === "RESCHEDULE" && (
          <div className="mb-3 grid gap-2">
            <label htmlFor="class-first-date">Giờ khai giảng mới</label>
            <DatePicker id="class-first-date" showTime format="DD/MM/YYYY HH:mm" value={first}
              onChange={(value) => {
                setFirst(value);
                setCutoff(value && rules ? value.subtract(rules.cutoffHours, "hour") : null);
              }} />
            <label htmlFor="class-new-cutoff">Hạn tuyển sinh mới</label>
            <DatePicker id="class-new-cutoff" showTime format="DD/MM/YYYY HH:mm" value={cutoff} onChange={setCutoff} />
            <p className="m-0">Các buổi được dời cùng khoảng thời gian. Học phí và tổng số buổi giữ nguyên.</p>
            {rules && <p className="m-0">Dời tối đa {rules.maxDelayDays} ngày. Dành đủ {rules.responseHours} giờ để học viên xác nhận.</p>}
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
