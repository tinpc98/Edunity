import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, Input, List, Popconfirm, Space, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router-dom";
import jsQR from "jsqr";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, familyKeys, type InviteSecret, time } from "./familyApi";
import { usePermissions } from "./permissions";

const labels = { PENDING: "Chờ phụ huynh xác nhận", LINKED: "Đã liên kết", DECLINED: "Phụ huynh đã từ chối", CANCELLED: "Đã hủy", REMOVED: "Đã bỏ liên kết" };

function tokenFromQRCode(value: string) {
  try {
    const url = new URL(value);
    if (url.origin === location.origin && url.pathname === ROUTES.STUDENT.FAMILY) return tokenFromHash(url.hash);
  } catch { /* QR codes from other applications are ignored. */ }
  return undefined;
}

function tokenFromHash(hash: string) {
  const token = new URLSearchParams(hash.slice(1)).get("invite");
  return token && /^[\w-]{32}$/.test(token) ? token : undefined;
}

function CameraScanner({ onDetected, onUnavailable }: { onDetected: (token: string) => void; onUnavailable: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onDetected, onUnavailable });
  useEffect(() => { callbacks.current = { onDetected, onUnavailable }; }, [onDetected, onUnavailable]);
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | undefined;
    let frame = 0;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const scan = () => {
      if (cancelled) return;
      const source = video.current;
      if (context && source?.videoWidth && source.readyState >= 2) {
        canvas.width = Math.min(640, source.videoWidth);
        canvas.height = Math.round(source.videoHeight * canvas.width / source.videoWidth);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: "dontInvert" });
        const token = code && tokenFromQRCode(code.data);
        if (token) {
          callbacks.current.onDetected(token);
          return;
        }
      }
      frame = requestAnimationFrame(scan);
    };
    async function openCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia || !context) throw new Error("Camera unavailable");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (cancelled || !video.current) { stream.getTracks().forEach((track) => track.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        frame = requestAnimationFrame(scan);
      } catch {
        if (!cancelled) callbacks.current.onUnavailable();
      }
    }
    void openCamera();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  return <video ref={video} className="mt-3 max-w-full rounded-xl bg-slate-900" muted playsInline aria-label="Camera quét QR" />;
}

export default function StudentFamilyPage() {
  const userId = useAuthStore((state) => state.user?.userId);
  const client = useQueryClient();
  const location = useLocation();
  const refundPayment = new URLSearchParams(location.search).get("refundPayment");
  const navigate = useNavigate();
  const { can } = usePermissions();
  const canLink = can("student.link");
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [preview, setPreview] = useState<{ secret: InviteSecret; parentId: string; name: string; expiresAt: string }>();
  const consumedHash = useRef<string>("");
  const links = useQuery({ queryKey: [...familyKeys, userId, "student"], queryFn: familyApi.studentLinks });
  const open = useMutation({ mutationFn: familyApi.preview, onMutate: () => setPreview(undefined),
    onSuccess: (result, secret) => setPreview({ secret, parentId: result.parent.id, name: result.parent.fullName, expiresAt: result.expiresAt }) });
  const { mutate: openInvite } = open;
  const send = useMutation({ mutationFn: ({ secret, parentId }: NonNullable<typeof preview>) => familyApi.request(secret, parentId),
    onSuccess: () => { setPreview(undefined); setCode(""); void client.invalidateQueries({ queryKey: familyKeys }); } });
  const remove = useMutation({ mutationFn: (id: string) => familyApi.remove("student", id),
    onSuccess: () => client.invalidateQueries({ queryKey: familyKeys }) });
  useEffect(() => {
    const token = tokenFromHash(location.hash);
    if (canLink && token && consumedHash.current !== token) {
      consumedHash.current = token;
      openInvite({ token });
      navigate(location.pathname + location.search, { replace: true });
    }
  }, [canLink, location.hash, location.pathname, location.search, navigate, openInvite]);
  const error = open.error || send.error || remove.error || links.error;
  return <div className="mx-auto max-w-3xl space-y-4">
    {refundPayment && <Link to={`${ROUTES.STUDENT.PAYMENTS}?refundPayment=${encodeURIComponent(refundPayment)}`}>
      Quay lại giao dịch đề nghị hoàn học phí
    </Link>}
    <Typography.Title level={2}>Phụ huynh</Typography.Title>
    {error && <Alert type="error" showIcon title={getFriendlyErrorMessage(error, "Không thể xử lý liên kết.")} />}
    {canLink && <Card title="Liên kết với phụ huynh">
      <Space.Compact className="max-w-full">
        <Input value={code} maxLength={6} inputMode="numeric" aria-label="Mã liên kết 6 chữ số" placeholder="Mã 6 chữ số"
          onChange={(event) => { setCode(event.target.value.replace(/\D/g, "")); setPreview(undefined); }} />
        <Button disabled={code.length !== 6 || send.isPending} loading={open.isPending} onClick={() => open.mutate({ code })}>Kiểm tra mã</Button>
      </Space.Compact>
      <Button className="ml-2" onClick={() => { setScanning(!scanning); setCameraError(false); }}> {scanning ? "Tắt camera" : "Quét QR"}</Button>
      {scanning && <CameraScanner onDetected={(token) => { setScanning(false); open.mutate({ token }); }}
        onUnavailable={() => { setScanning(false); setCameraError(true); }} />}
      {cameraError && <Alert className="mt-3" type="warning" showIcon title="Không mở được camera. Hãy nhập mã 6 chữ số." />}
      {preview && <div className="mt-4 space-y-2">
        <p>Phụ huynh <strong>{preview.name}</strong> · Hạn dùng {time(preview.expiresAt)}</p>
        <Button type="primary" loading={send.isPending} onClick={() => send.mutate(preview)}>Gửi yêu cầu liên kết</Button>
      </div>}
    </Card>}
    <Card title="Liên kết của tôi">
      <List loading={links.isPending} dataSource={links.data ?? []} rowKey="id" locale={{ emptyText: "Chưa có liên kết phụ huynh" }} renderItem={(link) => (
        <List.Item actions={link.status === "PENDING" || link.status === "LINKED" ? [<Popconfirm key="remove"
          title={link.status === "PENDING" ? "Hủy yêu cầu đang chờ?" : "Bỏ liên kết với phụ huynh này?"} onConfirm={() => remove.mutateAsync(link.id)}>
          <Button>{link.status === "PENDING" ? "Hủy yêu cầu" : "Bỏ liên kết"}</Button>
        </Popconfirm>] : []}>
          <Space wrap><strong>{link.parent?.fullName}</strong><Tag>{labels[link.status]}</Tag>
            {link.status === "LINKED" && <Tag color={link.financialVerified ? "success" : "warning"}>
              {link.financialVerified ? "Đã xác minh quyền hoàn tiền" : "Chờ xác minh quyền hoàn tiền"}</Tag>}
          </Space>
        </List.Item>
      )} />
    </Card>
  </div>;
}
