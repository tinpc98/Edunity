import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Button, Checkbox, Form, Input, Modal, Segmented, Skeleton } from "antd";
import { CheckCircleOutlined } from "@ant-design/icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { useAuthStore } from "../../stores/auth.store";
import { ParentOtpFields, ParentPasswordFields, ParentPhoneError } from "../family/ParentOtpFields";
import { parentPhoneApi, relationshipLabel, type PendingParentChild } from "../family/parentPhoneApi";
import type { LoginResponse } from "../../types/auth";
import BrandLogo from "../../components/branding/BrandLogo";

function PhoneCard({ title, children }: { title: string; children: ReactNode }) {
  return <main className="mx-auto w-full max-w-lg px-4 py-8 sm:py-14">
    <section className="space-y-5 rounded-2xl border border-teal-100 bg-white p-5 shadow-sm sm:p-8">
      <Link to="/" className="inline-flex items-center"><BrandLogo className="w-36 h-auto" /></Link>
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      {children}
    </section>
  </main>;
}

export function ParentPhoneLoginPage() {
  const [mode, setMode] = useState<"otp" | "password" | "reset">("otp");
  const [phone, setPhone] = useState("");
  const [phoneLocked, setPhoneLocked] = useState(false);
  const [setup, setSetup] = useState<string | null>(null);
  const [resetProof, setResetProof] = useState<string | null>(null);
  const [resetComplete, setResetComplete] = useState(false);
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const done = () => navigate("/parent", { replace: true });
  const login = (session: LoginResponse & { setupProof?: string | null }) => {
    setAuth(session.user, session.accessToken, session.refreshToken, true);
    if (session.setupProof) setSetup(session.setupProof);
    else done();
  };
  const passwordLogin = useMutation({ mutationFn: ({ password }: { password: string }) => parentPhoneApi.login(phone, password),
    onSuccess: login });
  const setupPassword = useMutation({ mutationFn: (password: string) => parentPhoneApi.setup(setup!, password), onSuccess: done });
  const resetPassword = useMutation({ mutationFn: (password: string) => parentPhoneApi.reset(resetProof!, password), onSuccess: () => {
    setResetProof(null); setPhoneLocked(false); setMode("password"); setResetComplete(true);
  } });
  const switchMode = (next: "otp" | "password" | "reset") => {
    setResetProof(null); setPhoneLocked(false); setResetComplete(false); setMode(next); passwordLogin.reset();
  };
  return <PhoneCard title={mode === "reset" ? "Đặt lại mật khẩu phụ huynh" : "Đăng nhập phụ huynh"}>
    {resetComplete && <Alert type="success" showIcon title="Đã đặt lại mật khẩu. Hãy đăng nhập lại." />}
    <p className="text-slate-600">Dùng số điện thoại mà con đã khai báo trên Edunity.</p>
    {mode !== "reset" && <Segmented block size="large" value={mode} onChange={switchMode}
      options={[{ value: "otp", label: "Bằng OTP" }, { value: "password", label: "Bằng mật khẩu" }]} />}
    {!resetProof && <label className="block font-semibold text-sm">Số điện thoại
      <Input className="mt-1" size="large" autoComplete="tel" type="tel" value={phone} maxLength={40}
        disabled={phoneLocked} onChange={(event) => setPhone(event.target.value)} />
    </label>}
    {phoneLocked && !resetProof && <Button type="link" onClick={() => switchMode(mode)}>Đổi số</Button>}
    {mode === "password" ? <Form layout="vertical" onFinish={passwordLogin.mutate}>
      <ParentPhoneError error={passwordLogin.error} />
      <Form.Item label="Mật khẩu" name="password" rules={[{ required: true }]}>
        <Input.Password autoComplete="current-password" size="large" />
      </Form.Item>
      <Button type="primary" size="large" block htmlType="submit" loading={passwordLogin.isPending} disabled={!phone.trim()}>Đăng nhập</Button>
      <Button type="link" className="!px-0" onClick={() => switchMode("reset")}>Quên mật khẩu</Button>
    </Form> : resetProof ? <>
      <ParentPhoneError error={resetPassword.error} />
      <ParentPasswordFields submit={resetPassword.mutate} busy={resetPassword.isPending} label="Đặt lại mật khẩu" />
    </> : <ParentOtpFields key={`${mode}:${phone}`} locked={!phone.trim()} onChallenge={() => setPhoneLocked(true)}
      request={() => parentPhoneApi.request(phone, mode === "reset")}
      verify={async (challengeId, code) => {
        if (mode === "reset") setResetProof((await parentPhoneApi.verifyReset(phone, challengeId, code)).proof);
        else login(await parentPhoneApi.verifyLogin(phone, challengeId, code));
      }} />}
    {mode === "reset" && <Button type="link" onClick={() => switchMode("password")}>Quay lại đăng nhập</Button>}
    <Link to="/login" className="block text-teal-700">Đăng nhập bằng email</Link>
    <Link to="/support" className="block text-teal-700">Cần hỗ trợ</Link>
    {setup && <Modal open footer={null} title="Thiết lập mật khẩu đăng nhập" onCancel={done}>
      <p className="mb-4 text-slate-600">Quý phụ huynh có thể tạo mật khẩu để đăng nhập nhanh hơn lần sau.</p>
      <ParentPhoneError error={setupPassword.error} />
      <ParentPasswordFields submit={setupPassword.mutate} busy={setupPassword.isPending} label="Thiết lập mật khẩu" />
      <Button size="large" block className="mt-3" onClick={done}>Để sau</Button>
    </Modal>}
  </PhoneCard>;
}

export function ParentConfirmLinkPage() {
  const instance = useId();
  const [token] = useState(() => window.location.hash.slice(1));
  const [verified, setVerified] = useState<{ proof: string; student: PendingParentChild }>();
  const [notifications, setNotifications] = useState(false);
  const preview = useQuery({ queryKey: ["parent-invitation-preview", instance], queryFn: () => parentPhoneApi.preview(token),
    enabled: Boolean(token), retry: false, gcTime: 0, staleTime: 0 });
  const decide = useMutation({ mutationFn: (accept: boolean) => parentPhoneApi.decideInvite(token, verified!.proof, accept, notifications) });
  const success = decide.data?.status === "ACTIVE";
  if (decide.isSuccess) return <PhoneCard title={success ? "Liên kết thành công" : "Đã từ chối liên kết"}>
    <CheckCircleOutlined className="text-3xl text-teal-700" />
    <p>{success ? (notifications ? "Quý phụ huynh có thể nhận thông báo học tập của con qua điện thoại." : "Quý phụ huynh có thể đăng nhập khi cần theo dõi việc học của con.") :
      "Yêu cầu này đã được đóng."}</p>
    <Link to="/" className="block rounded-xl border border-teal-200 px-4 py-3 text-center font-semibold text-teal-700">Hoàn tất</Link>
    {success && <Link to="/login/parent" className="block rounded-xl bg-teal-700 px-4 py-3 text-center font-semibold text-white hover:bg-teal-800 hover:text-white">Truy cập Edunity</Link>}
  </PhoneCard>;
  return <PhoneCard title="Xác nhận liên kết phụ huynh">
    <ParentPhoneError error={preview.error || decide.error} />
    {!token && <Alert type="warning" title="Vui lòng mở đường dẫn trong tin nhắn của Edunity." />}
    {token && preview.isPending && <Skeleton active />}
    {preview.data && !verified && <>
      <p>Edunity sẽ gửi mã về số <strong>{preview.data.phoneMasked}</strong>.</p>
      <ParentOtpFields request={() => parentPhoneApi.requestInvite(token)}
        verify={async (challenge, code) => setVerified(await parentPhoneApi.verifyInvite(token, challenge, code))} />
    </>}
    {verified && <>
      <div className="rounded-xl bg-teal-50 p-4">
        <strong className="text-lg">{verified.student.fullName}</strong>
        <p>{verified.student.schoolGrade ? `Lớp ${verified.student.schoolGrade} · ` : ""}{relationshipLabel[verified.student.relationship]}</p>
      </div>
      <p>Khi đồng ý, quý phụ huynh có thể xem lịch học, chuyên cần, điểm và nhận xét đã công bố của học sinh này.</p>
      <Checkbox checked={notifications} onChange={(event) => setNotifications(event.target.checked)}>Nhận thông báo học tập qua điện thoại</Checkbox>
      <Button block type="primary" size="large" loading={decide.isPending && decide.variables === true} disabled={decide.isPending}
        onClick={() => decide.mutate(true)}>Đồng ý liên kết</Button>
      <Button block size="large" loading={decide.isPending && decide.variables === false} disabled={decide.isPending}
        onClick={() => decide.mutate(false)}>Từ chối</Button>
    </>}
    <Link to="/support" className="block text-teal-700">Cần hỗ trợ{preview.data?.support ? ` · ${preview.data.support}` : ""}</Link>
  </PhoneCard>;
}
