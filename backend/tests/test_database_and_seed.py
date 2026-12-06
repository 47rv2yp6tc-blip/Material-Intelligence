"""Tests for SQLite schema initialization, idempotent seeding, and database backup."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from backend.config import SEED_MATERIALS_PATH
from backend.database import backup_database, get_connection, init_schema
from backend.seed import seed_from_materials_json


def test_schema_creates_all_six_tables(tmp_path: Path) -> None:
    db_path = tmp_path / "test.db"
    init_schema(db_path=db_path, actor="pytest")

    with get_connection(db_path) as conn:
        tables = {
            row["name"]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
            ).fetchall()
        }

    assert tables == {
        "materials",
        "data_sources",
        "grade_records",
        "property_records",
        "review_queue",
        "audit_logs",
    }


def test_seed_import_is_idempotent(tmp_path: Path) -> None:
    db_path = tmp_path / "test_seed.db"

    seed_from_materials_json(db_path=db_path, seed_path=SEED_MATERIALS_PATH)
    seed_from_materials_json(db_path=db_path, seed_path=SEED_MATERIALS_PATH)
    seed_from_materials_json(db_path=db_path, seed_path=SEED_MATERIALS_PATH)

    with get_connection(db_path) as conn:
        mat_count = conn.execute("SELECT COUNT(*) FROM materials").fetchone()[0]
        src_count = conn.execute("SELECT COUNT(*) FROM data_sources").fetchone()[0]
        grade_count = conn.execute("SELECT COUNT(*) FROM grade_records").fetchone()[0]
        measured_count = conn.execute(
            "SELECT COUNT(*) FROM property_records WHERE record_kind = 'measured_property'"
        ).fetchone()[0]
        proc_count = conn.execute(
            "SELECT COUNT(*) FROM property_records WHERE record_kind = 'recommended_processing_condition'"
        ).fetchone()[0]
        mat_ids = {
            row["id"] for row in conn.execute("SELECT id FROM materials").fetchall()
        }

    assert mat_count == 14
    assert len(mat_ids) == 14 and {"PET", "rPET", "PP", "rPP"}.issubset(mat_ids)
    assert src_count >= 1
    assert grade_count >= 1
    assert measured_count >= 7
    assert proc_count >= 1


def test_database_backup_creates_valid_sqlite_copy(tmp_path: Path) -> None:
    db_path = tmp_path / "live.db"
    backup_dir = tmp_path / "backups"

    seed_from_materials_json(db_path=db_path, seed_path=SEED_MATERIALS_PATH)
    backup_path = backup_database(db_path=db_path, backup_dir=backup_dir, actor="pytest")

    assert backup_path.exists()
    assert backup_path.parent == backup_dir

    with sqlite3.connect(str(backup_path)) as bconn:
        count = bconn.execute("SELECT COUNT(*) FROM materials").fetchone()[0]
        assert count == 14

    with get_connection(db_path) as conn:
        backup_logs = conn.execute(
            "SELECT COUNT(*) FROM audit_logs WHERE action = 'DB_BACKUP'"
        ).fetchone()[0]
        assert backup_logs == 1
