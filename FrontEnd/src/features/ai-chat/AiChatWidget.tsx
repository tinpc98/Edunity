import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button, FloatButton, Input } from "antd";
import { aiAssistApi } from "../ai-assist/aiAssistApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { CloseOutlined, RobotOutlined, SendOutlined } from "@ant-design/icons";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { streamAiChat, type AiChatTurn } from "./aiChatApi";

const MAX_HISTORY = 19; // the server takes up to 20 turns; an odd count keeps the oldest one a user turn
const MAX_CHARS = 2000;

const TOOL_LABELS: Record<string, string> = {
  tim_lop_phu_hop: "Đang tìm lớp phù hợp…",
  xem_lop_da_dang_ky: "Đang xem các lớp bạn đã đăng ký…",
  xem_lich_hoc_sap_toi: "Đang xem lịch học sắp tới…",
  xem_danh_sach_con: "Đang xem danh sách con đã liên kết…",
  xem_lich_hoc_cua_con: "Đang xem lịch học của con…",
  xem_lop_dang_day: "Đang xem các lớp bạn phụ trách…",
  xem_dong_gop_cua_toi: "Đang xem lịch sử đóng góp…",
  xem_tong_quan_he_thong: "Đang xem số liệu tổng quan…",
  xem_chat_luong_giang_day: "Đang xem báo cáo chất lượng giảng dạy…",
};

const CHAT_ROLES = ["STUDENT", "PARENT", "TEACHER", "SPONSOR", "ADMIN"];

// Where "talk to a person" leads for each role that can ask the centre (Admin is the centre)
const CONTACT: Record<string, string> = {
  STUDENT: ROUTES.STUDENT.MESSAGES,
  PARENT: ROUTES.PARENT.MESSAGES,
  TEACHER: ROUTES.TEACHER.MESSAGES,
  SPONSOR: ROUTES.SUPPORT,
};

function Bubble({ role, content }: AiChatTurn) {
  return (
    <div className={`flex ${role === "user" ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 ${
        role === "user" ? "bg-[#0F766E] text-white" : "bg-[#F0F8F6] text-[#163B40]"}`}>
        {content}
      </div>
    </div>
  );
}

/** Floating AI assistant. History lives only in this component: nothing is stored server-side. */
export default function AiChatWidget() {
  const role = useAuthStore((state) => state.user?.role);
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<AiChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Hand-off: the user reads and edits the AI summary before it reaches the centre
  const [handoff, setHandoff] = useState<{ stage: "drafting" | "editing" | "sending" | "sent"; text: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, reply, status, error, open]);

  if (!role || !CHAT_ROLES.includes(role)) return null;

  const startHandoff = async () => {
    setHandoff({ stage: "drafting", text: "" });
    try {
      // turns end on an answer, so the last 20 still start with a user turn
      const { tomTat } = await aiAssistApi.handoffDraft(turns.slice(-(MAX_HISTORY + 1)));
      setHandoff({ stage: "editing", text: tomTat });
    } catch (err) {
      setHandoff(null);
      setError(getFriendlyErrorMessage(err, "Chưa tóm tắt được cuộc trò chuyện."));
    }
  };

  const sendHandoff = async () => {
    if (!handoff?.text.trim()) return;
    setHandoff({ ...handoff, stage: "sending" });
    try {
      await aiAssistApi.handoff(handoff.text.trim());
      setHandoff({ ...handoff, stage: "sent" });
    } catch (err) {
      setHandoff({ ...handoff, stage: "editing" });
      setError(getFriendlyErrorMessage(err, "Chưa gửi được yêu cầu."));
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    const history: AiChatTurn[] = [...turns, { role: "user", content: text }];
    setTurns(history);
    setDraft("");
    setError(null);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let answer = "";
    let failed = false;
    try {
      for await (const event of streamAiChat(history.slice(-MAX_HISTORY), controller.signal)) {
        if (event.type === "text") {
          answer += event.text;
          setReply(answer);
          setStatus(null);
        } else if (event.type === "tool") {
          setStatus(TOOL_LABELS[event.name] ?? "Đang tra cứu…");
        } else if (event.type === "refusal") {
          failed = true;
          setError("Trợ lý không thể trả lời câu hỏi này. Bạn thử hỏi cách khác nhé.");
        } else if (event.type === "error") {
          failed = true;
          setError(event.message);
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      failed = true;
      setError(err instanceof Error ? err.message : "Không kết nối được trợ lý AI");
    } finally {
      setBusy(false);
      setStatus(null);
      setReply("");
    }
    if (!failed && answer.trim()) {
      setTurns([...history, { role: "assistant", content: answer }]);
    } else {
      // Unanswered: take the question back so the history keeps alternating user/assistant
      setTurns(turns);
      setDraft(text);
    }
  };

  if (!open) {
    return (
      <FloatButton
        type="primary"
        icon={<RobotOutlined />}
        tooltip="Trợ lý AI"
        aria-label="Mở trợ lý AI"
        onClick={() => setOpen(true)}
        style={{ insetInlineEnd: 24, insetBlockEnd: 24 }}
      />
    );
  }

  return (
    <section
      role="dialog"
      aria-label="Trợ lý AI Edunity"
      className="fixed bottom-6 right-6 z-50 flex h-[min(560px,calc(100vh-3rem))] w-[min(380px,calc(100vw-3rem))] flex-col rounded-2xl border border-[#D6E5E2] bg-white shadow-xl"
    >
      <header className="flex items-center justify-between border-b border-[#D6E5E2] px-4 py-3">
        <div>
          <div className="text-sm font-bold text-[#163B40]">Trợ lý Edunity</div>
          <div className="text-[11px] text-slate-400">AI có thể nhầm, hãy kiểm tra lại thông tin quan trọng</div>
        </div>
        <Button type="text" size="small" icon={<CloseOutlined />} aria-label="Đóng trợ lý" onClick={() => setOpen(false)} />
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
        {turns.length === 0 && !busy && (
          <p className="text-slate-500">
            Xin chào! Mình có thể giải thích quy định của Edunity và tra cứu lớp học, lịch học của bạn. Bạn cần gì?
          </p>
        )}
        {turns.map((turn, index) => <Bubble key={index} {...turn} />)}
        {reply && <Bubble role="assistant" content={reply} />}
        {busy && (status || !reply) && <p className="text-xs text-slate-400">{status ?? "Đang trả lời…"}</p>}
        {handoff && handoff.stage !== "sent" && (
          <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/60 p-3">
            <p className="text-xs font-semibold text-teal-800">Tóm tắt gửi trung tâm (bạn có thể sửa trước khi gửi)</p>
            {handoff.stage === "drafting" ? (
              <p className="text-xs text-slate-500">Đang tóm tắt cuộc trò chuyện…</p>
            ) : (
              <>
                <Input.TextArea
                  value={handoff.text}
                  onChange={(event) => setHandoff({ ...handoff, text: event.target.value })}
                  autoSize={{ minRows: 3, maxRows: 8 }}
                  maxLength={3000}
                  aria-label="Tóm tắt gửi trung tâm"
                />
                <p className="text-[11px] text-slate-500">Đừng ghi mật khẩu, mã OTP hay số tài khoản. Trung tâm sẽ trả lời qua mục Thông báo.</p>
                <div className="flex justify-end gap-2">
                  <Button size="small" onClick={() => setHandoff(null)} disabled={handoff.stage === "sending"}>Hủy</Button>
                  <Button size="small" type="primary" onClick={() => void sendHandoff()} loading={handoff.stage === "sending"} disabled={!handoff.text.trim()}>
                    Gửi trung tâm
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
        {handoff?.stage === "sent" && (
          <p role="status" className="rounded-xl bg-teal-50 px-3 py-2 text-xs text-teal-800">Đã gửi yêu cầu. Trung tâm sẽ phản hồi qua mục Thông báo.</p>
        )}
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600">{error}</p>}
        <div ref={endRef} />
      </div>

      <footer className="space-y-2 border-t border-[#D6E5E2] p-3">
        <div className="flex items-end gap-2">
          <Input.TextArea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onPressEnter={(event) => {
              // Enter sends, Shift+Enter adds a line; never mid-composition (Vietnamese IMEs)
              if (event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void send();
            }}
            autoSize={{ minRows: 1, maxRows: 4 }}
            maxLength={MAX_CHARS}
            placeholder="Nhập câu hỏi…"
            aria-label="Câu hỏi cho trợ lý"
            disabled={busy}
          />
          <Button type="primary" icon={<SendOutlined />} onClick={() => void send()} loading={busy} disabled={!draft.trim()} aria-label="Gửi" />
        </div>
        {CONTACT[role] && (turns.length > 0 && !handoff ? (
          <button type="button" onClick={() => void startHandoff()} disabled={busy}
            className="block w-full text-center text-[11px] text-teal-700 hover:underline disabled:opacity-50">
            Cần người hỗ trợ? Gửi tóm tắt cho trung tâm
          </button>
        ) : !handoff && (
          <Link to={CONTACT[role]} className="block text-center text-[11px] text-teal-700 hover:underline">
            Cần người hỗ trợ? Liên hệ trung tâm
          </Link>
        ))}
      </footer>
    </section>
  );
}
