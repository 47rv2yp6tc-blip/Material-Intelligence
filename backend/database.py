"""SQLite database initialization, schema governance, audit logging, and backup."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import BACKUP_DIR, DB_PATH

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


def get_connection(
    db_path: Path = DB_PATH,
    *,
    timeout: float = 30.0,
    isolation_level: str | None = "",
) -> sqlite3.Connection:
    """Open a SQLite connection with foreign keys enabled and dict-like rows."""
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
