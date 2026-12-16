import json
import math
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent
load_dotenv(ROOT_DIR / ".env.local")

MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:1.5b-instruct")
OLLAMA_BASE_URL = os.getenv(
    "OLLAMA_BASE_URL", "http://127.0.0.1:11434"
).rstrip("/")
OLLAMA_KEEP_ALIVE = os.getenv("OLLAMA_KEEP_ALIVE", "30m")
KNOWLEDGE_BASE_PATH = Path(
    os.getenv(
        "KNOWLEDGE_BASE_PATH",
        str(Path.home() / "Downloads" / "nexora_agency_knowledge_base.json"),
    )
).expanduser()
HOST = "127.0.0.1"
PORT = int(os.getenv("PYTHON_CHAT_SERVICE_PORT", "8000"))
if not 1 <= PORT <= 65535:
    raise ValueError("PYTHON_CHAT_SERVICE_PORT must be between 1 and 65535.")

with KNOWLEDGE_BASE_PATH.open("r", encoding="utf-8") as knowledge_file:
    knowledge: Any = json.load(knowledge_file)

if not isinstance(knowledge, dict) or not isinstance(
    knowledge.get("system_prompt"), str
):
    raise ValueError(
        f"{KNOWLEDGE_BASE_PATH} must contain a string 'system_prompt' field."
    )

SYSTEM_PROMPT = knowledge["system_prompt"]
STOP_WORDS = {
    "a", "about", "an", "and", "are", "as", "at", "be", "can", "could",
    "do", "does", "for", "from", "give", "how", "i", "in", "is", "it",
    "hello", "hey", "hi", "me", "morning", "of", "on", "or", "our",
    "please", "share", "show", "tell",
    "that", "the", "their", "there", "this", "to", "us", "we", "what",
    "when", "where", "which", "who", "with", "would", "you", "your",
}
TERM_ALIASES = {
    "apps": "app",
    "budget": "price",
    "cost": "price",
    "costs": "price",
    "fees": "price",
    "pricing": "price",
    "prices": "price",
    "quote": "price",
    "quotation": "price",
    "quotations": "price",
    "services": "service",
    "timeline": "timeline",
    "timelines": "timeline",
    "duration": "timeline",
    "durations": "timeline",
    "websites": "website",
    "projects": "project",
    "samples": "portfolio",
    "works": "portfolio",
    "maintenance": "support",
}
FOCUS_TERMS = {
    "app",
    "automation",
    "branding",
    "chatbot",
    "design",
    "marketing",
    "mobile",
    "payment",
    "portfolio",
    "refund",
    "support",
    "website",
}


def build_knowledge_documents(data: dict[str, Any]) -> list[dict[str, str]]:
    documents: list[dict[str, str]] = []

    def add_document(identifier: str, title: str, content: Any) -> None:
        documents.append(
            {
                "id": identifier,
                "title": title,
                "content": json.dumps(content, ensure_ascii=False),
            }
        )

    agency = data.get("agency")
    if isinstance(agency, dict):
        add_document("agency:profile", "Agency profile and contact", agency)

    services = data.get("services")
    if isinstance(services, list):
        for service in services:
            if isinstance(service, dict):
                identifier = str(service.get("id", len(documents)))
                title = str(service.get("name", "Agency service"))
                add_document(f"service:{identifier}", f"Service: {title}", service)

    portfolio = data.get("portfolio")
    if isinstance(portfolio, list):
        for project in portfolio:
            if isinstance(project, dict):
                title = str(project.get("name", "Portfolio example"))
                identifier = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
                add_document(f"portfolio:{identifier}", f"Portfolio: {title}", project)

    faqs = data.get("faqs")
    if isinstance(faqs, list):
        for index, faq in enumerate(faqs, start=1):
            if isinstance(faq, dict):
                question = str(faq.get("question", f"Frequently asked question {index}"))
                add_document(f"faq:{index}", f"FAQ: {question}", faq)

    policies = data.get("policies")
    if isinstance(policies, dict):
        for name, policy in policies.items():
            add_document(f"policy:{name}", f"Policy: {name.replace('_', ' ')}", policy)

    return documents


KNOWLEDGE_DOCUMENTS = build_knowledge_documents(knowledge)


def normalize_terms(text: str) -> list[str]:
    terms = re.findall(r"[a-z0-9]+", text.lower())
    return [
        TERM_ALIASES.get(term, term)
        for term in terms
        if term not in STOP_WORDS and len(term) > 1
    ]


def retrieve_knowledge(query: str, limit: int = 5) -> list[dict[str, str]]:
    query_terms = set(normalize_terms(query))
    if not query_terms:
        return []

    ranked: list[tuple[int, int, dict[str, str]]] = []
    for index, document in enumerate(KNOWLEDGE_DOCUMENTS):
        title_terms = normalize_terms(document["title"])
        content_terms = normalize_terms(document["content"])
        document_terms = set(title_terms + content_terms)
        if (
            "price" in query_terms
            and document["id"].startswith("portfolio:")
            and "portfolio" not in query_terms
            and not set(title_terms).intersection(query_terms)
        ):
            continue
        if query_terms.intersection(FOCUS_TERMS) and not query_terms.intersection(
            FOCUS_TERMS.intersection(document_terms)
        ):
            continue
        score = sum(
            title_terms.count(term) * 3 + min(content_terms.count(term), 5)
            for term in query_terms
        )
        for topic, source_prefix in (
            ("portfolio", "portfolio:"),
            ("service", "service:"),
            ("faq", "faq:"),
            ("policy", "policy:"),
        ):
            if topic in query_terms and document["id"].startswith(source_prefix):
                score += 4
        if score:
            ranked.append((score, -index, document))

    ranked.sort(reverse=True, key=lambda result: (result[0], result[1]))
    if not ranked:
        return []

    minimum_score = (
        1 if len(query_terms) == 1 else max(1, math.ceil(ranked[0][0] * 0.25))
    )
    return [
        document
        for score, _, document in ranked
        if score >= minimum_score
    ][:limit]


def send_stream_event(handler: BaseHTTPRequestHandler, data: dict[str, Any]) -> None:
    handler.wfile.write((json.dumps(data, ensure_ascii=False) + "\n").encode("utf-8"))
    handler.wfile.flush()


def send_json(handler: BaseHTTPRequestHandler, status: int, data: dict[str, Any]) -> None:
    body = json.dumps(data).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


class ChatHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path != "/health":
            send_json(self, 404, {"error": "Not found."})
            return

        try:
            with urlopen(f"{OLLAMA_BASE_URL}/api/tags", timeout=5) as response:
                data = json.loads(response.read())
            models = data.get("models", []) if isinstance(data, dict) else []
            available_models = {
                item.get("name")
                for item in models
                if isinstance(item, dict) and isinstance(item.get("name"), str)
            }
            ready = MODEL in available_models
            send_json(
                self,
                200 if ready else 503,
                {
                    "ready": ready,
                    "model": MODEL,
                    **(
                        {}
                        if ready
                        else {
                            "error": (
                                f"Model '{MODEL}' is not installed in Ollama. "
                                f"Run 'ollama pull {MODEL}'."
                            )
                        }
                    ),
                },
            )
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as error:
            send_json(
                self,
                503,
                {
                    "ready": False,
                    "model": MODEL,
                    "error": f"Could not reach Ollama at {OLLAMA_BASE_URL}: {error}",
                },
            )

    def do_POST(self) -> None:
        if self.path != "/chat":
            send_json(self, 404, {"error": "Not found."})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            send_json(self, 400, {"error": "Invalid Content-Length header."})
            return

        if content_length <= 0 or content_length > 1_000_000:
            send_json(self, 400, {"error": "Request body must be between 1 byte and 1 MB."})
            return

        try:
            body = json.loads(self.rfile.read(content_length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            send_json(self, 400, {"error": "Invalid request body."})
            return

        if not isinstance(body, dict) or not isinstance(body.get("messages"), list):
            send_json(self, 400, {"error": "A messages array is required."})
            return

        messages = body["messages"][-21:]
        if not messages or not any(
            isinstance(message, dict) and message.get("role") == "user"
            for message in messages
        ) or any(
            not isinstance(message, dict)
            or not isinstance(message.get("role"), str)
            or message.get("role") not in {"user", "assistant"}
            or not isinstance(message.get("content"), str)
            or not message["content"].strip()
            for message in messages
        ):
            send_json(self, 400, {"error": "Messages must have a valid role and non-empty content."})
            return

        temperature = body.get("temperature", 0.4)
        if (
            isinstance(temperature, bool)
            or not isinstance(temperature, (int, float))
            or not math.isfinite(temperature)
        ):
            temperature = 0.4
        temperature = min(2.0, max(0.0, float(temperature)))

        max_tokens = body.get("maxTokens", 400)
        if (
            isinstance(max_tokens, bool)
            or not isinstance(max_tokens, (int, float))
            or not math.isfinite(max_tokens)
        ):
            max_tokens = 400
        max_tokens = min(4096, max(64, round(max_tokens)))

        streaming = body.get("stream") is True
        recent_questions = [
            message["content"]
            for message in messages
            if message["role"] == "user"
        ][-2:]
        documents = retrieve_knowledge(" ".join(recent_questions))
        sources = [
            {"id": document["id"], "title": document["title"]}
            for document in documents
        ]
        knowledge_context = "\n\n".join(
            f"[S{index}] {document['title']}\n{document['content']}"
            for index, document in enumerate(documents, start=1)
        )
        if not knowledge_context:
            knowledge_context = "No relevant knowledge-base entries were found for this question."

        prompt_messages = [
            {
                "role": "system",
                "content": (
                    SYSTEM_PROMPT
                    + "\n\nUse only the relevant knowledge below for agency-specific facts. "
                    "Cite factual details with the matching source label, such as [S1]. "
                    "If the answer is not supported by these sources, say so.\n\n"
                    + knowledge_context
                ),
            },
            *messages,
        ]

        request = Request(
            f"{OLLAMA_BASE_URL}/api/chat",
            data=json.dumps(
                {
                    "model": MODEL,
                    "messages": prompt_messages,
                    "stream": streaming,
                    "keep_alive": OLLAMA_KEEP_ALIVE,
                    "options": {
                        "num_predict": max_tokens,
                        "temperature": temperature,
                    },
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        headers_sent = False
        try:
            with urlopen(request, timeout=180) as response:
                if streaming:
                    self.send_response(200)
                    self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
                    self.send_header("Cache-Control", "no-cache, no-transform")
                    self.send_header("Connection", "close")
                    self.end_headers()
                    headers_sent = True
                    send_stream_event(self, {"sources": sources})

                    for line in response:
                        if not line.strip():
                            continue
                        chunk = json.loads(line)
                        if not isinstance(chunk, dict):
                            continue
                        model_message = chunk.get("message")
                        content = (
                            model_message.get("content")
                            if isinstance(model_message, dict)
                            else None
                        )
                        if isinstance(content, str) and content:
                            send_stream_event(self, {"content": content})
                        if chunk.get("done") is True:
                            break

                    send_stream_event(self, {"done": True})
                    return

                result = json.loads(response.read())
            model_message = result.get("message") if isinstance(result, dict) else None
            answer = (
                model_message.get("content")
                if isinstance(model_message, dict)
                else None
            )
            if not isinstance(answer, str) or not answer.strip():
                send_json(self, 502, {"error": "The Ollama model returned an empty answer."})
                return
            send_json(self, 200, {"content": answer.strip(), "sources": sources})
        except (BrokenPipeError, ConnectionResetError):
            return
        except HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")
            error_message = f"Ollama returned HTTP {error.code}: {detail[:300]}"
            if headers_sent:
                send_stream_event(self, {"error": error_message})
            else:
                send_json(self, 502, {"error": error_message})
        except (URLError, TimeoutError, json.JSONDecodeError) as error:
            error_message = f"Could not reach Ollama at {OLLAMA_BASE_URL}: {error}"
            if headers_sent:
                send_stream_event(self, {"error": error_message})
            else:
                send_json(self, 502, {"error": error_message})


if __name__ == "__main__":
    print(f"Python chat service listening on http://{HOST}:{PORT}")
    print(f"Using Ollama model: {MODEL}")
    print(f"Knowledge base: {KNOWLEDGE_BASE_PATH}")
    with ThreadingHTTPServer((HOST, PORT), ChatHandler) as server:
        server.serve_forever()
