"""Data governance services: queries, sources, review_queue gate, and audit trail."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from .config import DB_PATH
from .database import get_connection, record_audit_log, utc_now_iso
from .schemas import (
    DataSourceCreate,
    PropertyRecordPayload,
    ReviewApproveRequest,
    ReviewRejectRequest,
    ReviewSubmissionCreate,
)

PROPERTY_CATEGORIES = (
    "mechanical",
    "thermal",
    "physical",
    "processing",
    "sustainability",
)


def _format_property_row(row: sqlite3.Row) -> dict[str, Any]:
    item: dict[str, Any] = {
        "unit": row["unit"],
        "confidence_level": row["confidence_level"],
        "verification_status": row["verification_status"],
        "source_ref": row["source_ref"],
    }
    if row["operator"] is not None:
        item["operator"] = row["operator"]
    if row["value"] is not None:
        item["value"] = row["value"]
    if row["tolerance"] is not None:
        item["tolerance"] = row["tolerance"]
    if row["min_value"] is not None:
        item["min"] = row["min_value"]
    if row["max_value"] is not None:
        item["max"] = row["max_value"]
    if row["limit_value"] is not None:
        item["limit"] = row["limit_value"]
    if row["test_method"] is not None:
        item["test_method"] = row["test_method"]
    if row["test_conditions"] is not None:
        item["test_conditions"] = row["test_conditions"]
    else:
        item["test_conditions"] = None
    if row["data_status"] is not None:
        item["data_status"] = row["data_status"]
    if row["note"] is not None:
        item["note"] = row["note"]
    return item


def _assemble_materials_bulk(
    conn: Any, mat_rows: list[Any]
) -> list[dict[str, Any]]:
    if not mat_rows:
        return []

    mat_ids = [r["id"] for r in mat_rows]
    placeholders = ",".join("?" for _ in mat_ids)

    all_props = conn.execute(
        f"""
        SELECT * FROM property_records
        WHERE material_id IN ({placeholders})
        ORDER BY id ASC
        """,
        tuple(mat_ids),
    ).fetchall()

    all_grades = conn.execute(
        f"""
        SELECT g.*, s.title AS src_title, s.url AS src_url,
               s.revision_date AS src_revision_date, s.source_type AS src_type,
               s.classification AS src_classification, s.reliability_reason AS src_reason
        FROM grade_records g
        LEFT JOIN data_sources s ON g.source_id = s.id
        WHERE g.material_id IN ({placeholders})
        ORDER BY g.id ASC
        """,
        tuple(mat_ids),
    ).fetchall()

    standalone_by_mat: dict[str, list[Any]] = {mid: [] for mid in mat_ids}
    props_by_grade: dict[int, list[Any]] = {}
    for p in all_props:
        gid = p["grade_record_id"]
        if gid is None:
            standalone_by_mat.setdefault(p["material_id"], []).append(p)
        else:
            props_by_grade.setdefault(int(gid), []).append(p)

    grades_by_mat: dict[str, list[Any]] = {mid: [] for mid in mat_ids}
    for g in all_grades:
        grades_by_mat.setdefault(g["material_id"], []).append(g)

    results: list[dict[str, Any]] = []
    for mat_row in mat_rows:
        mat_id = mat_row["id"]
        properties_map: dict[str, dict[str, Any]] = {cat: {} for cat in PROPERTY_CATEGORIES}
        typical_map: dict[str, dict[str, Any]] = {}

        for prop in standalone_by_mat.get(mat_id, []):
            formatted = _format_property_row(prop)
            cat = prop["category"]
            if prop["record_kind"] == "typical_property":
                typical_map.setdefault(cat, {})[prop["property_key"]] = formatted
            else:
                properties_map.setdefault(cat, {})[prop["property_key"]] = formatted

        grade_records: list[dict[str, Any]] = []
        for g in grades_by_mat.get(mat_id, []):
            g_props: dict[str, dict[str, Any]] = {cat: {} for cat in PROPERTY_CATEGORIES}
            rec_processing: dict[str, Any] = {}

            for p in props_by_grade.get(int(g["id"]), []):
                formatted = _format_property_row(p)
                if p["record_kind"] == "recommended_processing_condition":
                    rec_processing[p["property_key"]] = formatted
                else:
                    g_props.setdefault(p["category"], {})[p["property_key"]] = formatted

            source_obj = (
                {
                    "id": g["source_id"],
                    "title": g["src_title"],
                    "url": g["src_url"],
                    "revision_date": g["src_revision_date"],
                    "source_type": g["src_type"],
                }
                if g["source_id"] is not None
                else None
            )

            grade_records.append(
                {
                    "id": g["id"],
                    "manufacturer": g["manufacturer"],
                    "grade": g["grade"],
                    "application": g["application"],
                    "data_type": g["data_type"],
                    "source": source_obj,
                    "source_reliability": {
                        "confidence_level": g["confidence_level"],
                        "classification": g["src_classification"] or "Not classified",
                        "reason": g["src_reason"] or "",
                    },
                    "verification_status": g["verification_status"],
                    "data_limitation": g["data_limitation"],
                    "properties": g_props,
                    "recommended_processing_conditions": rec_processing,
                }
            )

        results.append(
            {
                "id": mat_id,
                "name": mat_row["name"],
                "type": mat_row["type"],
                "category": mat_row["category"],
                "recycling_process": mat_row["recycling_process"],
                "description": mat_row["description"],
                "properties": properties_map,
                "typical_data": typical_map,
                "grade_records": grade_records,
                "data_status": mat_row["data_status"],
            }
        )

    return results


def _assemble_material(conn: Any, mat_row: Any) -> dict[str, Any]:
    return _assemble_materials_bulk(conn, [mat_row])[0]


def list_materials(
    db_path: Path = DB_PATH,
    query: str | None = None,
    include_details: bool = False,
) -> list[dict[str, Any]]:
    """Query materials from SQLite with optional search filter."""
    with get_connection(db_path) as conn:
        if query and query.strip():
            like = f"%{query.strip().lower()}%"
            rows = conn.execute(
                """
                SELECT * FROM materials
                WHERE LOWER(id) LIKE ?
                   OR LOWER(name) LIKE ?
                   OR LOWER(type) LIKE ?
                   OR LOWER(category) LIKE ?
                   OR LOWER(COALESCE(description, '')) LIKE ?
                ORDER BY rowid ASC
                """,
                (like, like, like, like, like),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM materials ORDER BY rowid ASC").fetchall()

        if include_details:
            return _assemble_materials_bulk(conn, rows)

        return [
            {
                "id": row["id"],
                "name": row["name"],
                "type": row["type"],
                "category": row["category"],
                "recycling_process": row["recycling_process"],
                "description": row["description"],
                "data_status": row["data_status"],
            }
            for row in rows
        ]


def get_material_detail(
    material_id: str,
    db_path: Path = DB_PATH,
) -> dict[str, Any] | None:
    """Return full material record including grades, properties, and sources."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM materials WHERE LOWER(id) = LOWER(?)",
            (material_id.strip(),),
        ).fetchone()
        if not row:
            return None
        return _assemble_material(conn, row)


def list_data_sources(db_path: Path = DB_PATH) -> list[dict[str, Any]]:
    """Return all registered data sources."""
    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM data_sources ORDER BY id ASC").fetchall()
        return [dict(row) for row in rows]


def get_data_source(source_id: int, db_path: Path = DB_PATH) -> dict[str, Any] | None:
    """Return a single data source by ID."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM data_sources WHERE id = ?",
            (source_id,),
        ).fetchone()
        return dict(row) if row else None


def create_data_source(
    payload: DataSourceCreate,
    actor: str = "user",
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Create a traceable data source and record an audit log entry."""
    now = utc_now_iso()
    source_key = "|".join(
        [
            (payload.manufacturer_or_org or "").strip(),
            payload.title.strip(),
            (payload.url or "").strip(),
        ]
    )

    with get_connection(db_path) as conn:
        existing = conn.execute(
            "SELECT id FROM data_sources WHERE source_key = ?",
            (source_key,),
        ).fetchone()
        if existing:
            raise ValueError("A data source with the same organization, title, and URL already exists.")

        cursor = conn.execute(
            """
            INSERT INTO data_sources (
                source_key, title, manufacturer_or_org, url, revision_date, source_type,
                confidence_level, classification, reliability_reason, data_limitation,
                verification_status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                source_key,
                payload.title,
                payload.manufacturer_or_org,
                payload.url,
                payload.revision_date,
                payload.source_type,
                payload.confidence_level,
                payload.classification,
                payload.reliability_reason,
                payload.data_limitation,
                payload.verification_status,
                now,
                now,
            ),
        )
        source_id = int(cursor.lastrowid)
        record_audit_log(
            conn,
            action="SOURCE_CREATED",
            entity_type="data_sources",
            entity_id=source_id,
            actor=actor,
            details={"title": payload.title, "confidence_level": payload.confidence_level},
        )
        conn.commit()
        row = conn.execute("SELECT * FROM data_sources WHERE id = ?", (source_id,)).fetchone()
        return dict(row)


def submit_to_review_queue(
    submission: ReviewSubmissionCreate,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Stage AI or candidate data into review_queue without touching official tables."""
    now = utc_now_iso()
    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO review_queue (
                submission_type, target_material_id, target_grade_record_id,
                proposed_payload_json, source_info_json, submitted_by, is_ai_generated,
                confidence_level, verification_status, status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
            """,
            (
                submission.submission_type,
                submission.target_material_id,
                submission.target_grade_record_id,
                json.dumps(submission.proposed_payload, ensure_ascii=False),
                json.dumps(submission.source_info, ensure_ascii=False)
                if submission.source_info is not None
                else None,
                submission.submitted_by,
                1 if submission.is_ai_generated else 0,
                submission.confidence_level,
                submission.verification_status,
                now,
                now,
            ),
        )
        item_id = int(cursor.lastrowid)
        record_audit_log(
            conn,
            action="REVIEW_SUBMITTED",
            entity_type="review_queue",
            entity_id=item_id,
            actor=submission.submitted_by,
            details={
                "submission_type": submission.submission_type,
                "target_material_id": submission.target_material_id,
                "is_ai_generated": submission.is_ai_generated,
                "confidence_level": submission.confidence_level,
                "verification_status": submission.verification_status,
            },
        )
        conn.commit()
        row = conn.execute("SELECT * FROM review_queue WHERE id = ?", (item_id,)).fetchone()
        return _format_review_row(row)


def _format_review_row(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["proposed_payload"] = json.loads(data.pop("proposed_payload_json"))
    src_raw = data.pop("source_info_json")
    data["source_info"] = json.loads(src_raw) if src_raw else None
    data["is_ai_generated"] = bool(data["is_ai_generated"])
    return data


def list_review_queue(
    db_path: Path = DB_PATH,
    status: str | None = None,
) -> list[dict[str, Any]]:
    """List review_queue items, optionally filtered by status."""
    with get_connection(db_path) as conn:
        if status:
            rows = conn.execute(
                "SELECT * FROM review_queue WHERE status = ? ORDER BY id DESC",
                (status,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM review_queue ORDER BY id DESC").fetchall()
        return [_format_review_row(row) for row in rows]


def get_review_item(item_id: int, db_path: Path = DB_PATH) -> dict[str, Any] | None:
    """Fetch a single review_queue item."""
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM review_queue WHERE id = ?", (item_id,)).fetchone()
        return _format_review_row(row) if row else None


def _apply_approved_submission(
    conn: sqlite3.Connection,
    item: sqlite3.Row,
    now: str,
) -> str:
    submission_type = item["submission_type"]
    payload = json.loads(item["proposed_payload_json"])

    if submission_type == "material":
        mat_id = payload["id"].strip()
        existing = conn.execute("SELECT id FROM materials WHERE id = ?", (mat_id,)).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE materials
                SET name = ?, type = ?, category = ?, recycling_process = ?,
                    description = ?, data_status = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    payload["name"],
                    payload["type"],
                    payload["category"],
                    payload.get("recycling_process"),
                    payload.get("description"),
                    payload.get("data_status") or "Human reviewed and approved",
                    now,
                    mat_id,
                ),
            )
        else:
            conn.execute(
                """
                INSERT INTO materials (
                    id, name, type, category, recycling_process, description,
                    typical_data_json, properties_json, data_status, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, '{}', '{}', ?, ?, ?)
                """,
                (
                    mat_id,
                    payload["name"],
                    payload["type"],
                    payload["category"],
                    payload.get("recycling_process"),
                    payload.get("description"),
                    payload.get("data_status") or "Human reviewed and approved",
                    now,
                    now,
                ),
            )
        return f"materials:{mat_id}"

    if submission_type == "data_source":
        src = DataSourceCreate.model_validate(payload)
        source_key = "|".join(
            [
                (src.manufacturer_or_org or "").strip(),
                src.title.strip(),
                (src.url or "").strip(),
            ]
        )
        conn.execute(
            """
            INSERT INTO data_sources (
                source_key, title, manufacturer_or_org, url, revision_date, source_type,
                confidence_level, classification, reliability_reason, data_limitation,
                verification_status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(source_key) DO UPDATE SET
                revision_date = excluded.revision_date,
                confidence_level = excluded.confidence_level,
                verification_status = excluded.verification_status,
                updated_at = excluded.updated_at
            """,
            (
                source_key,
                src.title,
                src.manufacturer_or_org,
                src.url,
                src.revision_date,
                src.source_type,
                src.confidence_level,
                src.classification,
                src.reliability_reason,
                src.data_limitation,
                src.verification_status,
                now,
                now,
            ),
        )
        row = conn.execute(
            "SELECT id FROM data_sources WHERE source_key = ?", (source_key,)
        ).fetchone()
        return f"data_sources:{row['id']}"

    if submission_type == "grade_record":
        mat_id = item["target_material_id"] or payload.get("material_id")
        mat_exists = conn.execute("SELECT id FROM materials WHERE id = ?", (mat_id,)).fetchone()
        if not mat_exists:
            raise ValueError(f"Target material '{mat_id}' does not exist.")

        source_id = payload.get("source_id")
        if source_id is not None:
            src_exists = conn.execute("SELECT id FROM data_sources WHERE id = ?", (source_id,)).fetchone()
            if not src_exists:
                raise ValueError(f"Referenced source_id {source_id} does not exist.")

        manufacturer = payload["manufacturer"]
        grade_name = payload["grade"]
        conn.execute(
            """
            INSERT INTO grade_records (
                material_id, source_id, manufacturer, grade, application, data_type,
                verification_status, confidence_level, data_limitation, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(material_id, manufacturer, grade) DO UPDATE SET
                source_id = excluded.source_id,
                application = excluded.application,
                data_type = excluded.data_type,
                verification_status = excluded.verification_status,
                confidence_level = excluded.confidence_level,
                data_limitation = excluded.data_limitation,
                updated_at = excluded.updated_at
            """,
            (
                mat_id,
                source_id,
                manufacturer,
                grade_name,
                payload.get("application"),
                payload.get("data_type"),
                payload.get("verification_status") or item["verification_status"],
                payload.get("confidence_level") or item["confidence_level"],
                payload.get("data_limitation"),
                now,
                now,
            ),
        )
        row = conn.execute(
            """
            SELECT id FROM grade_records
            WHERE material_id = ? AND manufacturer = ? AND grade = ?
            """,
            (mat_id, manufacturer, grade_name),
        ).fetchone()
        return f"grade_records:{row['id']}"

    if submission_type == "property_record":
        payload_copy = dict(payload)
        if item["target_material_id"] and "material_id" not in payload_copy:
            payload_copy["material_id"] = item["target_material_id"]
        if (
            item["target_grade_record_id"] is not None
            and "grade_record_id" not in payload_copy
        ):
            payload_copy["grade_record_id"] = item["target_grade_record_id"]

        prop = PropertyRecordPayload.model_validate(payload_copy)

        mat_exists = conn.execute(
            "SELECT id FROM materials WHERE id = ?", (prop.material_id,)
        ).fetchone()
        if not mat_exists:
            raise ValueError(f"Target material '{prop.material_id}' does not exist.")

        if prop.grade_record_id is not None:
            grade_exists = conn.execute(
                "SELECT id FROM grade_records WHERE id = ?", (prop.grade_record_id,)
            ).fetchone()
            if not grade_exists:
                raise ValueError(f"Target grade_record_id {prop.grade_record_id} does not exist.")

        if prop.source_id is not None:
            src_exists = conn.execute(
                "SELECT id FROM data_sources WHERE id = ?", (prop.source_id,)
            ).fetchone()
            if not src_exists:
                raise ValueError(f"Referenced source_id {prop.source_id} does not exist.")

        natural_key = (
            f"{prop.material_id}|{prop.grade_record_id or 0}|"
            f"{prop.record_kind}|{prop.category}|{prop.property_key}"
        )

        conn.execute(
            """
            INSERT INTO property_records (
                natural_key, material_id, grade_record_id, source_id, record_kind,
                category, property_key, value, tolerance, min_value, max_value,
                limit_value, operator, unit, test_method, test_conditions,
                data_status, confidence_level, verification_status, source_ref, note,
                created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(natural_key) DO UPDATE SET
                source_id = excluded.source_id,
                value = excluded.value,
                tolerance = excluded.tolerance,
                min_value = excluded.min_value,
                max_value = excluded.max_value,
                limit_value = excluded.limit_value,
                operator = excluded.operator,
                unit = excluded.unit,
                test_method = excluded.test_method,
                test_conditions = excluded.test_conditions,
                data_status = excluded.data_status,
                confidence_level = excluded.confidence_level,
                verification_status = excluded.verification_status,
                source_ref = excluded.source_ref,
                note = excluded.note,
                updated_at = excluded.updated_at
            """,
            (
                natural_key,
                prop.material_id,
                prop.grade_record_id,
                prop.source_id,
                prop.record_kind,
                prop.category,
                prop.property_key,
                prop.value,
                prop.tolerance,
                prop.min,
                prop.max,
                prop.limit,
                prop.operator,
                prop.unit,
                prop.test_method,
                prop.test_conditions,
                prop.data_status,
                prop.confidence_level,
                prop.verification_status,
                prop.source_ref,
                prop.note,
                now,
                now,
            ),
        )
        row = conn.execute(
            "SELECT id FROM property_records WHERE natural_key = ?", (natural_key,)
        ).fetchone()
        return f"property_records:{row['id']}"

    raise ValueError(f"Unsupported submission_type: {submission_type}")


def approve_review_item(
    item_id: int,
    decision: ReviewApproveRequest,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Approve a pending review_queue item and write it into official tables atomically."""
    now = utc_now_iso()
    reviewer = decision.reviewer.strip()
    conn = get_connection(db_path, isolation_level=None)
    try:
        conn.execute("BEGIN IMMEDIATE")

        row = conn.execute("SELECT * FROM review_queue WHERE id = ?", (item_id,)).fetchone()
        if not row:
            raise LookupError(f"Review item {item_id} not found.")
        if row["status"] != "pending":
            raise ValueError(
                f"Review item {item_id} has already been '{row['status']}' and cannot be re-approved."
            )

        applied_ref = _apply_approved_submission(conn, row, now)

        cursor = conn.execute(
            """
            UPDATE review_queue
            SET status = 'approved',
                reviewer = ?,
                review_notes = ?,
                reviewed_at = ?,
                applied_record_ref = ?,
                updated_at = ?
            WHERE id = ? AND status = 'pending'
            """,
            (
                reviewer,
                decision.review_notes,
                now,
                applied_ref,
                now,
                item_id,
            ),
        )
        if cursor.rowcount != 1:
            raise ValueError(
                f"Review item {item_id} status changed concurrently and cannot be approved."
            )

        record_audit_log(
            conn,
            action="REVIEW_APPROVED",
            entity_type="review_queue",
            entity_id=item_id,
            actor=reviewer,
            details={
                "applied_record_ref": applied_ref,
                "submission_type": row["submission_type"],
                "review_notes": decision.review_notes,
            },
        )

        updated = conn.execute("SELECT * FROM review_queue WHERE id = ?", (item_id,)).fetchone()
        formatted = _format_review_row(updated)
        conn.execute("COMMIT")
        return formatted
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


def reject_review_item(
    item_id: int,
    decision: ReviewRejectRequest,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Reject a pending review_queue item while preserving the record and logging audit."""
    now = utc_now_iso()
    reviewer = decision.reviewer.strip()
    notes = decision.review_notes.strip()
    conn = get_connection(db_path, isolation_level=None)
    try:
        conn.execute("BEGIN IMMEDIATE")

        row = conn.execute("SELECT * FROM review_queue WHERE id = ?", (item_id,)).fetchone()
        if not row:
            raise LookupError(f"Review item {item_id} not found.")
        if row["status"] != "pending":
            raise ValueError(
                f"Review item {item_id} has already been '{row['status']}' and cannot be re-rejected."
            )

        cursor = conn.execute(
            """
            UPDATE review_queue
            SET status = 'rejected',
                reviewer = ?,
                review_notes = ?,
                reviewed_at = ?,
                updated_at = ?
            WHERE id = ? AND status = 'pending'
            """,
            (
                reviewer,
                notes,
                now,
                now,
                item_id,
            ),
        )
        if cursor.rowcount != 1:
            raise ValueError(
                f"Review item {item_id} status changed concurrently and cannot be rejected."
            )

        record_audit_log(
            conn,
            action="REVIEW_REJECTED",
            entity_type="review_queue",
            entity_id=item_id,
            actor=reviewer,
            details={
                "submission_type": row["submission_type"],
                "target_material_id": row["target_material_id"],
                "review_notes": notes,
            },
        )

        updated = conn.execute("SELECT * FROM review_queue WHERE id = ?", (item_id,)).fetchone()
        formatted = _format_review_row(updated)
        conn.execute("COMMIT")
        return formatted
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


def list_audit_logs(
    db_path: Path = DB_PATH,
    limit: int = 100,
    action: str | None = None,
) -> list[dict[str, Any]]:
    """Return audit logs in reverse chronological order."""
    safe_limit = max(1, min(limit, 500))
    with get_connection(db_path) as conn:
        if action:
            rows = conn.execute(
                "SELECT * FROM audit_logs WHERE action = ? ORDER BY id DESC LIMIT ?",
                (action, safe_limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?",
                (safe_limit,),
            ).fetchall()

        results = []
        for row in rows:
            item = dict(row)
            item["details"] = json.loads(item.pop("details_json"))
            results.append(item)
        return results
