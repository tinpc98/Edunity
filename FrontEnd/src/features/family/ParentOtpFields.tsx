import { useEffect, useState } from "react";
import { Alert, Button, Form, Input } from "antd";
import { useMutation } from "@tanstack/react-query";
import type { ParentOtpChallenge } from "./parentPhoneApi";

const errors: Record<string, string> = {
  PARENT_OTP_INVALID: "Mã hoặc phiên xác thực không hợp lệ. Kiểm tra mã và thử lại.",
  PARENT_OTP_RATE_LIMITED: "Bạn đã yêu cầu nhiều lần. Vui lòng chờ rồi thử lại.",
  PARENT_INVITATION_LIMIT: "Vui lòng chờ trước khi gửi lại lời mời.",
  PARENT_DELIVERY_UNAVAILABLE: "Dịch vụ tin nhắn chưa sẵn sàng. Vui lòng liên hệ Edunity.",
  PARENT_OTP_TERMINAL_UNAVAILABLE: "Hãy chạy backend development trong cửa sổ terminal để nhận mã.",
  PARENT_PHONE_NOT_REGISTERED: "Số điện thoại này chưa được khai báo trong hồ sơ phụ huynh.",
  PARENT_CREDENTIALS_INVALID: "Số điện thoại hoặc mật khẩu không chính xác.",
  PARENT_PHONE_CONFLICT: "Số này cần được Edunity kiểm tra trước khi sử dụng.",
  PARENT_LINK_CONFLICT: "Yêu cầu liên kết đã thay đổi hoặc cần Edunity hỗ trợ.",
  ACCOUNT_BLOCKED: "Tài khoản đang bị khóa. Vui lòng liên hệ Edunity.",
  PARENT_EMAIL_INDEX_MIGRATION_REQUIRED: "Tính năng đăng nhập bằng số điện thoại đang được Edunity chuẩn bị.",
  NOT_FOUND: "Yêu cầu này không còn khả dụng.",
};

export function ParentPhoneError({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as { code?: string; message?: string };
  return <Alert type="error" showIcon title={errors[e.code || ""] || (e.code === "VALIDATION_ERROR" ? e.message : "Chưa thực hiện được. Vui lòng thử lại.")} />;
}

export function ParentOtpFields({ request, verify, startLabel = "Nhận mã OTP", locked, onChallenge }: {
  request: () => Promise<ParentOtpChallenge>;
  verify: (challenge: string, code: string) => Promise<unknown>;
  startLabel?: string;
  locked?: boolean;
  onChallenge?: () => void;
}) {
  const [challenge, setChallenge] = useState<(ParentOtpChallenge & { resendAt: number })>();
  const [code, setCode] = useState("");
  const [now, setNow] = useState(Date.now);
  const issue = useMutation({ mutationFn: request, onSuccess: (result) => {
    const receivedAt = Date.now();
    setNow(receivedAt);
    setChallenge({ ...result, resendAt: receivedAt + result.resendAfterSeconds * 1000 });
    setCode(result.demoCode ?? "");
    onChallenge?.();
  } });
  const submit = useMutation({ mutationFn: () => verify(challenge!.challengeId, code) });
  useEffect(() => {
    if (!challenge) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);
  const resendIn = challenge ? Math.max(0, Math.ceil((challenge.resendAt - now) / 1000)) : 0;
  const expiresIn = challenge ? Math.max(0, Math.ceil((Date.parse(challenge.expiresAt) - now) / 1000)) : 0;
  return <div className="space-y-3">
    <ParentPhoneError error={issue.error || submit.error} />
    {challenge && <>
      {Boolean(expiresIn) && challenge.demoCode && <Alert type="info" showIcon
        title={`Mã OTP sandbox · ${challenge.demoCode}`} />}
      {Boolean(expiresIn) && challenge.delivery === "terminal" && <Alert type="info" showIcon
        title="Mở cửa sổ terminal đang chạy backend Edunity để lấy mã OTP." />}
      <label className="block text-sm font-semibold" htmlFor="parent-otp-code">Mã xác thực 6 chữ số</label>
      <Input id="parent-otp-code" size="large" value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
          if (pasted) { event.preventDefault(); setCode(pasted.slice(0, 6)); }
        }}
        onPressEnter={() => { if (code.length === 6 && expiresIn && !submit.isPending) submit.mutate(); }} />
      <p className="text-sm text-slate-600">{expiresIn ? `Mã còn hiệu lực ${expiresIn} giây. Không chia sẻ mã này.` : "Mã đã hết hạn."}</p>
      <Button block type="primary" size="large" disabled={code.length !== 6 || !expiresIn || issue.isPending}
        loading={submit.isPending} onClick={() => submit.mutate()}>Xác thực</Button>
    </>}
    <Button block size="large" type={challenge ? "default" : "primary"} loading={issue.isPending}
      disabled={Boolean(resendIn || locked || submit.isPending)} onClick={() => issue.mutate()}>
      {challenge ? (resendIn ? `Gửi lại sau ${resendIn} giây` : "Gửi lại mã") : startLabel}
    </Button>
  </div>;
}

export function ParentPasswordFields({ submit, busy, label }: {
  submit: (password: string) => void; busy?: boolean; label: string;
}) {
  return <Form layout="vertical" onFinish={(values: { password: string }) => submit(values.password)}>
    <Form.Item label="Mật khẩu mới" name="password" rules={[{ required: true, min: 8, max: 128 }]}>
      <Input.Password autoComplete="new-password" size="large" />
    </Form.Item>
    <Form.Item label="Xác nhận mật khẩu" name="confirm" dependencies={["password"]} rules={[{ required: true }, ({ getFieldValue }) => ({
      validator: (_, value) => value === getFieldValue("password") ? Promise.resolve() : Promise.reject(new Error("Mật khẩu xác nhận chưa khớp.")),
    })]}>
      <Input.Password autoComplete="new-password" size="large" />
    </Form.Item>
    <Button block type="primary" size="large" htmlType="submit" loading={busy}>{label}</Button>
  </Form>;
}
