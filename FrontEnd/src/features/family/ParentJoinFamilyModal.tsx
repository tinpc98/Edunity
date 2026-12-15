import { useEffect, useRef, useState } from "react";
import { Alert, Button, Input, Modal, Space } from "antd";
import { useMutation } from "@tanstack/react-query";
import jsQR from "jsqr";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { familyApi, type InviteSecret, type StudentPreview } from "./familyApi";

function studentToken(value: string) {
  try {
    const data = JSON.parse(value);
    if (data?.v === 4 && data.type === "EDU_FAMILY_LINK" && typeof data.token === "string" && /^[\w-]{32}$/.test(data.token)) {
      return data.token;
    }
  } catch { /* The camera also reads codes from other applications. */ }
  return undefined;
}

function CameraScanner({ onDetected, onUnavailable, onInvalid }: {
  onDetected: (token: string) => void; onUnavailable: () => void; onInvalid: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onDetected, onUnavailable, onInvalid });
  useEffect(() => { callbacks.current = { onDetected, onUnavailable, onInvalid }; }, [onDetected, onUnavailable, onInvalid]);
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
        const width = Math.min(640, source.videoWidth);
        const height = Math.round(source.videoHeight * width / source.videoWidth);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        context.drawImage(source, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height);
        const code = jsQR(pixels.data, width, height, { inversionAttempts: "dontInvert" });
        if (code) {
          const token = studentToken(code.data);
          if (token) callbacks.current.onDetected(token);
          else callbacks.current.onInvalid();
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
        if (!cancelled) frame = requestAnimationFrame(scan);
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

export default function ParentJoinFamilyModal({ close, sent }: { close: () => void; sent: () => void }) {
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [warning, setWarning] = useState("");
  const [preview, setPreview] = useState<{ secret: InviteSecret; student: StudentPreview }>();
  const check = useMutation({ mutationFn: familyApi.previewStudent, onMutate: () => setPreview(undefined),
    onSuccess: ({ studentPreview }, secret) => setPreview({ secret, student: studentPreview }) });
  const send = useMutation({ mutationFn: familyApi.requestStudent, onSuccess: sent });
  const busy = check.isPending || send.isPending;
  const error = send.error || check.error;
  const checkInvite = (secret: InviteSecret) => {
    setScanning(false);
    setWarning("");
    send.reset();
    check.mutate(secret);
  };
  return <Modal open title="Thêm con" footer={null} onCancel={close}>
    <div className="space-y-3">
      <p>Quét mã QR của con hoặc nhập mã liên kết 10 chữ số.</p>
      <Button disabled={busy} onClick={() => { setWarning(""); setScanning(!scanning); }}>
        {scanning ? "Tắt camera" : "Mở camera"}
      </Button>
      {scanning && <CameraScanner onDetected={(token) => checkInvite({ token })}
        onUnavailable={() => { setScanning(false); setWarning("Không mở được camera. Hãy kiểm tra quyền camera hoặc nhập mã liên kết."); }}
        onInvalid={() => { setScanning(false); setWarning("QR này không dùng để liên kết gia đình. Hãy quét mã trên trang Gia đình của con."); }} />}
      {warning && <Alert showIcon type="warning" title={warning} />}
      <Space.Compact className="w-full">
        <Input value={code} maxLength={10} inputMode="numeric" autoComplete="off" aria-label="Mã liên kết 10 chữ số"
          placeholder="Mã 10 chữ số" disabled={busy}
          onPressEnter={() => { if (code.length === 10 && !busy) checkInvite({ code }); }}
          onChange={(event) => { setCode(event.target.value.replace(/\D/g, "")); setPreview(undefined); check.reset(); send.reset(); }} />
        <Button loading={check.isPending} disabled={code.length !== 10 || busy} onClick={() => checkInvite({ code })}>Kiểm tra mã</Button>
      </Space.Compact>
      {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể xử lý mã liên kết.")} />}
      {preview && <div className="space-y-2 rounded-lg bg-teal-50 p-3">
        <strong>{preview.student.fullNameMasked}</strong>
        {preview.student.emailMasked && <div>{preview.student.emailMasked}</div>}
        <Button type="primary" loading={send.isPending} onClick={() => send.mutate(preview.secret)}>Gửi yêu cầu liên kết</Button>
      </div>}
    </div>
  </Modal>;
}
