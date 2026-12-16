export const runtime = "nodejs";

type ChatRole = "user" | "assistant";

interface ChatMessage {
  role: ChatRole;
  content: string;
}

interface ChatRequest {
  messages?: unknown;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
}

const serviceUrl = (
  process.env.PYTHON_CHAT_SERVICE_URL?.trim() || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Record<string, unknown>;
  return (
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string" &&
    message.content.trim().length > 0
  );
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const chatRequest = body as ChatRequest;
  const messages = Array.isArray(chatRequest.messages)
    ? chatRequest.messages.filter(isChatMessage).slice(-21)
    : [];

  if (messages.length === 0) {
    return Response.json({ error: "A message is required." }, { status: 400 });
  }

  const requestedTemperature = chatRequest.temperature;
  const temperature =
    typeof requestedTemperature === "number" && Number.isFinite(requestedTemperature)
      ? Math.min(2, Math.max(0, requestedTemperature))
      : 0.4;
  const requestedMaxTokens = chatRequest.maxTokens;
  const maxTokens =
    typeof requestedMaxTokens === "number" && Number.isFinite(requestedMaxTokens)
      ? Math.min(4096, Math.max(64, Math.round(requestedMaxTokens)))
      : 400;
  const streaming = chatRequest.stream === true;

  try {
    const response = await fetch(`${serviceUrl}/chat`, {
      method: "POST",
      signal: AbortSignal.any([
        request.signal,
        AbortSignal.timeout(180_000),
      ]),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, temperature, maxTokens, stream: streaming }),
    });

    if (streaming && response.ok) {
      if (!response.body) {
        return Response.json(
          { error: "The chat service did not provide a response stream." },
          { status: 502 }
        );
      }

      return new Response(response.body, {
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
        },
      });
    }

    const data = (await response.json().catch(() => null)) as
      | { content?: unknown; error?: unknown; sources?: unknown }
      | null;

    if (!response.ok) {
      return Response.json(
        {
          error:
            typeof data?.error === "string"
              ? data.error
              : `Python chat service returned ${response.status}.`,
        },
        { status: response.status >= 500 ? 502 : response.status }
      );
    }

    if (typeof data?.content !== "string" || !data.content.trim()) {
      return Response.json(
        { error: "The Ollama model did not return a final answer." },
        { status: 502 }
      );
    }

    return Response.json({
      content: data.content.trim(),
      ...(Array.isArray(data.sources) ? { sources: data.sources } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown service error";
    return Response.json(
      { error: `Could not reach the Python chat service at ${serviceUrl}. ${message}` },
      { status: 502 }
    );
  }
}

export async function GET() {
  try {
    const response = await fetch(`${serviceUrl}/health`, {
      signal: AbortSignal.timeout(5000),
    });
    const data = (await response.json().catch(() => null)) as
      | { ready?: unknown; model?: unknown; error?: unknown }
      | null;

    if (!response.ok || data?.ready !== true) {
      return Response.json(
        {
          ready: false,
          model: typeof data?.model === "string" ? data.model : undefined,
          error:
            typeof data?.error === "string"
              ? data.error
              : "Python chat service is not ready.",
        },
        { status: 503 }
      );
    }

    return Response.json(data);
  } catch {
    return Response.json(
      { ready: false, error: `Python chat service is unavailable at ${serviceUrl}.` },
      { status: 503 }
    );
  }
}
