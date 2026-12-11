import { BASE_URL, FetchError, resolveAccessToken } from "../../api/apiClient";

export interface AiChatTurn {
  role: "user" | "assistant";
  content: string;
}

export type AiChatEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string }
  | { type: "refusal" }
  | { type: "error"; message: string }
  | { type: "done" };

/** POST /ai/chat answers with Server-Sent Events; errors before the stream starts are normal JSON errors. */
export async function* streamAiChat(messages: AiChatTurn[], signal: AbortSignal): AsyncGenerator<AiChatEvent> {
  const token = await resolveAccessToken("/ai/chat", false);
  const response = await fetch(`${BASE_URL}/ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null);
    throw new FetchError({ status: response.status, code: data?.error, message: data?.message || "Không kết nối được trợ lý AI" });
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      if (chunk.startsWith("data: ")) yield JSON.parse(chunk.slice(6)) as AiChatEvent;
    }
  }
}
