"""Application-Layer Web Application Firewall (WAF) & Rate Limiter for Material Intelligence."""

from __future__ import annotations

from collections import deque
import re
import threading
import time
from typing import Any
from urllib.parse import unquote

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

MAX_BODY_BYTES = 512 * 1024  # 512 KB 單筆請求上限
WINDOW_SECONDS = 60

# 精準惡意特徵規則（避免誤殺 >= 80 °C、PA66-GF30 等合法材料工程字串）
WAF_RULES: list[tuple[str, re.Pattern[str]]] = [
    (
        "SQL_INJECTION",
        re.compile(
            r"(?i)(?:"
            r"\bunion\s+(?:all\s+)?select\b|"
            r"\b(?:drop|truncate|alter)\s+(?:table|database)\b|"
            r"(?:\'|\")\s*(?:or|and)\s+(?:\'?\d+\'?\s*=\s*\'?\d+\'?|true|false)|"
            r";\s*(?:select|insert|update|delete|drop|exec|execute)\b|"
            r"\b(?:sleep|benchmark|waitfor\s+delay)\s*\("
            r")"
        ),
    ),
    (
        "XSS_PAYLOAD",
        re.compile(
            r"(?i)(?:"
            r"<\s*(?:script|iframe|object|embed|svg|img|style|link|meta)\b[^>]*>|"
            r"\b(?:javascript|vbscript)\s*:|"
            r"\bon(?:error|load|click|mouseover|focus|submit|input)\s*="
            r")"
        ),
    ),
    (
        "PATH_TRAVERSAL",
        re.compile(r"(?i)(?:\.\./|\.\.\\|%2e%2e%2f|%2e%2e/|%2e%2e\\)"),
    ),
    (
        "COMMAND_INJECTION",
        re.compile(
            r"(?i)(?:;|\||&&|\$\(|`)\s*(?:cat|ls|pwd|whoami|id|uname|curl|wget|bash|sh|cmd|powershell|nc|python)\b"
        ),
    ),
]


def inspect_text_for_threats(text: str) -> str | None:
    """Return matched WAF rule name if malicious signature is detected, else None."""
    if not text:
        return None
    decoded = unquote(text)
    for target in (text, decoded):
        for rule_name, pattern in WAF_RULES:
            if pattern.search(target):
                return rule_name
    return None


class MaterialFirewallMiddleware(BaseHTTPMiddleware):
    """Edge-to-API security middleware providing WAF inspection, rate limiting, and security headers."""

    def __init__(self, app: Any) -> None:
        super().__init__(app)
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}
        self._stats: dict[str, int] = {
            "total_inspected": 0,
            "blocked_waf": 0,
            "blocked_rate_limit": 0,
            "blocked_payload_size": 0,
        }
        self._recent_events: deque[dict[str, Any]] = deque(maxlen=25)

    def _client_ip(self, request: Request) -> str:
        xff = request.headers.get("x-forwarded-for", "")
        if xff:
            return xff.split(",")[0].strip()
        return request.client.host if request.client else "unknown"

    def _rate_limit_quota(self, method: str, path: str) -> tuple[str, int]:
        if path.startswith("/api/ai-match"):
            return ("ai_match", 20)
        if method in {"POST", "PUT", "PATCH", "DELETE"}:
            return ("write_api", 30)
        return ("read_api", 120)

    def _record_event(self, event_type: str, reason: str, ip: str, path: str) -> None:
        with self._lock:
            if event_type in self._stats:
                self._stats[event_type] += 1
            self._recent_events.appendleft(
                {
                    "timestamp": int(time.time()),
                    "event": event_type,
                    "reason": reason,
                    "client_ip": ip,
                    "path": path,
                }
            )

    def _check_rate_limit(self, ip: str, scope: str, limit: int) -> int | None:
        now = time.monotonic()
        key = f"{ip}:{scope}"
        with self._lock:
            q = self._buckets.get(key)
            if q is None:
                q = deque()
                self._buckets[key] = q
            cutoff = now - WINDOW_SECONDS
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, int(WINDOW_SECONDS - (now - q[0])))
                return retry_after
            q.append(now)
            # 避免記憶體累積過多舊 IP 桶
            if len(self._buckets) > 2000:
                stale_keys = [k for k, v in self._buckets.items() if not v or v[-1] < cutoff]
                for k in stale_keys[:500]:
                    self._buckets.pop(k, None)
        return None

    def get_telemetry(self) -> dict[str, Any]:
        with self._lock:
            return {
                "firewall_active": True,
                "mode": "enforce",
                "rules_loaded": [name for name, _ in WAF_RULES],
                "rate_limits_per_min": {
                    "ai_match": 20,
                    "write_api": 30,
                    "read_api": 120,
                },
                "max_body_bytes": MAX_BODY_BYTES,
                "stats": dict(self._stats),
                "recent_blocks": list(self._recent_events),
            }

    async def dispatch(self, request: Request, call_next: Any):
        path = request.url.path
        method = request.method.upper()
        ip = self._client_ip(request)

        with self._lock:
            self._stats["total_inspected"] += 1

        # 1. 速率限制檢查（排除 /api/health 探活）
        if path.startswith("/api/") and path != "/api/health":
            scope, limit = self._rate_limit_quota(method, path)
            retry_after = self._check_rate_limit(ip, scope, limit)
            if retry_after is not None:
                self._record_event("blocked_rate_limit", f"RATE_LIMIT_{scope.upper()}", ip, path)
                return self._apply_security_headers(
                    JSONResponse(
                        status_code=429,
                        content={
                            "detail": "Firewall rate limit exceeded. Please retry later.",
                            "firewall_rule": f"RATE_LIMIT_{scope.upper()}",
                        },
                        headers={"Retry-After": str(retry_after)},
                    ),
                    status="RateLimited",
                )

        # 2. 檢查 URL 路徑與 Query String
        raw_target = f"{path}?{request.url.query}" if request.url.query else path
        threat = inspect_text_for_threats(raw_target)
        if threat:
            self._record_event("blocked_waf", threat, ip, path)
            return self._apply_security_headers(
                JSONResponse(
                    status_code=403,
                    content={
                        "detail": f"Request blocked by application firewall ({threat}).",
                        "firewall_rule": threat,
                    },
                ),
                status=f"Blocked:{threat}",
            )

        # 3. 檢查 Request Body 大小與惡意注入特徵
        if method in {"POST", "PUT", "PATCH"}:
            content_len = request.headers.get("content-length")
            if content_len and content_len.isdigit() and int(content_len) > MAX_BODY_BYTES:
                self._record_event("blocked_payload_size", "PAYLOAD_TOO_LARGE", ip, path)
                return self._apply_security_headers(
                    JSONResponse(
                        status_code=413,
                        content={
                            "detail": "Request payload exceeds firewall size limit (512 KB).",
                            "firewall_rule": "PAYLOAD_TOO_LARGE",
                        },
                    ),
                    status="Blocked:PAYLOAD_TOO_LARGE",
                )

            body_bytes = await request.body()
            if len(body_bytes) > MAX_BODY_BYTES:
                self._record_event("blocked_payload_size", "PAYLOAD_TOO_LARGE", ip, path)
                return self._apply_security_headers(
                    JSONResponse(
                        status_code=413,
                        content={
                            "detail": "Request payload exceeds firewall size limit (512 KB).",
                            "firewall_rule": "PAYLOAD_TOO_LARGE",
                        },
                    ),
                    status="Blocked:PAYLOAD_TOO_LARGE",
                )

            if body_bytes:
                body_text = body_bytes.decode("utf-8", errors="ignore")
                body_threat = inspect_text_for_threats(body_text)
                if body_threat:
                    self._record_event("blocked_waf", body_threat, ip, path)
                    return self._apply_security_headers(
                        JSONResponse(
                            status_code=403,
                            content={
                                "detail": f"Payload blocked by application firewall ({body_threat}).",
                                "firewall_rule": body_threat,
                            },
                        ),
                        status=f"Blocked:{body_threat}",
                    )

        response = await call_next(request)
        return self._apply_security_headers(response, status="Active", is_api=path.startswith("/api/"))

    @staticmethod
    def _apply_security_headers(response: Any, status: str = "Active", is_api: bool = False) -> Any:
        if is_api:
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
        response.headers["X-Firewall-Status"] = status
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        return response


def install_firewall(application: FastAPI) -> None:
    """Attach MaterialFirewallMiddleware and register /api/firewall/status endpoint."""
    if getattr(application.state, "firewall_installed", False):
        return

    middleware_holder: dict[str, MaterialFirewallMiddleware] = {}

    def _factory(app: Any) -> MaterialFirewallMiddleware:
        mw = MaterialFirewallMiddleware(app)
        middleware_holder["instance"] = mw
        return mw

    application.add_middleware(_factory)
    application.state.firewall_installed = True

    @application.get("/api/firewall/status")
    def api_firewall_status() -> dict[str, Any]:
        mw = middleware_holder.get("instance")
        if mw is None:
            return {"firewall_active": True, "mode": "enforce", "stats": {}}
        return mw.get_telemetry()
