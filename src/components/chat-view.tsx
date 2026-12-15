"use client";

import { type FormEvent, useRef, useState } from "react";
import { ArrowUp, Loader2, RotateCcw } from "lucide-react";
import { LatticeLoader } from "@/components/lattice-loader";

type Message = {
  role: "user" | "assistant";
  content: string;
};

const promptIdeas = [
  { label: "Services", prompt: "What services does Nexora offer?" },
  { label: "Pricing", prompt: "Can you share your service pricing?" },
  { label: "Portfolio", prompt: "Show me examples from your portfolio." },
  { label: "Contact", prompt: "How can I discuss a project with your team?" },
];

export function ChatView() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const content = input.trim();
    if (!content || loading) return;

    const nextMessages: Message[] = [...messages, { role: "user", content }];
    setMessages(nextMessages);
    setInput("");
    setError(null);
    setLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages,
          temperature: 0.7,
          maxTokens: 2048,
        }),
      });
      const data = (await response.json()) as {
        content?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || "Chat request failed.");
      }
      if (!data.content) {
        throw new Error("The model returned an empty response.");
      }

      setMessages((current) => [
        ...current,
        { role: "assistant", content: data.content ?? "" },
      ]);
    } catch (requestError) {
      setMessages((current) => current.slice(0, -1));
      setInput(content);
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not contact the model."
      );
    } finally {
      setLoading(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const reset = () => {
    setMessages([]);
    setError(null);
    setInput("");
    inputRef.current?.focus();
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
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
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
        <div className="chat-prompt-ideas">
          {variant === "hero" ? (
            promptIdeas.map((idea) => (
              <button
                key={idea.label}
                type="button"
                className="chat-prompt-chip"
                onClick={() => fillPrompt(idea.prompt)}
              >
                {idea.label}
              </button>
            ))
          ) : (
            <span className="chat-local-note">
              <span className="chat-local-dot" />
              Local Ollama
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={!input.trim() || loading}
          className="chat-submit-button"
          aria-label="Send message"
        >
          {loading ? (
            <Loader2 size={17} className="animate-spin" />
          ) : (
            <ArrowUp size={17} />
          )}
          {variant === "hero" && <span>Ask</span>}
        </button>
      </div>
    </form>
  );

  const errorNotice = error ? (
    <div
      role="alert"
      className="rounded-xl border border-red-300/25 bg-red-950/50 px-4 py-3 text-sm text-red-100"
    >
      {error}
    </div>
  ) : null;

  return (
    <div className="chat-screen">
      <svg
        className="chat-background-waves"
        viewBox="0 0 1440 240"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 94 C180 32 300 154 480 94 S780 34 960 94 1260 150 1440 88" />
        <path d="M0 142 C200 84 310 204 520 142 S830 82 1030 142 1270 196 1440 132" />
        <path d="M0 190 C180 132 320 242 500 188 S800 130 1000 190 1280 242 1440 182" />
      </svg>

      <main
        className={`chat-main ${
          messages.length === 0 ? "chat-main--welcome" : "chat-main--conversation"
        }`}
      >
        {messages.length === 0 ? (
          <section className="chat-hero">
            <div className="chat-hero-composer">
              {errorNotice}
              {renderComposer("hero")}
            </div>
          </section>
        ) : (
          <section className="chat-conversation">
            <div className="chat-conversation-actions">
              <button type="button" onClick={reset} className="chat-new-button">
                <RotateCcw size={14} />
                <span>New chat</span>
              </button>
            </div>
            <div className="chat-message-list">
              {messages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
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
                    {message.content}
                  </div>
                </div>
              ))}
              {loading && (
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
