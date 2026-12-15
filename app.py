import json
import math
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from huggingface_hub import InferenceClient

ROOT_DIR = Path(__file__).resolve().parent
load_dotenv(ROOT_DIR / ".env.local")

MODEL = os.getenv("HF_MODEL", "Qwen/Qwen3-14B:deepinfra")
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
AGENCY_DATA = json.dumps(knowledge, ensure_ascii=False)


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

        ready = bool(os.getenv("HF_TOKEN", "").strip())
        send_json(
            self,
            200 if ready else 503,
            {
                "ready": ready,
                "model": MODEL,
                **({} if ready else {"error": "Set HF_TOKEN in .env.local."}),
            },
        )

    def do_POST(self) -> None:
        if self.path != "/chat":
            send_json(self, 404, {"error": "Not found."})
            return

        token = os.getenv("HF_TOKEN", "").strip()
        if not token:
            send_json(self, 500, {"error": "Hosted model is not configured. Set HF_TOKEN."})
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
        if not messages or any(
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

        prompt_messages = [
            {
                "role": "system",
                "content": (
                    SYSTEM_PROMPT
                    + "\n\nAgency Knowledge Base:\n"
                    + AGENCY_DATA
                ),
            },
            *messages,
        ]

        try:
            client = InferenceClient(api_key=token)
            response = client.chat.completions.create(
                model=MODEL,
                messages=prompt_messages,
                max_tokens=max_tokens,
                temperature=temperature,
            )
            answer = response.choices[0].message.content
            if not isinstance(answer, str) or not answer.strip():
                send_json(self, 502, {"error": "The hosted model returned an empty answer."})
                return
            send_json(self, 200, {"content": answer.strip()})
        except Exception as error:
            send_json(self, 502, {"error": f"Hugging Face API error: {error}"})


if __name__ == "__main__":
    print(f"Python chat service listening on http://{HOST}:{PORT}")
    print(f"Using model: {MODEL}")
    print(f"Knowledge base: {KNOWLEDGE_BASE_PATH}")
    with ThreadingHTTPServer((HOST, PORT), ChatHandler) as server:
        server.serve_forever()
