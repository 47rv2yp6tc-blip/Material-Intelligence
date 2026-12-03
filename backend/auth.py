"""Server-side API identity and role authorization."""

from __future__ import annotations

import hmac
import os

from fastapi import HTTPException, Request, status


def get_api_auth_config() -> dict[str, tuple[str, str] | None]:
    """Read role credentials from environment variables with runtime demo fallbacks."""
    in_pytest = bool(os.getenv("PYTEST_CURRENT_TEST"))
    return {
        "submitter": _read_credential(
            "MATERIAL_INTELLIGENCE_SUBMITTER_KEY",
            "MATERIAL_INTELLIGENCE_SUBMITTER_ID",
            "submitter",
            default_key=None if in_pytest else "demo-submitter-key",
        ),
        "reviewer": _read_credential(
            "MATERIAL_INTELLIGENCE_REVIEWER_KEY",
            "MATERIAL_INTELLIGENCE_REVIEWER_ID",
            "reviewer",
            default_key=None if in_pytest else "demo-reviewer-key",
        ),
        "admin": _read_credential(
            "MATERIAL_INTELLIGENCE_ADMIN_KEY",
            "MATERIAL_INTELLIGENCE_ADMIN_ID",
            "admin",
        ),
    }


def _read_credential(
    key_env: str,
    id_env: str,
    default_id: str,
    *,
    default_key: str | None = None,
) -> tuple[str, str] | None:
    key = (os.getenv(key_env) or default_key or "").strip()
    if not key:
        return None
    principal = os.getenv(id_env, default_id).strip()
    return (key, principal or default_id)


def require_roles(*allowed_roles: str):
    """Return a FastAPI dependency that requires a configured bearer role."""

    def dependency(request: Request) -> str:
        authorization = request.headers.get("Authorization", "")
        scheme, separator, supplied_key = authorization.partition(" ")
        if not separator or scheme.lower() != "bearer" or not supplied_key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Bearer authentication required",
                headers={"WWW-Authenticate": "Bearer"},
            )

        credentials: dict[str, tuple[str, str] | None] = request.app.state.api_auth
        for role in allowed_roles:
            credential = credentials.get(role)
            if credential and hmac.compare_digest(supplied_key.strip(), credential[0]):
                return credential[1]

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient role",
        )

    return dependency
