"""Idempotent database initialization and seed importer from data/materials.json."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from .config import DB_PATH, SEED_MATERIALS_PATH
from .database import get_connection, init_schema, is_turso_enabled, record_audit_log, utc_now_iso


def _upsert_data_source(
    conn: sqlite3.Connection,
    manufacturer: str,
    grade_record: dict[str, Any],
    now: str,
) -> int | None:
    source = grade_record.get("source")
    if not isinstance(source, dict) or not source.get("title"):
        return None

    reliability = grade_record.get("source_reliability") or {}
    confidence_level = reliability.get("confidence_level") or "D"
    if confidence_level not in ("A", "B", "C", "D"):
        confidence_level = "D"

    source_key = "|".join(
        [
            str(manufacturer or "").strip(),
            str(source.get("title") or "").strip(),
            str(source.get("url") or "").strip(),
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
            title = excluded.title,
            manufacturer_or_org = excluded.manufacturer_or_org,
            url = excluded.url,
            revision_date = excluded.revision_date,
            source_type = excluded.source_type,
            confidence_level = excluded.confidence_level,
            classification = excluded.classification,
            reliability_reason = excluded.reliability_reason,
            data_limitation = excluded.data_limitation,
            verification_status = excluded.verification_status,
            updated_at = excluded.updated_at
        """,
        (
            source_key,
            source.get("title"),
            manufacturer,
            source.get("url"),
            source.get("revision_date"),
            source.get("source_type"),
            confidence_level,
            reliability.get("classification"),
            reliability.get("reason"),
            grade_record.get("data_limitation"),
            grade_record.get("verification_status") or "Unverified",
            now,
            now,
        ),
    )

    row = conn.execute(
        "SELECT id FROM data_sources WHERE source_key = ?",
        (source_key,),
    ).fetchone()
    return int(row["id"]) if row else None


def _upsert_property_record(
    conn: sqlite3.Connection,
    material_id: str,
    grade_record_id: int | None,
    source_id: int | None,
    record_kind: str,
    category: str,
    property_key: str,
    prop_data: dict[str, Any],
    now: str,
) -> None:
    if not isinstance(prop_data, dict):
        return

    data_status = prop_data.get("data_status")
    resolved_kind = record_kind
    if str(data_status or "").strip().lower() == "recommended processing condition":
        resolved_kind = "recommended_processing_condition"

    confidence_level = prop_data.get("confidence_level") or "D"
    if confidence_level not in ("A", "B", "C", "D"):
        confidence_level = "D"

    verification_status = prop_data.get("verification_status") or "Unverified"
    valid_statuses = (
        "Source Confirmed",
        "Cross-checked",
        "Experimentally Verified",
        "Unverified",
        "AI Estimated",
    )
    if verification_status not in valid_statuses:
        verification_status = "Unverified"

    natural_key = f"{material_id}|{grade_record_id or 0}|{resolved_kind}|{category}|{property_key}"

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
            material_id,
            grade_record_id,
            source_id,
            resolved_kind,
            category,
            property_key,
            prop_data.get("value"),
            prop_data.get("tolerance"),
            prop_data.get("min"),
            prop_data.get("max"),
            prop_data.get("limit"),
            prop_data.get("operator"),
            prop_data.get("unit"),
            prop_data.get("test_method"),
            prop_data.get("test_conditions"),
            data_status,
            confidence_level,
            verification_status,
            prop_data.get("source_ref"),
            prop_data.get("note"),
            now,
            now,
        ),
    )


def _build_property_tuple(
    material_id: str,
    grade_record_id: int | None,
    source_id: int | None,
    record_kind: str,
    category: str,
    property_key: str,
    prop_data: dict[str, Any],
    now: str,
) -> tuple[Any, ...] | None:
    if not isinstance(prop_data, dict):
        return None

    data_status = prop_data.get("data_status")
    resolved_kind = record_kind
    if str(data_status or "").strip().lower() == "recommended processing condition":
        resolved_kind = "recommended_processing_condition"

    confidence_level = prop_data.get("confidence_level") or "D"
    if confidence_level not in ("A", "B", "C", "D"):
        confidence_level = "D"

    verification_status = prop_data.get("verification_status") or "Unverified"
    valid_statuses = (
        "Source Confirmed",
        "Cross-checked",
        "Experimentally Verified",
        "Unverified",
        "AI Estimated",
    )
    if verification_status not in valid_statuses:
        verification_status = "Unverified"

    natural_key = f"{material_id}|{grade_record_id or 0}|{resolved_kind}|{category}|{property_key}"
    return (
        natural_key,
        material_id,
        grade_record_id,
        source_id,
        resolved_kind,
        category,
        property_key,
        prop_data.get("value"),
        prop_data.get("tolerance"),
        prop_data.get("min"),
        prop_data.get("max"),
        prop_data.get("limit"),
        prop_data.get("operator"),
        prop_data.get("unit"),
        prop_data.get("test_method"),
        prop_data.get("test_conditions"),
        data_status,
        confidence_level,
        verification_status,
        prop_data.get("source_ref"),
        prop_data.get("note"),
        now,
        now,
    )


def seed_from_materials_json(
    db_path: Path = DB_PATH,
    seed_path: Path = SEED_MATERIALS_PATH,
    actor: str = "seed_importer",
    force: bool = False,
) -> dict[str, int]:
    """Initialize schema and idempotently import materials.json into SQLite or Turso."""
    seed_path = Path(seed_path)
    if not seed_path.exists():
        raise FileNotFoundError(f"Seed file not found: {seed_path}")

    payload = json.loads(seed_path.read_text(encoding="utf-8"))
    materials = payload.get("materials")
    if not isinstance(materials, list):
        raise ValueError("Invalid materials.json format: 'materials' list expected.")

    turso_active = is_turso_enabled(db_path)
    if turso_active and not force:
        try:
            with get_connection(db_path) as check_conn:
                existing = check_conn.execute("SELECT COUNT(*) FROM materials").fetchone()[0]
                if int(existing) >= len(materials) and len(materials) > 0:
                    return {
                        "materials": int(existing),
                        "data_sources": 0,
                        "grade_records": 0,
                        "property_records": 0,
                    }
        except Exception:
            pass

    init_schema(db_path=db_path, actor=actor)
    now = utc_now_iso()

    counts = {
        "materials": 0,
        "data_sources": 0,
        "grade_records": 0,
        "property_records": 0,
    }

    material_rows: list[tuple[Any, ...]] = []
    source_rows_by_key: dict[str, tuple[Any, ...]] = {}
    grade_specs: list[dict[str, Any]] = []

    for mat in materials:
        mat_id = mat["id"]
        material_rows.append(
            (
                mat_id,
                mat["name"],
                mat["type"],
                mat["category"],
                mat.get("recycling_process"),
                mat.get("description"),
                json.dumps(mat.get("typical_data") or {}, ensure_ascii=False),
                json.dumps(mat.get("properties") or {}, ensure_ascii=False),
                mat.get("data_status"),
                now,
                now,
            )
        )
        counts["materials"] += 1

        for grade_rec in mat.get("grade_records") or []:
            manufacturer = grade_rec.get("manufacturer") or "Unknown"
            grade_name = grade_rec.get("grade") or "Unnamed"
            source = grade_rec.get("source")
            source_key: str | None = None
            if isinstance(source, dict) and source.get("title"):
                reliability = grade_rec.get("source_reliability") or {}
                conf_src = reliability.get("confidence_level") or "D"
                if conf_src not in ("A", "B", "C", "D"):
                    conf_src = "D"
                source_key = "|".join(
                    [
                        str(manufacturer or "").strip(),
                        str(source.get("title") or "").strip(),
                        str(source.get("url") or "").strip(),
                    ]
                )
                source_rows_by_key[source_key] = (
                    source_key,
                    source.get("title"),
                    manufacturer,
                    source.get("url"),
                    source.get("revision_date"),
                    source.get("source_type"),
                    conf_src,
                    reliability.get("classification"),
                    reliability.get("reason"),
                    grade_rec.get("data_limitation"),
                    grade_rec.get("verification_status") or "Unverified",
                    now,
                    now,
                )
                counts["data_sources"] += 1

            reliability = grade_rec.get("source_reliability") or {}
            conf = reliability.get("confidence_level") or "D"
            if conf not in ("A", "B", "C", "D"):
                conf = "D"

            grade_specs.append(
                {
                    "mat_id": mat_id,
                    "source_key": source_key,
                    "manufacturer": manufacturer,
                    "grade_name": grade_name,
                    "grade_rec": grade_rec,
                    "conf": conf,
                }
            )
            counts["grade_records"] += 1

    with get_connection(db_path) as conn:
        if source_rows_by_key:
            conn.executemany(
                """
                INSERT INTO data_sources (
                    source_key, title, manufacturer_or_org, url, revision_date, source_type,
                    confidence_level, classification, reliability_reason, data_limitation,
                    verification_status, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(source_key) DO UPDATE SET
                    title = excluded.title,
                    manufacturer_or_org = excluded.manufacturer_or_org,
                    url = excluded.url,
                    revision_date = excluded.revision_date,
                    source_type = excluded.source_type,
                    confidence_level = excluded.confidence_level,
                    classification = excluded.classification,
                    reliability_reason = excluded.reliability_reason,
                    data_limitation = excluded.data_limitation,
                    verification_status = excluded.verification_status,
                    updated_at = excluded.updated_at
                """,
                list(source_rows_by_key.values()),
            )

        source_id_map = {
            r["source_key"]: int(r["id"])
            for r in conn.execute("SELECT id, source_key FROM data_sources").fetchall()
        }

        if material_rows:
            conn.executemany(
                """
                INSERT INTO materials (
                    id, name, type, category, recycling_process, description,
                    typical_data_json, properties_json, data_status, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    type = excluded.type,
                    category = excluded.category,
                    recycling_process = excluded.recycling_process,
                    description = excluded.description,
                    typical_data_json = excluded.typical_data_json,
                    properties_json = excluded.properties_json,
                    data_status = excluded.data_status,
                    updated_at = excluded.updated_at
                """,
                material_rows,
            )

        grade_rows = [
            (
                spec["mat_id"],
                source_id_map.get(spec["source_key"]) if spec["source_key"] else None,
                spec["manufacturer"],
                spec["grade_name"],
                spec["grade_rec"].get("application"),
                spec["grade_rec"].get("data_type"),
                spec["grade_rec"].get("verification_status") or "Unverified",
                spec["conf"],
                spec["grade_rec"].get("data_limitation"),
                now,
                now,
            )
            for spec in grade_specs
        ]
        if grade_rows:
            conn.executemany(
                """
                INSERT INTO grade_records (
                    material_id, source_id, manufacturer, grade, application,
                    data_type, verification_status, confidence_level, data_limitation,
                    created_at, updated_at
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
                grade_rows,
            )

        grade_id_map = {
            (r["material_id"], r["manufacturer"], r["grade"]): int(r["id"])
            for r in conn.execute(
                "SELECT id, material_id, manufacturer, grade FROM grade_records"
            ).fetchall()
        }

        prop_rows_by_key: dict[str, tuple[Any, ...]] = {}

        for mat in materials:
            mat_id = mat["id"]
            for category, items in (mat.get("typical_data") or {}).items():
                if isinstance(items, dict):
                    for prop_key, prop_data in items.items():
                        row_t = _build_property_tuple(
                            mat_id, None, None, "typical_property", category, prop_key, prop_data, now
                        )
                        if row_t is not None:
                            prop_rows_by_key[row_t[0]] = row_t
                            counts["property_records"] += 1

            for category, items in (mat.get("properties") or {}).items():
                if isinstance(items, dict):
                    for prop_key, prop_data in items.items():
                        row_t = _build_property_tuple(
                            mat_id, None, None, "measured_property", category, prop_key, prop_data, now
                        )
                        if row_t is not None:
                            prop_rows_by_key[row_t[0]] = row_t
                            counts["property_records"] += 1

        for spec in grade_specs:
            mat_id = spec["mat_id"]
            grade_record_id = grade_id_map[(mat_id, spec["manufacturer"], spec["grade_name"])]
            source_id = source_id_map.get(spec["source_key"]) if spec["source_key"] else None
            grade_rec = spec["grade_rec"]

            for category, items in (grade_rec.get("properties") or {}).items():
                if isinstance(items, dict):
                    for prop_key, prop_data in items.items():
                        row_t = _build_property_tuple(
                            mat_id,
                            grade_record_id,
                            source_id,
                            "measured_property",
                            category,
                            prop_key,
                            prop_data,
                            now,
                        )
                        if row_t is not None:
                            prop_rows_by_key[row_t[0]] = row_t
                            counts["property_records"] += 1

            for prop_key, prop_data in (
                grade_rec.get("recommended_processing_conditions") or {}
            ).items():
                row_t = _build_property_tuple(
                    mat_id,
                    grade_record_id,
                    source_id,
                    "recommended_processing_condition",
                    "recommended_processing",
                    prop_key,
                    prop_data,
                    now,
                )
                if row_t is not None:
                    prop_rows_by_key[row_t[0]] = row_t
                    counts["property_records"] += 1

        if prop_rows_by_key:
            conn.executemany(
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
                list(prop_rows_by_key.values()),
            )

        record_audit_log(
            conn,
            action="SEED_IMPORT",
            entity_type="database",
            entity_id=Path(db_path).name,
            actor=actor,
            details=counts,
        )
        conn.commit()

    return counts


if __name__ == "__main__":
    summary = seed_from_materials_json()
    print(f"Database initialized and seeded: {json.dumps(summary)}")
