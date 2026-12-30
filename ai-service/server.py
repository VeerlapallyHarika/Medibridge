import json
import os
import logging
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from ai_service.orchestrator import run_clinical_support
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

logger = logging.getLogger("medibridge.ai_service")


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

        # Validate request size.
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send(400, {"error": "invalid_content_length"})
            return

        if length <= 0:
            self._send(400, {"error": "empty_request_body"})
            return

        if length > 1_000_000:
            self._send(413, {"error": "invalid_request_size"})
            return

        # Parse JSON separately from AI execution.
        try:
            raw_body = self.rfile.read(length)
            if len(raw_body) != length:
                self._send(400, {"error": "incomplete_request_body"})
                return

            payload = json.loads(raw_body)
        except (ValueError, UnicodeDecodeError):
            self._send(400, {"error": "invalid_json"})
            return

        # Validate the JSON structure.
        if not isinstance(payload, dict):
            self._send(400, {"error": "request_body_must_be_object"})
            return

        message = payload.get("message")
        if not isinstance(message, str) or not message.strip():
            self._send(400, {"error": "message_required"})
            return

        if payload.get("consent") is not True:
            self._send(403, {"error": "explicit_consent_required"})
            return

        patient_context = payload.get("patient_context", {})
        if not isinstance(patient_context, dict):
            self._send(400, {"error": "patient_context_must_be_object"})
            return

        # Execute the AI workflow.
        try:
            result = run_clinical_support(
                message=message.strip(),
                patient_context=patient_context,
            )
            self._send(200, result)
        except Exception as exc:
            # Log only the exception type. Never log patient data,
            # provider error messages, prompts, or API credentials.
            logger.error(
                "AI workflow failed. Exception type: %s",
                type(exc).__name__,
            )

            self._send(
                500,
                {
                    "error": "ai_workflow_failed",
                    "message": "Check server logs.",
                },
            )


    def log_message(self, format: str, *args) -> None:
        # Keep request content out of routine logs.
        super().log_message(format, *args)


if __name__ == "__main__":
    host = os.getenv("AI_SERVICE_HOST", "127.0.0.1")
    port = int(os.getenv("AI_SERVICE_PORT", "8090"))
    ThreadingHTTPServer((host, port), RequestHandler).serve_forever()
