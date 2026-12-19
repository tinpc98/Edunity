import { createContext, useContext } from "react";

export interface MessageRealtimeContextValue {
  unreadTotal: number;
  unreadByConversation: Record<string, number>;
  activeConversationId: string | null;
  setActiveConversation: (conversationId: string | null) => void;
}

export const MessageRealtimeContext = createContext<MessageRealtimeContextValue>({
  unreadTotal: 0,
  unreadByConversation: {},
  activeConversationId: null,
  setActiveConversation: () => undefined,
});

export const useMessageRealtime = () => useContext(MessageRealtimeContext);
