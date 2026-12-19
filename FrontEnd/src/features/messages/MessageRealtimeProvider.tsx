import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { App as AntdApp } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BASE_URL } from "../../api/apiClient";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { messageKeys, messageService } from "../../services/message.service";
import type { MessageItem, MessageListResponse, UnreadMessageSummary } from "../../types/communication";
import { MessageRealtimeContext, type MessageRealtimeContextValue } from "./MessageRealtimeContext";

interface MessageEvent {
  type: "message:new" | "message:read";
  conversationId?: string;
  message?: MessageItem;
  senderName?: string;
  preview?: string;
  unreadSummary?: UnreadMessageSummary;
}

interface MessageRealtimeProviderProps {
  children: ReactNode;
  navigate: (to: string) => void;
}

const emptySummary: UnreadMessageSummary = { total: 0, conversations: {} };
const unreadSummaryKey = ["messaging", "unread-summary"] as const;
const isWindowActive = () =>
  typeof document !== "undefined" &&
  document.visibilityState === "visible" &&
  document.hasFocus();

const waitForReconnect = (delayMs: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(finish, delayMs);
    function finish() {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
  });

async function consumeEventStream(
  response: Response,
  signal: AbortSignal,
  onEvent: (event: MessageEvent) => void,
) {
  const reader = response.body?.getReader();
  if (!reader) return;
  signal.addEventListener("abort", () => void reader.cancel().catch(() => undefined), { once: true });
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatchBlock = (block: string) => {
    let eventName = "";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return;
    try {
      const payload = JSON.parse(data.join("\n")) as MessageEvent;
      if (eventName === "message:new" || eventName === "message:read") {
        payload.type = eventName;
        onEvent(payload);
      }
    } catch {
      // Ignore a malformed frame and keep the shared stream alive.
    }
  };

  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      dispatchBlock(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
    }
  }
}

export function MessageRealtimeProvider({ children, navigate }: MessageRealtimeProviderProps) {
  const { notification } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const userId = user?.userId || (user as any)?.id || null;
  const canUseMessaging = ["ADMIN", "TEACHER", "STUDENT", "PARENT", "VERIFIER"].includes(user?.role || "");
  const summaryVersion = useRef(0);
  const summaryQuery = useQuery({
    queryKey: [...unreadSummaryKey, userId],
    queryFn: async () => {
      const version = summaryVersion.current;
      const latest = await messageService.getUnreadSummary();
      return version === summaryVersion.current
        ? latest
        : queryClient.getQueryData<UnreadMessageSummary>([...unreadSummaryKey, userId]) || latest;
    },
    enabled: Boolean(isAuthenticated && userId && canUseMessaging),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const summary = summaryQuery.data || emptySummary;
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const activeConversationRef = useRef<string | null>(null);
  const seenMessageIds = useRef(new Set<string>());
  const readRequests = useRef(new Map<string, Promise<UnreadMessageSummary | undefined>>());
  const repeatRead = useRef(new Set<string>());

  const setActiveConversation = useCallback((conversationId: string | null) => {
    activeConversationRef.current = conversationId;
    setActiveConversationId((current) => current === conversationId ? current : conversationId);
  }, []);

  const applySummary = useCallback((next: UnreadMessageSummary) => {
    summaryVersion.current += 1;
    queryClient.setQueryData<UnreadMessageSummary>([...unreadSummaryKey, userId], {
      total: Math.max(0, Number(next?.total) || 0),
      conversations: next?.conversations || {},
    });
  }, [queryClient, userId]);

  const refreshUnreadSummary = useCallback(async () => {
    const version = ++summaryVersion.current;
    try {
      const latest = await messageService.getUnreadSummary();
      if (version === summaryVersion.current) {
        queryClient.setQueryData<UnreadMessageSummary>([...unreadSummaryKey, userId], {
          total: Math.max(0, Number(latest?.total) || 0),
          conversations: latest?.conversations || {},
        });
      }
      return latest;
    } catch {
      return undefined;
    }
  }, [queryClient, userId]);

  const markConversationRead = useCallback(function markConversationReadRequest(conversationId: string, repeatIfBusy = false) {
    if (!isAuthenticated || !conversationId) return Promise.resolve(undefined);
    const existing = readRequests.current.get(conversationId);
    if (existing) {
      if (repeatIfBusy) repeatRead.current.add(conversationId);
      return existing;
    }
    const version = ++summaryVersion.current;
    const request = messageService.markConversationRead(conversationId)
      .then((latest) => {
        if (version === summaryVersion.current) {
          queryClient.setQueryData<UnreadMessageSummary>([...unreadSummaryKey, userId], {
            total: Math.max(0, Number(latest?.total) || 0),
            conversations: latest?.conversations || {},
          });
        }
        return latest;
      })
      .catch(() => undefined)
      .finally(() => {
        readRequests.current.delete(conversationId);
        if (
          repeatRead.current.delete(conversationId) &&
          activeConversationRef.current === conversationId &&
          isWindowActive()
        ) {
          void markConversationReadRequest(conversationId);
        }
      });
    readRequests.current.set(conversationId, request);
    return request;
  }, [isAuthenticated, queryClient, userId]);

  const handleRealtimeEvent = useCallback((event: MessageEvent) => {
    if (event.type === "message:read") {
      if (event.unreadSummary) applySummary(event.unreadSummary);
      queryClient.invalidateQueries({ queryKey: messageKeys.conversations() });
      return;
    }

    const message = event.message;
    if (!message?.id || !message.conversationId || message.senderId === userId || seenMessageIds.current.has(message.id)) return;
    seenMessageIds.current.add(message.id);
    if (seenMessageIds.current.size > 300) {
      const oldest = seenMessageIds.current.values().next().value;
      if (oldest) seenMessageIds.current.delete(oldest);
    }

    queryClient.setQueriesData<MessageListResponse>(
      { queryKey: messageKeys.messages(message.conversationId) },
      (current) => {
        if (!current || current.items.some((item) => item.id === message.id)) return current;
        const items = [...current.items, message]
          .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
          .slice(-50);
        return { ...current, items };
      },
    );
    queryClient.invalidateQueries({ queryKey: messageKeys.conversations() });

    const conversationIsOpen =
      activeConversationRef.current === message.conversationId && isWindowActive();
    if (conversationIsOpen) {
      void markConversationRead(message.conversationId, true);
    } else {
      const createdAt = new Date(message.createdAt);
      notification.open({
        key: "incoming-message-" + message.id,
        message: event.senderName || "Tin nhắn mới",
        description: (
          <div>
            <div>{event.preview || message.content || ""}</div>
            <time className="text-xs text-slate-500">
              {Number.isNaN(createdAt.getTime())
                ? ""
                : createdAt.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
            </time>
          </div>
        ),
        duration: 5,
        onClick: () => navigate(ROUTES.MESSAGES + "?id=" + encodeURIComponent(message.conversationId)),
      });
      void refreshUnreadSummary();
    }
  }, [applySummary, markConversationRead, navigate, notification, queryClient, refreshUnreadSummary, userId]);

  useEffect(() => {
    if (!isAuthenticated || !userId || !canUseMessaging) {
      activeConversationRef.current = null;
      seenMessageIds.current.clear();
      return;
    }
    const controller = new AbortController();
    const run = async () => {
      let retryDelay = 3000;
      while (!controller.signal.aborted) {
        const token = useAuthStore.getState().accessToken;
        if (!token) return;
        try {
          const response = await fetch(BASE_URL + "/messages/events", {
            headers: {
              Accept: "text/event-stream",
              Authorization: "Bearer " + token,
            },
            cache: "no-store",
            signal: controller.signal,
          });
          if (!response.ok) {
            if (response.status === 401) void refreshUnreadSummary();
            if (response.status === 403) return;
            throw new Error("Message event stream unavailable");
          }
          await refreshUnreadSummary();
          const activeId = activeConversationRef.current;
          if (activeId && isWindowActive()) await markConversationRead(activeId);
          await consumeEventStream(response, controller.signal, handleRealtimeEvent);
        } catch {
          if (controller.signal.aborted) return;
        }
        await waitForReconnect(retryDelay, controller.signal);
        retryDelay = Math.min(retryDelay * 2, 30000);
      }
    };
    void run();
    return () => controller.abort();
  }, [
    accessToken,
    handleRealtimeEvent,
    isAuthenticated,
    markConversationRead,
    refreshUnreadSummary,
    setActiveConversation,
    userId,
    canUseMessaging,
  ]);

  useEffect(() => {
    if (activeConversationId && isWindowActive()) {
      void markConversationRead(activeConversationId);
    }
  }, [activeConversationId, markConversationRead]);

  useEffect(() => {
    let syncTimer = 0;
    const syncWhenActive = () => {
      if (!isWindowActive()) return;
      window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        void refreshUnreadSummary().then(() => {
          const conversationId = activeConversationRef.current;
          if (conversationId && isWindowActive()) void markConversationRead(conversationId, true);
        });
      }, 100);
    };
    window.addEventListener("focus", syncWhenActive);
    document.addEventListener("visibilitychange", syncWhenActive);
    return () => {
      window.clearTimeout(syncTimer);
      window.removeEventListener("focus", syncWhenActive);
      document.removeEventListener("visibilitychange", syncWhenActive);
    };
  }, [markConversationRead, refreshUnreadSummary]);

  const value = useMemo<MessageRealtimeContextValue>(() => ({
    unreadTotal: summary.total,
    unreadByConversation: summary.conversations,
    activeConversationId,
    setActiveConversation,
  }), [activeConversationId, setActiveConversation, summary]);

  return <MessageRealtimeContext.Provider value={value}>{children}</MessageRealtimeContext.Provider>;
}
