import { useRef, useState, type ChangeEvent } from "react";
import { ArrowLeftOutlined, CameraOutlined, CheckCircleOutlined, IdcardOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Form, Input, Select, Space, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ROUTES } from "../../routes/routePaths";
import { teacherVerificationService } from "../../services/teacherVerification.service";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import EvidenceImage from "./EvidenceImage";
import {
  familyApi, familyKeys, relationLabels, sideLabels, time, verificationLabels,
  type Declaration, type EvidenceSide, type ParentRefundVerification,
} from "./familyApi";

type UploadState = { file?: File; key?: string; busy?: boolean; error?: string };
const options = Object.entries(relationLabels).map(([value, label]) => ({ value, label }));
const imageTypes = "image/jpeg,image/png,image/webp";
const phoneDigits = (value?: string | null) => value?.replace(/\D/g, "").replace(/^84/, "0") ?? "";

function EvidenceUpload({ studentId, side, stored, state, disabled, onUpload }: {
  studentId: string; side: EvidenceSide; stored: boolean; state: UploadState; disabled: boolean; onUpload: (file: File) => void;
}) {
  const userId = useAuthStore((store) => store.user?.userId);
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [showStored, setShowStored] = useState(false);
  const label = sideLabels[side];
  const existing = useQuery({
    queryKey: [...familyKeys, userId, "parent-evidence", studentId, side],
    queryFn: () => familyApi.parentEvidence(studentId, side),
    enabled: stored && showStored && !state.file,
    gcTime: 0,
  });
  const preview = state.file ?? existing.data;
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) onUpload(file);
  };
  const uploaded = Boolean(state.key || stored);
  return <div className="min-w-0 rounded-xl border border-dashed border-teal-200 bg-teal-50/40 p-4">
    <div className="mb-3 flex items-center justify-between gap-2">
      <Typography.Text strong>{label}</Typography.Text>
      {uploaded && !state.error && <Tag color="success" icon={<CheckCircleOutlined />} className="!me-0">Đã tải lên</Tag>}
    </div>
    <div className="mb-3 flex min-h-24 items-center justify-center rounded-lg bg-white text-teal-700">
      {preview ? <EvidenceImage className="h-28 max-w-full rounded-lg object-contain" image={preview} alt={label + " căn cước"} /> :
        <IdcardOutlined className="text-3xl" />}
    </div>
    <input ref={input} type="file" accept={imageTypes} className="sr-only" tabIndex={-1} aria-label={label + " căn cước"} disabled={disabled} onChange={choose} />
    <input ref={camera} type="file" accept={imageTypes} capture="environment" className="sr-only" tabIndex={-1}
      aria-label={"Chụp ảnh " + label.toLowerCase()} disabled={disabled} onChange={choose} />
    <Space wrap>
      {!disabled && <>
        <Button icon={<UploadOutlined />} loading={state.busy} onClick={() => input.current?.click()}>{uploaded ? "Thay ảnh" : "Chọn ảnh"}</Button>
        <Button icon={<CameraOutlined />} disabled={state.busy} onClick={() => camera.current?.click()}>Chụp ảnh</Button>
      </>}
      {stored && !state.file && !preview && <Button loading={existing.isFetching} onClick={() => setShowStored(true)}>Xem ảnh</Button>}
      {state.error && state.file && !disabled && <Button onClick={() => onUpload(state.file!)}>Tải lại ảnh</Button>}
    </Space>
    {state.busy && <p className="mt-2 text-sm" role="status">Đang tải ảnh…</p>}
    {(state.error || existing.error) && <p className="mt-2 text-sm text-red-700" role="alert">
      {state.error || getFriendlyErrorMessage(existing.error, "Không mở được ảnh.")}
    </p>}
    {!uploaded && disabled && <p className="m-0 text-sm text-slate-600">Chưa có ảnh</p>}
  </div>;
}

export default function ParentRefundVerificationPage() {
  const { studentId } = useParams();
  const [search] = useSearchParams();
  const requestId = search.get("request");
  const userId = useAuthStore((state) => state.user?.userId);
  const key = [...familyKeys, userId, "refund-verification", studentId];
  const query = useQuery({ queryKey: key, queryFn: () => familyApi.parentVerification(studentId!), refetchInterval: 10_000 });
  return <div className="mx-auto max-w-4xl space-y-4">
    <div className="flex flex-wrap items-center gap-4">
      <Link className="inline-flex items-center gap-2 font-medium text-teal-700" to={`/parent/children/${studentId}`}><ArrowLeftOutlined /> Thông tin của con</Link>
      {requestId && query.isSuccess && <Link className="font-medium text-teal-700"
        to={ROUTES.PARENT.REFUND.replace(":requestId", encodeURIComponent(requestId))}>Quay lại yêu cầu hoàn tiền</Link>}
    </div>
    <div>
      <Typography.Title level={2} className="!mb-1">Xác minh quyền hoàn tiền</Typography.Title>
      {query.data && <Typography.Text className="text-base">{query.data.student.fullName}</Typography.Text>}
    </div>
    {query.error && <Alert showIcon type="error" title={getFriendlyErrorMessage(query.error, "Không thể tải hồ sơ xác minh.")} />}
    {query.isPending && <Card loading />}
    {query.data && !query.error && <VerificationForm key={studentId} studentId={studentId!} status={query.data} />}
  </div>;
}

function VerificationForm({ studentId, status }: { studentId: string; status: ParentRefundVerification }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const key = [...familyKeys, userId, "refund-verification", studentId];
  const [form] = Form.useForm<Declaration>();
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState<string>();
  const [upload, setUpload] = useState<Record<EvidenceSide, UploadState>>({ FRONT: {}, BACK: {} });
  const [contactMessage, setContactMessage] = useState<string>();
  const [revision, setRevision] = useState(status.revision);
  const approved = status.stage === "APPROVED" || status.stage === "SANDBOX_APPROVED";
  const readOnly = approved || status.stage === "PENDING_REVIEW" || status.stage === "REJECTED";
  const uploadBusy = upload.FRONT.busy || upload.BACK.busy;
  const uploadError = upload.FRONT.error || upload.BACK.error;
  const evidenceComplete = (upload.FRONT.key || status.evidence.FRONT) && (upload.BACK.key || status.evidence.BACK);
  const phone = Form.useWatch("phone", form);
  const phoneChanged = phone !== undefined && phoneDigits(phone) !== phoneDigits(status.declaration.phone);
  const readyOtp = status.otp.requested && !phoneChanged;
  const sectionClass = "rounded-2xl border border-teal-100 bg-white shadow-sm";

  const uploadFile = async (side: EvidenceSide, file: File) => {
    setUpload((previous) => ({ ...previous, [side]: { ...previous[side], file, busy: true, error: undefined } }));
    try {
      const result = await teacherVerificationService.uploadPrivateFile("FAMILY_REFUND_IDENTITY", file);
      setUpload((previous) => ({ ...previous, [side]: { file, key: result.storageKey } }));
    } catch (error) {
      setUpload((previous) => ({ ...previous, [side]: { ...previous[side], busy: false,
        error: getFriendlyErrorMessage(error, "Không tải được ảnh. Hãy thử lại.") } }));
    }
  };
  const refresh = async () => {
    const latest = await client.fetchQuery({ queryKey: key, queryFn: () => familyApi.parentVerification(studentId) });
    setRevision(latest.revision);
  };
  const action = useMutation({
    mutationFn: async ({ values, kind }: { values: Declaration; kind: "OTP" | "SUBMIT" | "CONTACT" }) => {
      setContactMessage(undefined);
      const saved = await familyApi.saveDeclaration(studentId, {
        ...values, revision, frontKey: upload.FRONT.key, backKey: upload.BACK.key,
      });
      setRevision(saved.revision);
      client.setQueryData(key, saved);
      if (kind === "OTP") {
        setDemoCode(undefined);
        if (saved.contactIssue) {
          setContactMessage(saved.contactIssue.message);
          return;
        }
        const delivery = await familyApi.requestOtp(studentId);
        setDemoCode(delivery.demoCode);
        setCode("");
        await refresh();
        return;
      }
      const result = await familyApi.submitVerification(studentId, { revision: saved.revision,
        code: kind === "SUBMIT" ? code : undefined, requestContactReview: kind === "CONTACT" });
      setRevision(result.revision);
      client.setQueryData(key, result);
      if (kind === "SUBMIT" && result.defaultName && useAuthStore.getState().user?.userId === userId) {
        useAuthStore.getState().updateUser({ fullName: result.defaultName });
      }
      setCode("");
      setDemoCode(undefined);
      void client.invalidateQueries({ queryKey: [...familyKeys, userId, "parent"] });
      void client.invalidateQueries({ queryKey: [...familyKeys, userId, "child", studentId] });
      void client.invalidateQueries({ queryKey: [...familyKeys, userId, "child-actions", studentId] });
    },
  });
  const start = (kind: "OTP" | "SUBMIT" | "CONTACT") => {
    void form.validateFields().then((values) => action.mutate({ values, kind })).catch(() => {});
  };
  const showContact = Boolean(status.contactIssue && status.stage !== "CONTACT_REVIEW" && !readOnly);

  return <>
    <ol aria-label="Các bước xác minh" className="m-0 flex list-none flex-wrap gap-2 p-0 text-sm font-semibold text-teal-900 sm:gap-5">
      {["Thông tin", "Căn cước", "OTP"].map((label, index) => <li className="flex items-center gap-2" key={label}>
        <span className="grid size-7 place-items-center rounded-full bg-teal-100">{index + 1}</span>{label}
      </li>)}
    </ol>
    {status.stage !== "NOT_SUBMITTED" && !(status.otpSandbox && status.stage === "CONTACT_REVIEW") && <Alert showIcon
      type={approved ? "success" : status.stage === "REJECTED" ? "error" : "info"}
      title={verificationLabels[status.stage]} description={status.decisionNote} />}
    {action.isError && <Alert showIcon type="error" title={getFriendlyErrorMessage(action.error, "Không thể xử lý hồ sơ xác minh.")} />}
    <Form form={form} layout="vertical" className="space-y-4"
      initialValues={{ ...status.declaration, fullName: status.declaration.fullName ?? status.defaultName ?? undefined,
        relationship: status.declaration.relationship ?? undefined, phone: status.declaration.phone ?? undefined }}
      onFinish={(values) => action.mutate({ values, kind: "SUBMIT" })}>
      <Card size="small" title="Thông tin phụ huynh" className={sectionClass}>
        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Form.Item className="!mb-0" name="fullName" label="Họ tên theo căn cước" rules={[{ required: true, whitespace: true, message: "Nhập họ tên theo căn cước." }]}>
            <Input autoComplete="name" maxLength={120} disabled={readOnly || action.isPending} />
          </Form.Item>
          <Form.Item className="!mb-0" name="relationship" label="Quan hệ với con" rules={[{ required: true, message: "Chọn quan hệ với con." }]}>
            <Select options={options} virtual={false} placeholder="Chọn quan hệ" disabled={readOnly || action.isPending} />
          </Form.Item>
          <Form.Item className="!mb-0" name="phone" label="Số điện thoại liên hệ" rules={[{ required: true, whitespace: true, message: "Nhập số điện thoại liên hệ." }]}>
            <Input type="tel" autoComplete="tel" maxLength={24} disabled={readOnly || action.isPending} />
          </Form.Item>
        </div>
      </Card>
      <Card size="small" title="Căn cước của phụ huynh" className={sectionClass}>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["FRONT", "BACK"] as const).map((side) => <EvidenceUpload key={side} studentId={studentId} side={side}
            stored={status.evidence[side]} state={upload[side]} disabled={readOnly || action.isPending} onUpload={(file) => void uploadFile(side, file)} />)}
        </div>
      </Card>
      <Card size="small" title={status.otpSandbox ? "Xác thực số điện thoại · Sandbox" : "Xác thực số điện thoại"} className={sectionClass}>
        {status.otp.verifiedAt && readOnly ? <Tag color="success">
          {status.otpSandbox ? "Đã nhập đúng OTP sandbox lúc" : "Đã xác thực lúc"} {time(status.otp.verifiedAt)}
        </Tag> :
          <div className="space-y-3">
            {!readOnly && <>
              <div className="flex flex-wrap items-center gap-3">
                <Typography.Text>{status.otpSandbox ?
                  (readyOtp ? `OTP sandbox cho số ${status.otp.phoneMasked}` : "Mã OTP sandbox sẽ hiển thị trên trang sau khi bạn yêu cầu.") :
                  (readyOtp ? `Mã đã được gửi đến ${status.otp.phoneMasked}` : "Mã OTP được gửi đến số đã xác minh trong hồ sơ học sinh.")}</Typography.Text>
                <Button loading={action.isPending && action.variables?.kind === "OTP"} disabled={uploadBusy || action.isPending}
                  onClick={() => start("OTP")}>{readyOtp ? "Gửi lại mã" : "Nhận mã OTP"}</Button>
              </div>
              {readyOtp && <div>
                <label htmlFor="family-otp" className="mb-1 block font-medium">Mã OTP</label>
                <Input id="family-otp" className="!max-w-44 tracking-widest" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric" autoComplete="one-time-code" placeholder="Nhập mã OTP" disabled={action.isPending} />
              </div>}
              {readyOtp && demoCode && <Alert type="info" showIcon
                title={`Mã OTP ${status.otpSandbox ? "sandbox" : "demo"} · ${demoCode}`} />}
            </>}
            {(contactMessage || status.contactIssue) && <Alert type="warning" showIcon title={contactMessage || status.contactIssue?.message} />}
            {showContact && <Button loading={action.isPending && action.variables?.kind === "CONTACT"} disabled={uploadBusy || action.isPending}
              onClick={() => start("CONTACT")}>Gửi yêu cầu kiểm tra</Button>}
          </div>}
      </Card>
      {!readOnly && <Button type="primary" size="large" htmlType="submit" className="w-full sm:w-auto"
        loading={action.isPending && action.variables?.kind === "SUBMIT"}
        disabled={Boolean(uploadBusy || uploadError || !evidenceComplete || !readyOtp || code.length !== 6 || action.isPending)}>
        Xác thực và gửi hồ sơ
      </Button>}
    </Form>
  </>;
}
