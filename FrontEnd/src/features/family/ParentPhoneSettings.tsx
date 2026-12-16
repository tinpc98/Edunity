import { useState } from "react";
import { Button, Card, Input, Modal, Skeleton, Switch } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { useAuthStore } from "../../stores/auth.store";
import { ParentOtpFields, ParentPhoneError } from "./ParentOtpFields";
import { parentPhoneApi, type PhonePreferences } from "./parentPhoneApi";

function ChangeNumber({ hasPassword, hasPhone, close }: { hasPassword: boolean; hasPhone: boolean; close: () => void }) {
  const navigate = useNavigate();
  const logout = useAuthStore((state) => state.logout);
  const [currentProof, setCurrentProof] = useState("");
  const [phone, setPhone] = useState("");
  const [locked, setLocked] = useState(false);
  const [proof, setProof] = useState("");
  const [password, setPassword] = useState("");
  const verifyCurrent = !hasPassword && hasPhone && !currentProof;
  const change = useMutation({
    mutationFn: () => parentPhoneApi.changeNumber({ phone, proof, password, currentProof }),
    onSuccess: () => { logout(); navigate("/login/parent", { replace: true }); },
  });
  return <Modal open title={hasPhone ? "Đổi số điện thoại" : "Xác thực số điện thoại"} onCancel={close} footer={null} destroyOnHidden>
    <div className="space-y-3">
      <ParentPhoneError error={change.error} />
      {verifyCurrent ? <>
        <p>Xác thực số điện thoại đang dùng trước khi đổi sang số mới.</p>
        <ParentOtpFields request={() => parentPhoneApi.requestNumber("", true)}
          verify={async (id, code) => setCurrentProof((await parentPhoneApi.verifyNumber("", id, code, true)).proof)} />
      </> : <>
        <label className="block">Số điện thoại mới
          <Input size="large" className="mt-1" value={phone} disabled={locked} maxLength={40} inputMode="tel"
            onChange={(event) => setPhone(event.target.value)} />
        </label>
        {!proof ? <ParentOtpFields key={phone} locked={!phone.trim()} onChallenge={() => setLocked(true)}
          request={() => parentPhoneApi.requestNumber(phone)}
          verify={async (id, code) => setProof((await parentPhoneApi.verifyNumber(phone, id, code)).proof)} /> : <>
          {hasPassword && <label className="block">Mật khẩu hiện tại
            <Input.Password size="large" className="mt-1" value={password} autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)} />
          </label>}
          <Button block type="primary" size="large" disabled={hasPassword && !password}
            loading={change.isPending} onClick={() => change.mutate()}>Lưu và đăng nhập lại</Button>
        </>}
      </>}
    </div>
  </Modal>;
}

const labels: Record<keyof PhonePreferences, string> = {
  sms: "Nhận SMS", alerts: "Nhắc lịch và thông báo học tập", weekly: "Báo cáo hàng tuần", inApp: "Thông báo trên Edunity",
};

export default function ParentPhoneSettings() {
  const viewer = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const key = ["parent-phone-settings", viewer] as const;
  const [edit, setEdit] = useState(false);
  const query = useQuery({ queryKey: key, queryFn: parentPhoneApi.settings, retry: false });
  const save = useMutation({ mutationFn: parentPhoneApi.savePreferences, onSuccess: (data) => client.setQueryData(key, data) });
  const data = query.data;
  return <Card title="Số điện thoại và thông báo" className="rounded-2xl border-teal-100">
    <ParentPhoneError error={query.error || save.error} />
    {query.isPending && <Skeleton active paragraph={{ rows: 2 }} />}
    {data && <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{data.phoneMasked ? `Số đã xác thực ${data.phoneMasked}` : "Chưa có số điện thoại xác thực"}</span>
        <Button onClick={() => setEdit(true)}>{data.phoneMasked ? "Đổi số điện thoại" : "Xác thực số điện thoại"}</Button>
      </div>
      {data.phoneMasked && !data.hasPassword && <Link className="block font-semibold text-teal-700" to="/login/parent">Thiết lập mật khẩu bằng OTP</Link>}
      {data.preferences && (Object.entries(labels) as [keyof PhonePreferences, string][]).map(([name, label]) =>
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 py-2" key={name}>
          <span>{label}</span><Switch aria-label={label} checked={data.preferences![name]} disabled={save.isPending}
            onChange={(checked) => save.mutate({ [name]: checked })} />
        </div>)}
      {data.links?.map((child) => <div className="flex items-center justify-between gap-3 border-t border-slate-100 py-2" key={child.id}>
        <span>SMS học tập cho {child.name}</span><Switch aria-label={`SMS cho ${child.name}`} checked={child.smsConsent}
          disabled={save.isPending} onChange={(checked) => save.mutate({ linkId: child.id, smsConsent: checked })} />
      </div>)}
      <Link className="block text-teal-700" to="/login/parent">Quên mật khẩu hoặc đăng nhập bằng OTP</Link>
    </div>}
    {edit && data && <ChangeNumber hasPhone={Boolean(data.phoneMasked)} hasPassword={Boolean(data.hasPassword)} close={() => setEdit(false)} />}
  </Card>;
}
