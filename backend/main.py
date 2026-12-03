"""FastAPI application for Material Intelligence with strict data governance."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse

from .ai_recommender import recommend_materials
from .ai_llm_matcher import router as ai_llm_router
from .auth import get_api_auth_config, require_roles
from .config import (
    BACKUP_DIR,
    BASE_DIR,
    DB_PATH,
    PUBLIC_DATA_FILES,
    PUBLIC_HTML_FILES,
    PUBLIC_ROOT_ASSETS,
    SEED_MATERIALS_PATH,
)
from .database import backup_database, get_connection, is_turso_enabled
from .governance import (
    approve_review_item,
    create_data_source,
    get_data_source,
    get_material_detail,
    get_review_item,
    list_audit_logs,
    list_data_sources,
    list_materials,
    list_review_queue,
    reject_review_item,
    submit_to_review_queue,
)
from .schemas import (
    AIRecommendRequest,
    AIRecommendResponse,
    DataSourceCreate,
    ReviewApproveRequest,
    ReviewRejectRequest,
    ReviewSubmissionCreate,
)
from .seed import seed_from_materials_json


def create_app(
    db_path: Path = DB_PATH,
    backup_dir: Path = BACKUP_DIR,
    seed_path: Path = SEED_MATERIALS_PATH,
) -> FastAPI:
    """Create and configure a FastAPI app bound to the specified SQLite DB path."""

    _initialized_dbs: set[str] = set()

    def _ensure_db_ready(application: FastAPI) -> None:
        target = Path(application.state.db_path)
        turso_active = is_turso_enabled(target)
        db_key = f"turso:{target}" if turso_active else str(target)
        if db_key in _initialized_dbs and (turso_active or target.exists()):
            return
        if not turso_active:
            target.parent.mkdir(parents=True, exist_ok=True)
        seed_from_materials_json(
            db_path=target,
            seed_path=application.state.seed_path,
            actor="startup_init",
        )
        _initialized_dbs.add(db_key)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        _ensure_db_ready(application)
        yield

    application = FastAPI(
        title="Material Intelligence API",
        version="2.0.0",
        description="Local FastAPI + SQLite backend with human-in-the-loop review governance.",
        lifespan=lifespan,
    )

    from backend.firewall import install_firewall
    install_firewall(application)

    application.state.db_path = Path(db_path)
    application.state.backup_dir = Path(backup_dir)
    application.state.seed_path = Path(seed_path)
    application.state.api_auth = get_api_auth_config()

    @application.middleware("http")
    async def ensure_db_initialized_middleware(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            _ensure_db_ready(request.app)
        return await call_next(request)

    @application.get("/api/health")
    def health_check(request: Request) -> dict[str, Any]:
        target_db = request.app.state.db_path
        with get_connection(target_db) as conn:
            materials_count = conn.execute("SELECT COUNT(*) FROM materials").fetchone()[0]
            pending_reviews = conn.execute(
                "SELECT COUNT(*) FROM review_queue WHERE status = 'pending'"
            ).fetchone()[0]
        turso_active = is_turso_enabled(target_db)
        return {
            "status": "ok",
            "storage_mode": "turso-cloud" if turso_active else "local-sqlite",
            "database_ready": True if turso_active else target_db.exists(),
            "materials_count": materials_count,
            "pending_reviews": pending_reviews,
        }

    @application.post("/api/admin/init-db")
    def initialize_database(
        request: Request,
        principal: str = Depends(require_roles("admin")),
    ) -> dict[str, Any]:
        counts = seed_from_materials_json(
            db_path=request.app.state.db_path,
            seed_path=request.app.state.seed_path,
            actor=principal,
        )
        return {"status": "initialized", "imported": counts}

    @application.post("/api/admin/backup")
    def trigger_backup(
        request: Request,
        principal: str = Depends(require_roles("admin")),
    ) -> dict[str, Any]:
        backup_path = backup_database(
            db_path=request.app.state.db_path,
            backup_dir=request.app.state.backup_dir,
            actor=principal,
        )
        return {"status": "backed_up", "backup_file": backup_path.name}

    @application.get("/api/materials")
    def api_list_materials(
        request: Request,
        q: str | None = Query(default=None, description="Search keyword"),
        include_details: bool = Query(default=False),
    ) -> dict[str, Any]:
        items = list_materials(
            db_path=request.app.state.db_path,
            query=q,
            include_details=include_details,
        )
        return {"materials": items, "count": len(items)}

    @application.get("/api/materials/{material_id}")
    def api_get_material_detail(request: Request, material_id: str) -> dict[str, Any]:
        material = get_material_detail(material_id, db_path=request.app.state.db_path)
        if not material:
            raise HTTPException(status_code=404, detail="Material not found")
        return material

    @application.post("/api/ai/recommend", response_model=AIRecommendResponse)
    @application.post("/api/ai/analyze", response_model=AIRecommendResponse)
    def api_ai_recommend(
        request: Request,
        payload: AIRecommendRequest,
    ) -> dict[str, Any]:
        return recommend_materials(
            query=payload.query,
            material_ids=payload.material_ids,
            db_path=request.app.state.db_path,
        )

    @application.get("/api/sources")
    def api_list_sources(request: Request) -> dict[str, Any]:
        items = list_data_sources(db_path=request.app.state.db_path)
        return {"sources": items, "count": len(items)}

    @application.get("/api/sources/{source_id}")
    def api_get_source(request: Request, source_id: int) -> dict[str, Any]:
        source = get_data_source(source_id, db_path=request.app.state.db_path)
        if not source:
            raise HTTPException(status_code=404, detail="Data source not found")
        return source

    @application.post("/api/sources", status_code=201)
    def api_create_source(
        request: Request,
        payload: DataSourceCreate,
        principal: str = Depends(require_roles("reviewer", "admin")),
    ) -> dict[str, Any]:
        try:
            return create_data_source(
                payload, actor=principal, db_path=request.app.state.db_path
            )
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @application.get("/api/review-queue")
    def api_list_review_queue(
        request: Request,
        status: str | None = Query(default=None, pattern="^(pending|approved|rejected)$"),
        principal: str = Depends(require_roles("submitter", "reviewer", "admin")),
    ) -> dict[str, Any]:
        items = list_review_queue(db_path=request.app.state.db_path, status=status)
        return {"items": items, "count": len(items)}

    @application.get("/api/review-queue/{item_id}")
    def api_get_review_item(
        request: Request,
        item_id: int,
        principal: str = Depends(require_roles("submitter", "reviewer", "admin")),
    ) -> dict[str, Any]:
        item = get_review_item(item_id, db_path=request.app.state.db_path)
        if not item:
            raise HTTPException(status_code=404, detail="Review item not found")
        return item

    @application.post("/api/review-queue", status_code=201)
    def api_submit_review_item(
        request: Request,
        payload: ReviewSubmissionCreate,
        principal: str = Depends(require_roles("submitter", "reviewer", "admin")),
    ) -> dict[str, Any]:
        payload.submitted_by = principal
        return submit_to_review_queue(payload, db_path=request.app.state.db_path)

    @application.post("/api/review-queue/{item_id}/approve")
    def api_approve_review_item(
        request: Request,
        item_id: int,
        decision: ReviewApproveRequest,
        principal: str = Depends(require_roles("reviewer", "admin")),
    ) -> dict[str, Any]:
        try:
            return approve_review_item(
                item_id,
                ReviewApproveRequest(
                    reviewer=principal,
                    review_notes=decision.review_notes,
                ),
                db_path=request.app.state.db_path,
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @application.post("/api/review-queue/{item_id}/reject")
    def api_reject_review_item(
        request: Request,
        item_id: int,
        decision: ReviewRejectRequest,
        principal: str = Depends(require_roles("reviewer", "admin")),
    ) -> dict[str, Any]:
        try:
            return reject_review_item(
                item_id,
                ReviewRejectRequest(
                    reviewer=principal,
                    review_notes=decision.review_notes,
                ),
                db_path=request.app.state.db_path,
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @application.get("/api/audit-logs")
    def api_list_audit_logs(
        request: Request,
        limit: int = Query(default=100, ge=1, le=500),
        action: str | None = Query(default=None),
        principal: str = Depends(require_roles("submitter", "reviewer", "admin")),
    ) -> dict[str, Any]:
        logs = list_audit_logs(
            db_path=request.app.state.db_path, limit=limit, action=action
        )
        return {"audit_logs": logs, "count": len(logs)}

    # Safe allowlisted static frontend routes (never expose .db, backups, or backend code).
    @application.get("/", include_in_schema=False)
    def serve_index() -> FileResponse:
        return FileResponse(BASE_DIR / "index.html")

    @application.get("/js/{asset_name}", include_in_schema=False)
    def serve_js_module(asset_name: str) -> FileResponse:
        js_dir = (BASE_DIR / "js").resolve()
        target = (js_dir / asset_name).resolve()
        if target.parent != js_dir or not target.is_file() or target.suffix != ".js":
            raise HTTPException(status_code=404, detail="Not found")
        return FileResponse(target, media_type="application/javascript")

    @application.get("/data/{data_name}", include_in_schema=False)
    def serve_public_data(data_name: str) -> FileResponse:
        if data_name not in PUBLIC_DATA_FILES:
            raise HTTPException(status_code=404, detail="Not found")
        target = BASE_DIR / "data" / data_name
        if not target.is_file():
            raise HTTPException(status_code=404, detail="Not found")
        return FileResponse(target, media_type="application/json")

    @application.get("/{page_or_asset}", include_in_schema=False)
    def serve_root_asset(page_or_asset: str) -> FileResponse:
        if page_or_asset in PUBLIC_HTML_FILES or page_or_asset in PUBLIC_ROOT_ASSETS:
            target = BASE_DIR / page_or_asset
            if target.is_file():
                return FileResponse(target)
        raise HTTPException(status_code=404, detail="Not found")

    application.include_router(ai_llm_router)
    return application


app = create_app()
