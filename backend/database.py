"""SQLite database initialization, schema governance, audit logging, and backup."""

from __future__ import annotations

import base64
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from .config import BACKUP_DIR, DB_PATH, TURSO_AUTH_TOKEN, TURSO_DATABASE_URL

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS materials (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    category TEXT NOT NULL,
    recycling_process TEXT,
    description TEXT,
    typical_data_json TEXT NOT NULL DEFAULT '{}',
    properties_json TEXT NOT NULL DEFAULT '{}',
    data_status TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS data_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    manufacturer_or_org TEXT,
    url TEXT,
    revision_date TEXT,
    source_type TEXT,
    confidence_level TEXT NOT NULL CHECK(confidence_level IN ('A', 'B', 'C', 'D')),
    classification TEXT,
    reliability_reason TEXT,
    data_limitation TEXT,
    verification_status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS grade_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
    source_id INTEGER REFERENCES data_sources(id) ON DELETE RESTRICT,
    manufacturer TEXT NOT NULL,
    grade TEXT NOT NULL,
    application TEXT,
    data_type TEXT,
    verification_status TEXT NOT NULL,
    confidence_level TEXT NOT NULL CHECK(confidence_level IN ('A', 'B', 'C', 'D')),
    data_limitation TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(material_id, manufacturer, grade)
);

CREATE TABLE IF NOT EXISTS property_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    natural_key TEXT NOT NULL UNIQUE,
    material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
    grade_record_id INTEGER REFERENCES grade_records(id) ON DELETE RESTRICT,
    source_id INTEGER REFERENCES data_sources(id) ON DELETE RESTRICT,
    record_kind TEXT NOT NULL CHECK(
        record_kind IN ('measured_property', 'recommended_processing_condition', 'typical_property')
    ),
    category TEXT NOT NULL,
    property_key TEXT NOT NULL,
    value REAL,
    tolerance REAL,
    min_value REAL,
    max_value REAL,
    limit_value REAL,
    operator TEXT,
    unit TEXT,
    test_method TEXT,
    test_conditions TEXT,
    data_status TEXT,
    confidence_level TEXT NOT NULL CHECK(confidence_level IN ('A', 'B', 'C', 'D')),
    verification_status TEXT NOT NULL CHECK(
        verification_status IN (
            'Source Confirmed',
            'Cross-checked',
            'Experimentally Verified',
            'Unverified',
            'AI Estimated'
        )
    ),
    source_ref TEXT,
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    submission_type TEXT NOT NULL CHECK(
        submission_type IN ('material', 'grade_record', 'property_record', 'data_source')
    ),
    target_material_id TEXT,
    target_grade_record_id INTEGER,
    proposed_payload_json TEXT NOT NULL,
    source_info_json TEXT,
    submitted_by TEXT NOT NULL,
    is_ai_generated INTEGER NOT NULL DEFAULT 1 CHECK(is_ai_generated IN (0, 1)),
    confidence_level TEXT NOT NULL CHECK(confidence_level IN ('A', 'B', 'C', 'D')),
    verification_status TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    reviewer TEXT,
    review_notes TEXT,
    reviewed_at TEXT,
    applied_record_ref TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    actor TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_grade_records_material_id ON grade_records(material_id);
CREATE INDEX IF NOT EXISTS idx_property_records_material_id ON property_records(material_id);
CREATE INDEX IF NOT EXISTS idx_property_records_grade_id ON property_records(grade_record_id);
CREATE INDEX IF NOT EXISTS idx_review_queue_status ON review_queue(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
"""


def utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).isoformat()



def is_turso_enabled(db_path: Path = DB_PATH) -> bool:
    """Return True when Turso credentials are configured and default DB_PATH is targeted."""
    if not (TURSO_DATABASE_URL and TURSO_AUTH_TOKEN):
        return False
    try:
        return Path(db_path).resolve() == Path(DB_PATH).resolve()
    except Exception:
        return str(db_path) == str(DB_PATH)


def _turso_http_base() -> str:
    url = TURSO_DATABASE_URL.rstrip("/")
    if url.startswith("libsql://"):
        return "https://" + url[len("libsql://"):]
    if url.startswith("turso://"):
        return "https://" + url[len("turso://"):]
    return url


def _encode_turso_arg(val: Any) -> dict[str, Any]:
    if val is None:
        return {"type": "null"}
    if isinstance(val, bool):
        return {"type": "integer", "value": "1" if val else "0"}
    if isinstance(val, int):
        return {"type": "integer", "value": str(val)}
    if isinstance(val, float):
        if val != val or val in (float("inf"), float("-inf")):
            return {"type": "null"}
        return {"type": "float", "value": float(val)}
    if isinstance(val, (bytes, bytearray, memoryview)):
        return {"type": "blob", "base64": base64.b64encode(bytes(val)).decode("ascii")}
    return {"type": "text", "value": str(val)}


def _decode_turso_cell(cell: dict[str, Any]) -> Any:
    ctype = cell.get("type")
    if ctype == "null":
        return None
    if ctype == "integer":
        return int(cell["value"])
    if ctype == "float":
        return float(cell["value"])
    if ctype == "blob":
        return base64.b64decode(cell.get("base64", ""))
    return cell.get("value")


class TursoRow:
    """sqlite3.Row-compatible row supporting both column-name and index lookup."""

    def __init__(self, cols: list[str], vals: list[Any]):
        self._cols = cols
        self._vals = vals
        self._map = {c: vals[i] for i, c in enumerate(cols)}

    def __getitem__(self, key: str | int) -> Any:
        if isinstance(key, int):
            return self._vals[key]
        return self._map[key]

    def keys(self) -> list[str]:
        return list(self._cols)

    def __iter__(self):
        return iter(self._vals)

    def __len__(self) -> int:
        return len(self._vals)

    def __contains__(self, key: object) -> bool:
        return key in self._map


class TursoCursor:
    """Minimal sqlite3.Cursor-compatible wrapper for Turso HTTP results."""

    def __init__(self, rows: list[TursoRow], rowcount: int, lastrowid: int | None):
        self._rows = rows
        self._idx = 0
        self.rowcount = rowcount
        self.lastrowid = lastrowid

    def fetchone(self) -> TursoRow | None:
        if self._idx >= len(self._rows):
            return None
        row = self._rows[self._idx]
        self._idx += 1
        return row

    def fetchall(self) -> list[TursoRow]:
        rem = self._rows[self._idx:]
        self._idx = len(self._rows)
        return rem


class TursoConnection:
    """sqlite3.Connection-compatible client over Turso Hrana HTTP v2 Pipeline."""

    def __init__(self, base_url: str, auth_token: str, timeout: float = 30.0):
        self._base_url = base_url
        self._baton: str | None = None
        self._in_tx = False
        self._closed = False
        self._client = httpx.Client(
            timeout=timeout,
            headers={
                "Authorization": f"Bearer {auth_token}",
                "Content-Type": "application/json",
            },
        )

    def _pipeline(self, requests: list[dict[str, Any]]) -> list[dict[str, Any]]:
        payload: dict[str, Any] = {"requests": requests}
        if self._baton:
            payload["baton"] = self._baton
        resp = self._client.post(f"{self._base_url}/v2/pipeline", json=payload)
        resp.raise_for_status()
        data = resp.json()
        if data.get("baton"):
            self._baton = data["baton"]
        if data.get("base_url"):
            self._base_url = str(data["base_url"]).rstrip("/")
        return data.get("results", [])

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> TursoCursor:
        clean = sql.strip()
        upper = clean.upper()
        if upper.startswith("PRAGMA JOURNAL_MODE"):
            return TursoCursor([], 0, None)
        if upper.startswith("BEGIN"):
            self._in_tx = True
        elif upper.startswith("COMMIT") or upper.startswith("ROLLBACK"):
            self._in_tx = False

        stmt: dict[str, Any] = {"sql": clean}
        if params:
            stmt["args"] = [_encode_turso_arg(p) for p in params]

        results = self._pipeline([{"type": "execute", "stmt": stmt}])
        if not results:
            return TursoCursor([], 0, None)
        item = results[0]
        if item.get("type") == "error":
            msg = item.get("error", {}).get("message", "Turso SQL execution error")
            if any(k in msg.upper() for k in ("UNIQUE", "FOREIGN KEY", "CHECK", "NOT NULL", "CONSTRAINT")):
                raise sqlite3.IntegrityError(msg)
            raise sqlite3.OperationalError(msg)

        res = item.get("response", {}).get("result", {})
        cols = [c.get("name", f"col_{i}") for i, c in enumerate(res.get("cols", []))]
        rows = [
            TursoRow(cols, [_decode_turso_cell(cell) for cell in raw_row])
            for raw_row in res.get("rows", [])
        ]
        rowcount = int(res.get("affected_row_count", 0))
        raw_lid = res.get("last_insert_rowid")
        lastrowid = int(raw_lid) if raw_lid is not None else None
        return TursoCursor(rows, rowcount, lastrowid)

    def executescript(self, script: str) -> None:
        stmts = [s.strip() for s in script.split(";") if s.strip()]
        if not stmts:
            return
        reqs = [{"type": "execute", "stmt": {"sql": s}} for s in stmts]
        results = self._pipeline(reqs)
        for item in results:
            if item.get("type") == "error":
                msg = item.get("error", {}).get("message", "Turso script error")
                raise sqlite3.OperationalError(msg)

    def executemany(self, sql: str, seq_of_params) -> None:
        clean = sql.strip()
        batch: list[dict[str, Any]] = []
        for params in seq_of_params:
            stmt: dict[str, Any] = {"sql": clean}
            if params:
                stmt["args"] = [_encode_turso_arg(p) for p in params]
            batch.append({"type": "execute", "stmt": stmt})
            if len(batch) >= 200:
                self._flush_batch(batch)
                batch = []
        if batch:
            self._flush_batch(batch)

    def _flush_batch(self, batch: list[dict[str, Any]]) -> None:
        results = self._pipeline(batch)
        for item in results:
            if item.get("type") == "error":
                msg = item.get("error", {}).get("message", "Turso batch error")
                if any(k in msg.upper() for k in ("UNIQUE", "FOREIGN KEY", "CHECK", "NOT NULL", "CONSTRAINT")):
                    raise sqlite3.IntegrityError(msg)
                raise sqlite3.OperationalError(msg)

    def commit(self) -> None:
        if self._in_tx:
            self.execute("COMMIT")

    def rollback(self) -> None:
        if self._in_tx:
            self.execute("ROLLBACK")

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        try:
            if self._baton:
                reqs: list[dict[str, Any]] = []
                if self._in_tx:
                    reqs.append({"type": "execute", "stmt": {"sql": "ROLLBACK"}})
                reqs.append({"type": "close"})
                self._pipeline(reqs)
        except Exception:
            pass
        finally:
            self._baton = None
            self._in_tx = False
            self._client.close()

    def __enter__(self) -> "TursoConnection":
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        try:
            if exc_type is not None:
                self.rollback()
            else:
                self.commit()
        finally:
            self.close()


def get_connection(
    db_path: Path = DB_PATH,
    *,
    timeout: float = 30.0,
    isolation_level: str | None = "",
) -> Any:
    """Open a Turso Cloud SQLite session if configured, otherwise local SQLite."""
    if is_turso_enabled(db_path):
        conn = TursoConnection(_turso_http_base(), TURSO_AUTH_TOKEN, timeout=timeout)
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(
        str(db_path),
        timeout=timeout,
        isolation_level=isolation_level,
    )
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def record_audit_log(
    conn: sqlite3.Connection,
    action: str,
    entity_type: str,
    entity_id: str | int | None,
    actor: str,
    details: dict[str, Any] | None = None,
) -> int:
    """Insert an immutable audit log record inside the caller's transaction."""
    now = utc_now_iso()
    cursor = conn.execute(
        """
        INSERT INTO audit_logs (action, entity_type, entity_id, actor, details_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            action,
            entity_type,
            str(entity_id) if entity_id is not None else None,
            actor,
            json.dumps(details or {}, ensure_ascii=False),
            now,
        ),
    )
    return int(cursor.lastrowid)


def init_schema(db_path: Path = DB_PATH, actor: str = "system") -> None:
    """Create all governance tables and record initialization in audit_logs."""
    with get_connection(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        record_audit_log(
            conn,
            action="DB_INIT",
            entity_type="database",
            entity_id=Path(db_path).name,
            actor=actor,
            details={"schema_tables": 6},
        )
        conn.commit()


def backup_database(
    db_path: Path = DB_PATH,
    backup_dir: Path = BACKUP_DIR,
    actor: str = "system",
) -> Path:
    """Create a consistent hot backup of the SQLite database using sqlite3.backup."""
    if is_turso_enabled(db_path):
        backup_dir = Path(backup_dir)
        backup_dir.mkdir(parents=True, exist_ok=True)
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S_%f")
        backup_path = backup_dir / f"turso_snapshot_{timestamp}.json"
        tables = ("materials", "data_sources", "grade_records", "property_records", "review_queue", "audit_logs")
        snapshot: dict[str, Any] = {"exported_at": utc_now_iso(), "mode": "turso-cloud", "tables": {}}
        with get_connection(db_path) as conn:
            for tbl in tables:
                rows = conn.execute(f"SELECT * FROM {tbl}").fetchall()
                snapshot["tables"][tbl] = [dict(r) for r in rows]
            record_audit_log(
                conn,
                action="DB_BACKUP",
                entity_type="database",
                entity_id=backup_path.name,
                actor=actor,
                details={"backup_filename": backup_path.name, "mode": "turso-cloud"},
            )
        backup_path.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
        return backup_path

    db_path = Path(db_path)
    if not db_path.exists():
        raise FileNotFoundError(f"Database file not found: {db_path}")

    backup_dir = Path(backup_dir)
    backup_dir.mkdir(parents=True, exist_ok=True)

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S_%f")
    backup_path = backup_dir / f"{db_path.stem}_backup_{timestamp}.db"

    with get_connection(db_path) as src_conn:
        dest_conn = sqlite3.connect(str(backup_path))
        try:
            src_conn.backup(dest_conn)
        finally:
            dest_conn.close()

        record_audit_log(
            src_conn,
            action="DB_BACKUP",
            entity_type="database",
            entity_id=backup_path.name,
            actor=actor,
            details={"backup_filename": backup_path.name},
        )
        src_conn.commit()

    return backup_path
