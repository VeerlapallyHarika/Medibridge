import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from ai_service.orchestrator import run_clinical_support


class RequestHandler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "http://localhost:5173")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS, GET")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self._send(204, {})

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send(200, {"status": "ok", "service": "medibridge-research-ai"})
        else:
            self._send(404, {"error": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/api/assistant/analyze":
            self._send(404, {"error": "not_found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 1_000_000:
                self._send(413, {"error": "invalid_request_size"})
                return
            payload = json.loads(self.rfile.read(length))
            message = str(payload.get("message", "")).strip()
            if not message:
                self._send(400, {"error": "message_required"})
                return
            if payload.get("consent") is not True:
                self._send(403, {"error": "explicit_consent_required"})
                return
            result = run_clinical_support(
                message=message,
                patient_context=payload.get("patient_context") or {},
            )
            self._send(200, result)
        except (ValueError, json.JSONDecodeError) as exc:
            self._send(400, {"error": str(exc)})
        except Exception:
            # Do not send provider errors, prompts, or patient content to clients.
            self._send(500, {"error": "ai_workflow_failed", "message": "Check server logs."})

    def log_message(self, format: str, *args) -> None:
        # Keep request content out of routine logs.
        super().log_message(format, *args)


if __name__ == "__main__":
    host = os.getenv("AI_SERVICE_HOST", "127.0.0.1")
    port = int(os.getenv("AI_SERVICE_PORT", "8090"))
    ThreadingHTTPServer((host, port), RequestHandler).serve_forever()
