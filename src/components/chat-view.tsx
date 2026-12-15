"use client";

import { type FormEvent, useRef, useState } from "react";
import { ArrowUp, Loader2, RotateCcw } from "lucide-react";
import { ChatbotMark } from "@/components/brand";

type Message = {
  role: "user" | "assistant";
  content: string;
};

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

  return (
    <div className="flex h-dvh flex-col bg-black">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-5 py-4">
        <div className="flex items-center gap-2.5">
          <ChatbotMark size={20} />
          <span className="text-sm font-semibold">AI Chatbot</span>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={reset}
            className="flex h-9 items-center gap-2 rounded-xl border border-white/10 px-3 text-xs text-white/70 transition hover:bg-white/[0.07]"
          >
            <RotateCcw size={14} />
            New chat
          </button>
        )}
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-5">
        <div className="min-h-0 flex-1 overflow-y-auto pb-6">
          {messages.length === 0 ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center">
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
                <ChatbotMark size={32} />
              </div>
              <h1 className="text-2xl font-semibold tracking-tight">
                What can I help with?
              </h1>
              <p className="mt-2 max-w-md text-sm text-white/45">
                Start a conversation with your local Ollama model.
              </p>
            </div>
          ) : (
            <div className="space-y-5 py-4">
              {messages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
                  className={`flex ${
                    message.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-[15px] leading-7 ${
                      message.role === "user"
                        ? "bg-white text-black"
                        : "border border-white/10 bg-white/[0.04] text-white/90"
                    }`}
                  >
                    {message.content}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white/50">
                    <Loader2 size={15} className="animate-spin" />
                    Thinking
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="pb-5">
          {error && (
            <div className="mb-3 rounded-xl border border-red-400/20 bg-red-400/[0.08] px-4 py-3 text-sm text-red-200">
              {error}
            </div>
          )}
          <form
            onSubmit={send}
            className="flex items-end gap-2 rounded-2xl border border-white/12 bg-white/[0.05] p-2"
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
              rows={1}
              placeholder="Message AI Chatbot..."
              className="max-h-32 min-h-11 flex-1 resize-none bg-transparent px-3 py-3 text-[15px] outline-none placeholder:text-white/30"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-black transition disabled:cursor-not-allowed disabled:opacity-30"
              aria-label="Send message"
            >
              {loading ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <ArrowUp size={18} />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
