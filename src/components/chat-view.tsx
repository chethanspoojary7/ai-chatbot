"use client";

import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowUp,
  Copy,
  MessagesSquare,
  Plus,
  RefreshCw,
  Square,
  X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { LatticeLoader } from "@/components/lattice-loader";

type SourceRef = {
  id: string;
  title: string;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: SourceRef[];
};

type ChatSession = {
  id: string;
  title: string;
  updatedAt: string;
  messages: Message[];
};

type StoredHistory = {
  activeChatId: string | null;
  chats: ChatSession[];
};

type ActiveGeneration = {
  controller: AbortController;
  chatId: string;
  assistantMessageId: string;
};

const HISTORY_STORAGE_KEY = "nexora-chat-history-v1";
const EMPTY_MESSAGES: Message[] = [];

const promptIdeas = [
  { label: "Services", prompt: "What services does Nexora offer?" },
  { label: "Pricing", prompt: "Can you share your service pricing?" },
  { label: "Portfolio", prompt: "Show me examples from your portfolio." },
  { label: "Contact", prompt: "How can I discuss a project with your team?" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSourceRef(value: unknown): value is SourceRef {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string"
  );
}

function isMessage(value: unknown): value is Message {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    (value.role === "user" || value.role === "assistant") &&
    typeof value.content === "string" &&
    (value.sources === undefined ||
      (Array.isArray(value.sources) && value.sources.every(isSourceRef)))
  );
}

function isChatSession(value: unknown): value is ChatSession {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.updatedAt === "string" &&
    Number.isFinite(Date.parse(value.updatedAt)) &&
    Array.isArray(value.messages) &&
    value.messages.every(isMessage)
  );
}

function isStoredHistory(value: unknown): value is StoredHistory {
  return (
    isRecord(value) &&
    (typeof value.activeChatId === "string" || value.activeChatId === null) &&
    Array.isArray(value.chats) &&
    value.chats.every(isChatSession)
  );
}

function makeChatTitle(message: string): string {
  const title = message.replace(/\s+/g, " ").trim();
  return title.length > 48 ? `${title.slice(0, 47)}…` : title;
}

export function ChatView() {
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [historyReady, setHistoryReady] = useState(false);
  const [persistenceEnabled, setPersistenceEnabled] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedResponse, setFailedResponse] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const generationRef = useRef<ActiveGeneration | null>(null);

  const activeChat = chats.find((chat) => chat.id === activeChatId);
  const messages = activeChat?.messages ?? EMPTY_MESSAGES;
  const lastMessage = messages[messages.length - 1];
  const waitingForFirstToken =
    loading &&
    lastMessage?.role === "assistant" &&
    !lastMessage.content;

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(HISTORY_STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (!isStoredHistory(parsed)) {
            throw new Error("Saved chat history has an invalid format.");
          }

          setChats(
            parsed.chats
              .map((chat) => ({
                ...chat,
                messages: chat.messages.filter(
                  (message) =>
                    message.role === "user" || message.content.trim().length > 0
                ),
              }))
              .filter((chat) => chat.messages.length > 0)
          );
          setActiveChatId(
            parsed.chats.some(
              (chat) =>
                chat.id === parsed.activeChatId &&
                chat.messages.some(
                  (message) =>
                    message.role === "user" || message.content.trim().length > 0
                )
            )
              ? parsed.activeChatId
              : null
          );
        }
      } catch (loadError) {
        setPersistenceEnabled(false);
        setError(
          loadError instanceof Error
            ? `Could not load saved chats: ${loadError.message}`
            : "Could not load saved chats from this browser."
        );
      } finally {
        setHistoryReady(true);
      }
    }, 0);

    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!historyReady || !persistenceEnabled) return;

    const timeout = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          HISTORY_STORAGE_KEY,
          JSON.stringify({ chats, activeChatId } satisfies StoredHistory)
        );
      } catch (saveError) {
        setError(
          saveError instanceof Error
            ? `Could not save chat history: ${saveError.message}`
            : "Could not save chat history in this browser."
        );
      }
    }, 200);

    return () => window.clearTimeout(timeout);
  }, [activeChatId, chats, historyReady, persistenceEnabled]);

  useLayoutEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;

    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [input]);

  useLayoutEffect(() => {
    const messageList = messageListRef.current;
    if (messageList) {
      messageList.scrollTop = messageList.scrollHeight;
    }
  }, [messages, loading]);

  const updateAssistantMessage = (
    chatId: string,
    messageId: string,
    update: (message: Message) => Message
  ) => {
    setChats((current) =>
      current.map((chat) =>
        chat.id === chatId
          ? {
              ...chat,
              updatedAt: new Date().toISOString(),
              messages: chat.messages.map((message) =>
                message.id === messageId ? update(message) : message
              ),
            }
          : chat
      )
    );
  };

  const removeEmptyAssistantMessage = (chatId: string, messageId: string) => {
    setChats((current) =>
      current.map((chat) =>
        chat.id === chatId
          ? {
              ...chat,
              messages: chat.messages.filter(
                (message) => message.id !== messageId || message.content !== ""
              ),
            }
          : chat
      )
    );
  };

  const stopGeneration = () => {
    const generation = generationRef.current;
    if (!generation) return;

    generation.controller.abort();
    generationRef.current = null;
    setLoading(false);
    removeEmptyAssistantMessage(
      generation.chatId,
      generation.assistantMessageId
    );
  };

  const streamAssistantResponse = async (
    chatId: string,
    requestMessages: Pick<Message, "role" | "content">[],
    assistantMessageId: string
  ) => {
    const controller = new AbortController();
    generationRef.current = {
      controller,
      chatId,
      assistantMessageId,
    };
    setLoading(true);
    setError(null);
    setFailedResponse(false);

    let responseText = "";

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          messages: requestMessages,
          temperature: 0.7,
          maxTokens: 2048,
          stream: true,
        }),
      });

      if (!response.ok) {
        const data: unknown = await response.json().catch(() => null);
        const responseError =
          isRecord(data) && typeof data.error === "string"
            ? data.error
            : "Chat request failed.";
        throw new Error(responseError);
      }

      if (!response.body) {
        throw new Error("The chat service did not provide a response stream.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;

      const consumeLine = (line: string) => {
        if (!line.trim()) return;

        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          throw new Error("The chat service returned invalid stream data.");
        }
        if (!isRecord(event)) {
          throw new Error("The chat service returned an invalid stream event.");
        }
        if (typeof event.error === "string") {
          throw new Error(event.error);
        }
        if (typeof event.content === "string") {
          responseText += event.content;
          updateAssistantMessage(chatId, assistantMessageId, (message) => ({
            ...message,
            content: message.content + event.content,
          }));
        }
        if (Array.isArray(event.sources)) {
          const sources = event.sources.filter(isSourceRef);
          updateAssistantMessage(chatId, assistantMessageId, (message) => ({
            ...message,
            sources,
          }));
        }
        if (event.done === true) {
          completed = true;
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });

        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex !== -1) {
          consumeLine(buffer.slice(0, newlineIndex));
          buffer = buffer.slice(newlineIndex + 1);
          newlineIndex = buffer.indexOf("\n");
        }

        if (done) break;
      }
      if (buffer.trim()) consumeLine(buffer);
      if (!completed && !controller.signal.aborted) {
        throw new Error("The response stream ended before the answer was complete.");
      }
      if (!responseText && !controller.signal.aborted) {
        throw new Error("The model returned an empty response.");
      }
    } catch (requestError) {
      if (!controller.signal.aborted) {
        removeEmptyAssistantMessage(chatId, assistantMessageId);
        setFailedResponse(true);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Could not contact the model."
        );
      }
    } finally {
      if (generationRef.current?.controller === controller) {
        generationRef.current = null;
        setLoading(false);
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    }
  };

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    const content = input.trim();
    if (!historyReady || !content || loading) return;

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content,
    };
    const assistantMessage: Message = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
    };
    const chatId = activeChatId ?? crypto.randomUUID();
    const currentMessages = (activeChat?.messages ?? []).filter(
      (message) => message.role === "user" || message.content.trim().length > 0
    );
    const chat: ChatSession = {
      id: chatId,
      title: activeChat?.title ?? makeChatTitle(content),
      updatedAt: new Date().toISOString(),
      messages: [...currentMessages, userMessage, assistantMessage],
    };

    setChats((current) => [
      chat,
      ...current.filter((item) => item.id !== chatId),
    ]);
    setActiveChatId(chatId);
    setInput("");
    setError(null);
    setFailedResponse(false);

    void streamAssistantResponse(
      chatId,
      [...currentMessages, userMessage].map(({ role, content: messageContent }) => ({
        role,
        content: messageContent,
      })),
      assistantMessage.id
    );
  };

  const startNewChat = () => {
    stopGeneration();
    setActiveChatId(null);
    setInput("");
    setError(null);
    setFailedResponse(false);
    setHistoryOpen(false);
    inputRef.current?.focus();
  };

  const selectChat = (chatId: string) => {
    stopGeneration();
    setActiveChatId(chatId);
    setInput("");
    setError(null);
    setFailedResponse(false);
    setHistoryOpen(false);
  };

  const regenerateFromUserMessage = (userIndex: number) => {
    if (loading || !activeChatId || userIndex < 0) return;

    const requestMessages = messages
      .slice(0, userIndex + 1)
      .map(({ role, content }) => ({ role, content }));
    const assistantMessage: Message = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
    };
    const updatedMessages = [...messages.slice(0, userIndex + 1), assistantMessage];

    setChats((current) =>
      current.map((chat) =>
        chat.id === activeChatId
          ? {
              ...chat,
              updatedAt: new Date().toISOString(),
              messages: updatedMessages,
            }
          : chat
      )
    );
    void streamAssistantResponse(
      activeChatId,
      requestMessages,
      assistantMessage.id
    );
  };

  const regenerateAnswer = (assistantMessageId: string) => {
    const assistantIndex = messages.findIndex(
      (message) => message.id === assistantMessageId
    );
    const userIndex = messages
      .slice(0, assistantIndex)
      .findLastIndex((message) => message.role === "user");
    regenerateFromUserMessage(userIndex);
  };

  const retryLatestResponse = () => {
    const userIndex = messages.findLastIndex((message) => message.role === "user");
    regenerateFromUserMessage(userIndex);
  };

  const copyMessage = async (message: Message) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMessageId(message.id);
      window.setTimeout(() => setCopiedMessageId(null), 1500);
    } catch {
      setError("Could not copy this answer. Check your browser clipboard permissions.");
    }
  };

  const fillPrompt = (prompt: string) => {
    setInput(prompt);
    inputRef.current?.focus();
  };

  const renderComposer = (variant: "hero" | "dock") => (
    <form
      onSubmit={send}
      className={`chat-prompt-card chat-prompt-card--${variant}`}
    >
      <textarea
        ref={inputRef}
        value={input}
        disabled={!historyReady}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !loading) {
            event.preventDefault();
            void send();
          }
        }}
        rows={variant === "hero" ? 2 : 1}
        placeholder={
          variant === "hero"
            ? "Tell us what you’re looking to build..."
            : "Ask about services, pricing, or your next idea..."
        }
        className="chat-prompt-input"
        aria-label="Message AI Chatbot"
      />
      <div className="chat-prompt-footer">
        {variant === "hero" && (
          <div className="chat-prompt-ideas">
            {promptIdeas.map((idea) => (
              <button
                key={idea.label}
                type="button"
                className="chat-prompt-chip"
                onClick={() => fillPrompt(idea.prompt)}
              >
                {idea.label}
              </button>
            ))}
          </div>
        )}
        {loading ? (
          <button
            type="button"
            onClick={stopGeneration}
            className="chat-submit-button chat-stop-button"
            aria-label="Stop generating"
            title="Stop generating"
          >
            <Square size={15} fill="currentColor" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!historyReady || !input.trim()}
            className="chat-submit-button"
            aria-label="Send message"
          >
            <ArrowUp size={17} />
            {variant === "hero" && <span>Ask</span>}
          </button>
        )}
      </div>
    </form>
  );

  const errorNotice = error ? (
    <div
      role="alert"
      className="chat-error-notice rounded-xl border border-red-300/25 bg-red-950/50 px-4 py-3 text-sm text-red-100"
    >
      <span>{error}</span>
      {failedResponse && activeChatId && (
        <button type="button" onClick={retryLatestResponse}>
          Retry
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className="chat-screen">
      <button
        type="button"
        className="chat-history-toggle"
        onClick={() => setHistoryOpen(true)}
        aria-expanded={historyOpen}
        aria-label="Open chat history"
      >
        <MessagesSquare size={16} />
        <span>History</span>
      </button>
      {historyOpen && (
        <>
          <button
            type="button"
            className="chat-history-backdrop"
            onClick={() => setHistoryOpen(false)}
            aria-label="Close chat history"
          />
          <aside className="chat-history-panel" aria-label="Chat history">
            <div className="chat-history-header">
              <h2>Chat history</h2>
              <button
                type="button"
                className="chat-icon-button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close chat history"
              >
                <X size={17} />
              </button>
            </div>
            <button
              type="button"
              className="chat-history-new"
              onClick={startNewChat}
              disabled={!historyReady}
            >
              <Plus size={16} />
              <span>New chat</span>
            </button>
            {chats.length === 0 ? (
              <p className="chat-history-empty">Your saved chats will appear here.</p>
            ) : (
              <nav className="chat-history-list" aria-label="Saved chats">
                {chats.map((chat) => (
                  <button
                    key={chat.id}
                    type="button"
                    className={`chat-history-item ${
                      chat.id === activeChatId ? "chat-history-item--active" : ""
                    }`}
                    onClick={() => selectChat(chat.id)}
                    aria-current={chat.id === activeChatId ? "page" : undefined}
                  >
                    <span>{chat.title}</span>
                    <time dateTime={chat.updatedAt}>
                      {new Date(chat.updatedAt).toLocaleDateString()}
                    </time>
                  </button>
                ))}
              </nav>
            )}
          </aside>
        </>
      )}
      <main
        className={`chat-main ${
          messages.length === 0
            ? "chat-main--welcome"
            : "chat-main--conversation"
        }`}
      >
        {messages.length === 0 ? (
          <section className="chat-hero">
            <div className="chat-welcome-greeting">
              <h1>Hi there, what can I help you build?</h1>
              <p>Ask about services, pricing, or your next idea.</p>
            </div>
            <div className="chat-hero-composer">
              {errorNotice}
              {renderComposer("hero")}
            </div>
          </section>
        ) : (
          <section className="chat-conversation">
            <div className="chat-conversation-actions">
              <button
                type="button"
                onClick={startNewChat}
                className="chat-new-button"
              >
                <Plus size={14} />
                <span>New chat</span>
              </button>
            </div>
            <div ref={messageListRef} className="chat-message-list">
              {messages.map((message) => {
                if (message.role === "assistant" && !message.content) return null;

                return (
                  <div
                    key={message.id}
                    className={`chat-message-row ${
                      message.role === "user" ? "chat-message-row--user" : ""
                    }`}
                  >
                    <div
                      className={`chat-message ${
                        message.role === "user"
                          ? "chat-message--user"
                          : "chat-message--assistant"
                      }`}
                    >
                      {message.role === "assistant" ? (
                        <div className="chat-markdown">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {message.content}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        message.content
                      )}
                      {message.sources && message.sources.length > 0 && (
                        <div className="chat-message-sources">
                          <span>Sources</span>
                          {message.sources.map((source, index) => (
                            <span
                              key={source.id}
                              className="chat-source-chip"
                              title={source.id}
                            >
                              S{index + 1} · {source.title}
                            </span>
                          ))}
                        </div>
                      )}
                      {message.role === "assistant" && (
                        <div className="chat-message-actions">
                          <button
                            type="button"
                            onClick={() => void copyMessage(message)}
                            aria-label="Copy answer"
                          >
                            <Copy size={13} />
                            <span>
                              {copiedMessageId === message.id ? "Copied" : "Copy"}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => regenerateAnswer(message.id)}
                            disabled={loading}
                            aria-label="Regenerate answer"
                          >
                            <RefreshCw size={13} />
                            <span>Regenerate</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {waitingForFirstToken && (
                <div className="chat-message-row">
                  <div className="chat-message chat-message--assistant chat-thinking">
                    <LatticeLoader
                      label="Thinking"
                      color="currentColor"
                      cellSize={6}
                      gap={2}
                      fontSize={14}
                      step={90}
                      showTimer
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="chat-dock">
              {errorNotice}
              {renderComposer("dock")}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
