"""Zero-hallucination material search and AI recommendation engine backed by SQLite."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from pathlib import Path
from typing import Any

import httpx

from .config import DB_PATH
from .database import get_connection

DISCLAIMER_TEXT = "AI 輔助決策聲明（不可取代工程師最終驗證）"

CONFIRMED_STATUSES = {
    "Source Confirmed",
    "Cross-checked",
    "Experimentally Verified",
}

CORE_ENGINEERING_AUDIT_KEYS: list[tuple[str, str, str]] = [
    ("melting_temperature", "thermal", "Melting Temperature (熔點)"),
    ("tensile_strength", "mechanical", "Tensile Strength (抗拉強度)"),
    ("elongation_at_break", "mechanical", "Elongation at Break (斷裂伸長率)"),
]

PROPERTY_DISPLAY_LABELS: dict[str, str] = {
    "melting_temperature": "Melting Temperature (熔點)",
    "heat_deflection_temperature": "Heat Deflection Temperature (熱變形溫度)",
    "tensile_strength": "Tensile Strength (抗拉強度)",
    "tensile_strength_test": "Tensile Strength Test (抗拉強度測試)",
    "elongation_at_break": "Elongation at Break (斷裂伸長率)",
    "flexural_modulus": "Flexural Modulus (彎曲模數)",
    "bulk_density": "Bulk Density (堆積密度)",
    "density": "Density (密度)",
    "ash_content": "Ash Content (灰分)",
    "moisture_content": "Moisture Content (含水率)",
    "acetaldehyde": "Acetaldehyde (乙醛殘留)",
    "carboxylic_end_group": "Carboxylic End Group (羧基端基)",
    "intrinsic_viscosity": "Intrinsic Viscosity (特性黏度)",
    "pcr_content": "PCR Content (消費後再生比例)",
    "recycled_content": "Recycled Content (再生料含量)",
}


def _format_numeric_value(prop: dict[str, Any]) -> str:
    """Format SQLite numeric fields faithfully without inventing units or values."""
    unit = (prop.get("unit") or "").strip()
    min_val = prop.get("min_value")
    max_val = prop.get("max_value")
    limit_val = prop.get("limit_value")
    val = prop.get("value")
    tol = prop.get("tolerance")
    op = (prop.get("operator") or "").strip()

    if min_val is not None and max_val is not None:
        return f"{min_val}–{max_val} {unit}".strip()
    if min_val is not None:
        return f"Min. {min_val} {unit}".strip()
    if max_val is not None:
        return f"Max. {max_val} {unit}".strip()
    if limit_val is not None:
        return f"{op + ' ' if op else ''}{limit_val} {unit}".strip()
    if val is not None:
        val_str = f"{val:g}" if isinstance(val, float) else str(val)
        if tol is not None:
            tol_str = f"{tol:g}" if isinstance(tol, float) else str(tol)
            val_str = f"{val_str} ± {tol_str}"
        if op:
            val_str = f"{op} {val_str}"
        return f"{val_str} {unit}".strip()
    return "Missing"


def _effective_numeric_for_comparison(prop: dict[str, Any]) -> float | None:
    """Return a conservative comparable float if present, without extrapolating."""
    if prop.get("value") is not None:
        return float(prop["value"])
    if prop.get("min_value") is not None:
        return float(prop["min_value"])
    if prop.get("max_value") is not None:
        return float(prop["max_value"])
    if prop.get("limit_value") is not None:
        return float(prop["limit_value"])
    return None


def _is_property_missing_or_unconfirmed(prop: dict[str, Any]) -> str | None:
    """Return missing/unconfirmed reason label if property cannot be treated as confirmed."""
    data_status = str(prop.get("data_status") or "").strip().lower()
    ver_status = str(prop.get("verification_status") or "").strip()

    has_numeric = any(
        prop.get(field) is not None
        for field in ("value", "min_value", "max_value", "limit_value")
    )
    if not has_numeric or "missing" in data_status or "unavailable" in data_status:
        return "Missing"
    if ver_status == "AI Estimated":
        return "AI Estimated"
    if ver_status not in CONFIRMED_STATUSES:
        return "Unverified"
    return None


def _detect_processing_form(grade_row: sqlite3.Row | dict[str, Any]) -> str:
    """Classify grade processing form strictly from recorded grade & application metadata."""
    haystack = " ".join(
        str(grade_row[field] or "")
        for field in ("grade", "application", "data_limitation")
    ).lower()

    if re.search(r"(\bextrud\w*|\bstock\s+shape\b|\bpet-p\b|\brod\b|\bsheet\b|押出|型材)", haystack):
        return "Extrusion / Stock Shape"
    if re.search(r"(\binjection\b|\bmolding\s+grade\b|射出)", haystack):
        return "Injection Molding"
    if re.search(r"(\bbottle\b|\bblow\b|\bpreform\b|吹瓶|瓶級)", haystack):
        return "Bottle Grade / Blow Molding"
    return "Unspecified"


def parse_query_conditions(query: str) -> dict[str, Any]:
    """Parse natural-language selection requirements using deterministic rules & keywords."""
    lower = query.lower()

    prefer_recycled = any(
        kw in lower
        for kw in (
            "再生", "回收", "recycled", "rpet", "rpp", "pcr",
            "永續", "環保", "sustainable", "sustainability", "循環", "減碳",
        )
    )
    prefer_virgin = any(kw in lower for kw in ("原生", "新料", "virgin"))
    food_packaging = any(
        kw in lower
        for kw in ("食品", "包裝", "瓶", "接觸", "飲料", "food", "packaging", "bottle", "fda", "efsa")
    )
    heat_resistance = any(
        kw in lower
        for kw in ("耐熱", "高溫", "熱變形", "熔點", "熱充填", "heat", "thermal", "temperature", "melting", "hdt", "hot fill")
    )
    mechanical_strength = any(
        kw in lower
        for kw in ("強度", "拉伸", "抗拉", "剛性", "韌性", "延伸", "伸長", "衝擊", "strength", "tensile", "modulus", "elongation", "impact", "stiffness", "mechanical")
    )

    preferred_processing: list[str] = []
    if any(kw in lower for kw in ("射出", "injection")):
        preferred_processing.append("Injection Molding")
    if any(kw in lower for kw in ("押出", "擠出", "extrusion", "stock shape", "型材")):
        preferred_processing.append("Extrusion / Stock Shape")
    if any(kw in lower for kw in ("吹瓶", "吹塑", "blow", "bottle")):
        preferred_processing.append("Bottle Grade / Blow Molding")

    min_temperature_c: float | None = None
    temp_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:°\s*c|℃|度\s*c?)", lower)
    if temp_match:
        min_temperature_c = float(temp_match.group(1))
        heat_resistance = True

    mentioned_materials: list[str] = []
    for mat_id in ("PET", "rPET", "PP", "rPP"):
        if re.search(rf"\b{re.escape(mat_id.lower())}\b", lower):
            mentioned_materials.append(mat_id)

    matched_tags: list[str] = []
    if food_packaging:
        matched_tags.append("food_packaging")
    if heat_resistance:
        matched_tags.append("heat_resistance")
    if prefer_recycled:
        matched_tags.append("prefer_recycled")
    if prefer_virgin:
        matched_tags.append("prefer_virgin")
    if mechanical_strength:
        matched_tags.append("mechanical_strength")
    matched_tags.extend(preferred_processing)

    return {
        "prefer_recycled": prefer_recycled,
        "prefer_virgin": prefer_virgin,
        "food_packaging": food_packaging,
        "heat_resistance": heat_resistance,
        "min_temperature_c": min_temperature_c,
        "mechanical_strength": mechanical_strength,
        "preferred_processing": preferred_processing,
        "mentioned_materials": mentioned_materials,
        "matched_tags": matched_tags,
    }


def _load_materials_snapshot(
    db_path: Path,
    material_ids: list[str] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Read materials, grades, properties, and sources directly from SQLite."""
    with get_connection(db_path) as conn:
        if material_ids:
            placeholders = ",".join("?" for _ in material_ids)
            mat_rows = conn.execute(
                f"SELECT * FROM materials WHERE LOWER(id) IN ({placeholders}) ORDER BY rowid ASC",
                [m.lower() for m in material_ids],
            ).fetchall()
        else:
            mat_rows = conn.execute("SELECT * FROM materials ORDER BY rowid ASC").fetchall()

        citations_by_key: dict[tuple[str, str], dict[str, Any]] = {}
        materials_data: list[dict[str, Any]] = []

        for mat in mat_rows:
            mat_id = mat["id"]
            grade_rows = conn.execute(
                """
                SELECT g.*,
                       s.title AS src_title,
                       s.url AS src_url,
                       s.manufacturer_or_org AS src_org,
                       s.revision_date AS src_revision_date,
                       s.source_type AS src_type,
                       s.confidence_level AS src_confidence_level,
                       s.classification AS src_classification
                FROM grade_records g
                LEFT JOIN data_sources s ON g.source_id = s.id
                WHERE g.material_id = ?
                ORDER BY g.id ASC
                """,
                (mat_id,),
            ).fetchall()

            grade_lookup: dict[int, dict[str, Any]] = {}
            grades_list: list[dict[str, Any]] = []
            for g in grade_rows:
                proc_form = _detect_processing_form(g)
                grade_info = {
                    "id": g["id"],
                    "manufacturer": g["manufacturer"],
                    "grade": g["grade"],
                    "application": g["application"],
                    "data_type": g["data_type"],
                    "processing_form": proc_form,
                    "confidence_level": g["confidence_level"],
                    "verification_status": g["verification_status"],
                    "data_limitation": g["data_limitation"],
                    "source_title": g["src_title"],
                    "source_url": g["src_url"],
                    "source_org": g["src_org"],
                    "source_revision_date": g["src_revision_date"],
                }
                grade_lookup[g["id"]] = grade_info
                grades_list.append(grade_info)

                if g["src_title"] or g["src_url"]:
                    _register_citation(
                        citations_by_key,
                        title=g["src_title"] or f"{g['manufacturer']} {g['grade']}",
                        url=g["src_url"],
                        org=g["src_org"] or g["manufacturer"],
                        revision_date=g["src_revision_date"],
                        confidence_level=g["src_confidence_level"] or g["confidence_level"],
                        material_id=mat_id,
                    )

            prop_rows = conn.execute(
                """
                SELECT p.*,
                       ps.title AS p_src_title,
                       ps.url AS p_src_url,
                       ps.manufacturer_or_org AS p_src_org,
                       ps.revision_date AS p_src_revision_date,
                       ps.confidence_level AS p_src_confidence_level
                FROM property_records p
                LEFT JOIN data_sources ps ON p.source_id = ps.id
                WHERE p.material_id = ?
                ORDER BY p.id ASC
                """,
                (mat_id,),
            ).fetchall()

            measured_props: list[dict[str, Any]] = []
            rec_processing: list[dict[str, Any]] = []

            for p in prop_rows:
                grade_meta = grade_lookup.get(p["grade_record_id"]) if p["grade_record_id"] else None
                src_title = p["p_src_title"] or (grade_meta["source_title"] if grade_meta else None)
                src_url = p["p_src_url"] or (grade_meta["source_url"] if grade_meta else None)
                if not src_url and isinstance(p["source_ref"], str) and p["source_ref"].startswith(("http://", "https://")):
                    src_url = p["source_ref"]

                prop_dict = dict(p)
                prop_dict["formatted_value"] = _format_numeric_value(prop_dict)
                prop_dict["grade"] = grade_meta["grade"] if grade_meta else None
                prop_dict["manufacturer"] = grade_meta["manufacturer"] if grade_meta else None
                prop_dict["source_title"] = src_title
                prop_dict["source_url"] = src_url

                if src_title or src_url:
                    _register_citation(
                        citations_by_key,
                        title=src_title or p["source_ref"] or "Referenced Source",
                        url=src_url,
                        org=p["p_src_org"] or (grade_meta["source_org"] if grade_meta else None),
                        revision_date=p["p_src_revision_date"] or (grade_meta["source_revision_date"] if grade_meta else None),
                        confidence_level=p["p_src_confidence_level"] or p["confidence_level"],
                        material_id=mat_id,
                    )

                if p["record_kind"] == "recommended_processing_condition":
                    rec_processing.append(prop_dict)
                else:
                    measured_props.append(prop_dict)

            materials_data.append(
                {
                    "id": mat_id,
                    "name": mat["name"],
                    "type": mat["type"],
                    "category": mat["category"],
                    "recycling_process": mat["recycling_process"],
                    "description": mat["description"],
                    "data_status": mat["data_status"],
                    "grades": grades_list,
                    "measured_properties": measured_props,
                    "recommended_processing_conditions": rec_processing,
                }
            )

        return materials_data, list(citations_by_key.values())


def _register_citation(
    registry: dict[tuple[str, str], dict[str, Any]],
    *,
    title: str,
    url: str | None,
    org: str | None,
    revision_date: str | None,
    confidence_level: str | None,
    material_id: str,
) -> None:
    key = (title.strip(), (url or "").strip())
    if key not in registry:
        registry[key] = {
            "title": title.strip(),
            "url": url,
            "manufacturer_or_org": org,
            "revision_date": revision_date,
            "confidence_level": confidence_level,
            "material_ids": [material_id],
        }
    elif material_id not in registry[key]["material_ids"]:
        registry[key]["material_ids"].append(material_id)


def _evaluate_material(
    mat: dict[str, Any],
    parsed: dict[str, Any],
    observed_keys: dict[str, str],
) -> dict[str, Any]:
    """Produce deterministic criteria checks, missing flags, and sustainability summary."""
    mat_id = mat["id"]
    is_recycled = str(mat["type"]).strip().lower() == "recycled"
    recycling_process = mat.get("recycling_process")
    recycling_process_verified = bool(
        recycling_process
        and str(recycling_process).strip().lower() not in {"to be verified", "unknown", "pending", "n/a"}
    )

    measured = mat["measured_properties"]
    by_key: dict[str, list[dict[str, Any]]] = {}
    for prop in measured:
        by_key.setdefault(prop["property_key"], []).append(prop)

    matched_criteria: list[dict[str, Any]] = []
    unmet_or_missing: list[dict[str, Any]] = []
    score = 0.0

    # Check sustainability & PCR metrics from SQLite
    pcr_records = [
        p
        for p in measured
        if p["category"] == "sustainability"
        or "pcr" in p["property_key"].lower()
        or "recycled" in p["property_key"].lower()
    ]
    pcr_display: str | None = None
    standards: list[str] = []
    for pcr in pcr_records:
        if pcr.get("test_method") and pcr["test_method"] not in standards:
            standards.append(pcr["test_method"])
        issue = _is_property_missing_or_unconfirmed(pcr)
        if issue is None and pcr_display is None:
            pcr_display = pcr["formatted_value"]

    if parsed["prefer_recycled"]:
        if is_recycled:
            score += 20
            matched_criteria.append(
                {
                    "criterion": "sustainability_type",
                    "label": "再生材料類型 (Recycled Material)",
                    "value": f"{mat['type']} ({mat['name']})",
                    "unit": None,
                    "test_method": ", ".join(standards) if standards else None,
                    "verification_status": "Source Confirmed" if recycling_process_verified else "Pending Verification",
                    "confidence_level": "A" if pcr_display else "C",
                    "note": (
                        f"PCR: {pcr_display}" if pcr_display else "類型符合再生材料偏好，但 PCR 比例與回收製程待確認"
                    ),
                }
            )
            if pcr_display:
                score += 12
            if not recycling_process_verified:
                unmet_or_missing.append(
                    {
                        "property_key": "recycling_process",
                        "category": "sustainability",
                        "status": "Unverified",
                        "message": f"回收製程欄位為「{recycling_process or 'Missing'}」，尚未確認，建議補充實測或人工審核。",
                    }
                )
                score -= 4
            if not pcr_display:
                unmet_or_missing.append(
                    {
                        "property_key": "pcr_content",
                        "category": "sustainability",
                        "status": "Missing",
                        "message": "資料庫未記載已確認之 PCR 再生含量比例與驗證標準（如 EN 15343:2007），尚未確認。",
                    }
                )
        else:
            unmet_or_missing.append(
                {
                    "property_key": "recycled_material_preference",
                    "category": "sustainability",
                    "status": "Unmet",
                    "message": f"{mat_id} 為原生材料（{mat['type']}），不符合「優先再生材料」需求（永續權衡項目）。",
                }
            )
            score -= 5
    elif parsed["prefer_virgin"] and not is_recycled:
        score += 15
        matched_criteria.append(
            {
                "criterion": "virgin_material_preference",
                "label": "原生材料類型 (Virgin Material)",
                "value": mat["type"],
                "unit": None,
                "test_method": None,
                "verification_status": "Source Confirmed",
                "confidence_level": "A",
            }
        )

    # Audit every core property + every observed property across compared materials
    audit_keys: dict[str, tuple[str, str]] = {}
    for prop_key, cat, label in CORE_ENGINEERING_AUDIT_KEYS:
        audit_keys[prop_key] = (cat, label)
    for prop_key, cat in observed_keys.items():
        if prop_key not in audit_keys:
            audit_keys[prop_key] = (cat, PROPERTY_DISPLAY_LABELS.get(prop_key, prop_key))

    confirmed_count = 0
    for prop_key, (cat, label) in audit_keys.items():
        records = by_key.get(prop_key, [])
        if not records:
            unmet_or_missing.append(
                {
                    "property_key": prop_key,
                    "label": label,
                    "category": cat,
                    "status": "Missing",
                    "message": f"{mat_id} 的 {prop_key} 在資料庫中為 Missing，尚未確認，建議補充實測或人工審核。",
                }
            )
            if prop_key in {"melting_temperature", "tensile_strength", "elongation_at_break"}:
                score -= 5
            continue

        for rec in records:
            issue = _is_property_missing_or_unconfirmed(rec)
            if issue is not None:
                unmet_or_missing.append(
                    {
                        "property_key": prop_key,
                        "label": label,
                        "category": rec["category"],
                        "status": issue,
                        "reported_value": rec["formatted_value"],
                        "confidence_level": rec["confidence_level"],
                        "verification_status": rec["verification_status"],
                        "message": (
                            f"{mat_id} 的 {prop_key} 目前為 {issue}（{rec['formatted_value']}，Confidence {rec['confidence_level']}），"
                            "尚未確認，建議補充實測或人工審核。"
                        ),
                    }
                )
                score -= 6
                continue

            # Confirmed measured property
            confirmed_count += 1
            score += 12

            # Check explicit thermal threshold if specified
            if prop_key in {"melting_temperature", "heat_deflection_temperature"} and parsed["min_temperature_c"] is not None:
                eff_val = _effective_numeric_for_comparison(rec)
                if eff_val is not None and eff_val < parsed["min_temperature_c"]:
                    unmet_or_missing.append(
                        {
                            "property_key": prop_key,
                            "label": label,
                            "category": rec["category"],
                            "status": "Unmet",
                            "reported_value": rec["formatted_value"],
                            "test_method": rec.get("test_method"),
                            "message": (
                                f"{mat_id} 實測 {prop_key} 為 {rec['formatted_value']}（{rec.get('test_method') or '未標註標準'}），"
                                f"低於需求門檻 {parsed['min_temperature_c']:g} °C。"
                            ),
                        }
                    )
                    score -= 10
                    continue
                score += 10

            if parsed["heat_resistance"] and prop_key in {"melting_temperature", "heat_deflection_temperature"}:
                score += 10
            if parsed["food_packaging"] and prop_key in {"acetaldehyde", "moisture_content", "ash_content"}:
                score += 8
            if parsed["mechanical_strength"] and rec["category"] == "mechanical":
                score += 10

            matched_criteria.append(
                {
                    "property_key": prop_key,
                    "label": label,
                    "category": rec["category"],
                    "value": rec["formatted_value"],
                    "unit": rec.get("unit"),
                    "test_method": rec.get("test_method"),
                    "test_conditions": rec.get("test_conditions"),
                    "confidence_level": rec["confidence_level"],
                    "verification_status": rec["verification_status"],
                    "grade": rec.get("grade"),
                    "manufacturer": rec.get("manufacturer"),
                    "source_url": rec.get("source_url"),
                    "note": rec.get("note"),
                }
            )

    # Food packaging & grade-level checks
    grades = mat["grades"]
    if grades:
        score += 12
        for g in grades:
            app_lower = str(g.get("application") or "").lower()
            if parsed["food_packaging"] and any(kw in app_lower for kw in ("bottle", "food", "packaging", "食品", "瓶")):
                score += 8
            if parsed["preferred_processing"] and g["processing_form"] in parsed["preferred_processing"]:
                score += 10
    else:
        unmet_or_missing.append(
            {
                "property_key": "grade_records",
                "label": "Commercial Grade TDS (商業牌號技術資料表)",
                "category": "general",
                "status": "Missing",
                "message": f"{mat_id} 尚無原廠商業牌號 TDS 紀錄（Missing），尚未確認，建議補充實測或人工審核。",
            }
        )
        score -= 8

    if parsed["mentioned_materials"] and mat_id in parsed["mentioned_materials"]:
        score += 6

    material_warnings: list[str] = []
    if not grades:
        material_warnings.append(
            f"{mat_id} 目前無原廠牌號技術資料（TDS），無法確認加工成型視窗與食品安全／機械強度適用性。"
        )
    else:
        forms = sorted({g["processing_form"] for g in grades})
        for g in grades:
            if g.get("data_limitation"):
                material_warnings.append(f"{mat_id} ({g['grade']}): {g['data_limitation']}")
        if len(forms) > 1:
            material_warnings.append(
                f"{mat_id} 內部牌號包含不同加工型態（{', '.join(forms)}），選材時不可混用成型條件。"
            )

    non_food_industrial = {"RPP", "ABS", "PA6", "PA66", "PBT", "POM"}
    food_contact_blocked = bool(parsed.get("food_packaging") and str(mat_id).upper() in non_food_industrial)
    if food_contact_blocked:
        score = 0.0
        suitability_status = "Blocked — Food-Contact Policy Violation"
        material_warnings.insert(
            0,
            f"{mat_id} 目前資料庫牌號為工業級且未具備食品接觸（FDA/EFSA）認證，於食品接觸情境下已強制歸零並封鎖推薦。",
        )
        unmet_or_missing.append(
            {
                "property_key": "food_contact_compliance",
                "label": "Food-Contact Compliance (食品接觸法規合規)",
                "category": "regulatory",
                "status": "Unmet",
                "message": f"{mat_id} 缺乏食品接觸認證，不適用於直接食品接觸情境，已強制歸零並封鎖。",
            }
        )
    elif confirmed_count == 0:
        suitability_status = "Insufficient Data — Verification Required"
    elif any(item["status"] in {"Missing", "Unverified", "AI Estimated", "Unmet"} for item in unmet_or_missing):
        suitability_status = "Partial Match — Missing / Unverified Items"
    else:
        suitability_status = "Strong Match — Source Confirmed"

    sustainability_summary = {
        "type": mat["type"],
        "is_recycled": is_recycled,
        "recycling_process": recycling_process,
        "recycling_process_verified": recycling_process_verified,
        "pcr_content": pcr_display,
        "standards": standards,
        "summary": (
            f"{mat['type']} 材料；回收製程：{recycling_process or '無/不適用'}"
            + (f"；PCR 含量：{pcr_display}" if pcr_display else "；PCR 含量：資料庫未記載")
            + (f"；標準：{', '.join(standards)}" if standards else "")
        ),
    }

    return {
        "material_id": mat_id,
        "name": mat["name"],
        "type": mat["type"],
        "category": mat["category"],
        "score": round(score, 2),
        "suitability_status": suitability_status,
        "confirmed_property_count": confirmed_count,
        "matched_criteria": matched_criteria,
        "unmet_or_missing_criteria": unmet_or_missing,
        "sustainability_summary": sustainability_summary,
        "grade_summaries": grades,
        "recommended_processing_conditions": [
            {
                "property_key": rp["property_key"],
                "value": rp["formatted_value"],
                "unit": rp.get("unit"),
                "grade": rp.get("grade"),
                "confidence_level": rp["confidence_level"],
                "verification_status": rp["verification_status"],
            }
            for rp in mat["recommended_processing_conditions"]
        ],
        "engineering_warnings": material_warnings,
    }


def _build_cross_material_warnings(recommendations: list[dict[str, Any]]) -> list[str]:
    """Detect processing form differences and global data gaps across candidates."""
    warnings: list[str] = []
    form_grades: list[tuple[str, str, str]] = []
    for rec in recommendations:
        for g in rec["grade_summaries"]:
            if g["processing_form"] != "Unspecified":
                form_grades.append((rec["material_id"], g["grade"], g["processing_form"]))

    distinct_forms = {item[2] for item in form_grades}
    if len(distinct_forms) > 1:
        detail = "；".join(f"{mat_id} {grade}（{form}）" for mat_id, grade, form in form_grades)
        warnings.append(
            f"加工型態差異警告：候選牌號對應不同成型製程（{detail}），不可直接跨製程替換，須確認模具／押出設備相容性。"
        )
    elif len(form_grades) >= 1:
        grade_descs = "；".join(f"{mat_id} {grade}（{form}）" for mat_id, grade, form in form_grades)
        missing_grade_mats = [r["material_id"] for r in recommendations if not r["grade_summaries"]]
        if missing_grade_mats:
            warnings.append(
                f"加工型態比較提醒：目前僅 {grade_descs} 具備明確牌號製程定位；"
                f"{', '.join(missing_grade_mats)} 尚無對應商用牌號（Missing），不可假設其成型加工視窗相同。"
            )

    ai_or_unverified = []
    for rec in recommendations:
        for item in rec["unmet_or_missing_criteria"]:
            if item["status"] in {"AI Estimated", "Unverified"} and item["property_key"] != "recycling_process":
                ai_or_unverified.append(f"{rec['material_id']} {item['property_key']} ({item['status']})")
    if ai_or_unverified:
        warnings.append(
            f"資料治理提醒：{', '.join(ai_or_unverified)} 尚未經人工核准為實測數據，禁止作為正式選材驗證依據。"
        )

    return warnings


def _build_deterministic_report(
    query: str,
    parsed: dict[str, Any],
    recommendations: list[dict[str, Any]],
    engineering_warnings: list[str],
    citations: list[dict[str, Any]],
) -> str:
    """Build a structured, zero-hallucination Markdown report strictly from SQLite records."""
    lines: list[str] = []
    lines.append("## Zero-Hallucination 選材分析報告（確定性 SQLite 規則引擎）")
    lines.append("")
    lines.append(f"- **查詢需求**：{query}")
    tags_label = ", ".join(parsed["matched_tags"]) if parsed["matched_tags"] else "一般綜合選材檢索"
    lines.append(f"- **解析條件**：{tags_label}")
    if parsed["min_temperature_c"] is not None:
        lines.append(f"- **最低耐熱溫度門檻**：{parsed['min_temperature_c']:g} °C")
    lines.append("")

    lines.append("### 1. 候選材料排序與實測依據")
    for rec in recommendations:
        lines.append(
            f"#### #{rec['rank']} {rec['material_id']} — {rec['name']}（{rec['type']} / {rec['suitability_status']}）"
        )
        lines.append(f"- **永續摘要**：{rec['sustainability_summary']['summary']}")
        if rec["grade_summaries"]:
            for g in rec["grade_summaries"]:
                lines.append(
                    f"- **商用牌號**：{g['manufacturer']} `{g['grade']}`"
                    f"（應用：{g.get('application') or '未標註'}；加工型態：{g['processing_form']}；"
                    f"Confidence {g['confidence_level']} / {g['verification_status']}）"
                )
        else:
            lines.append("- **商用牌號**：資料庫尚無商用牌號 TDS（Missing），尚未確認，建議補充實測或人工審核。")

        if rec["matched_criteria"]:
            lines.append("- **符合項目與 SQLite 實測數值**：")
            for m in rec["matched_criteria"]:
                method_part = f" | 標準：{m['test_method']}" if m.get("test_method") else ""
                cond_part = f"（條件：{m['test_conditions']}）" if m.get("test_conditions") else ""
                conf_part = f" | Confidence {m['confidence_level']} / {m['verification_status']}"
                lines.append(f"  - `{m.get('property_key') or m.get('criterion')}`：**{m['value']}**{method_part}{cond_part}{conf_part}")

        if rec["recommended_processing_conditions"]:
            proc_strs = [
                f"`{rp['property_key']}` = {rp['value']}"
                for rp in rec["recommended_processing_conditions"]
            ]
            lines.append(
                "- **建議加工條件（僅供參考，非實測物性）**：" + "；".join(proc_strs)
            )

        if rec["unmet_or_missing_criteria"]:
            lines.append("- **缺漏／未確認／不符合項目警告**：")
            for u in rec["unmet_or_missing_criteria"]:
                lines.append(f"  - [{u['status']}] `{u['property_key']}`：{u['message']}")
        lines.append("")

    has_missing_or_extreme = bool(engineering_warnings) or any(
        rec.get("unmet_or_missing_criteria") for rec in recommendations
    )
    if has_missing_or_extreme:
        lines.append("### 2. 缺漏物性、極端工況限制與查證／補件指引")
        lines.append(
            "- **風險限制說明**：當關鍵物性標示為 `Missing`、`Unverified` 或 `AI Estimated`，或查詢涉及高溫／滅菌／化學／食品等嚴苛條件時，"
            "現有資料庫尚不足以單獨確認長期合規與安全邊界，不可將缺漏欄位視為已通過或自行推估數值。"
        )
        lines.append(
            "- **查證與補件建議**：請核對目標商用牌號的原廠 TDS、安全資料表（SDS）或法規合規證明，並至「材料詳情」或「人工審核中心」提交補件與實測資料後重新評估。"
        )
        for warn in engineering_warnings:
            lines.append(f"- {warn}")
        lines.append("")

    lines.append("### 3. 原廠技術來源清單（Citations）")
    if citations:
        for cit in citations:
            url_part = cit["url"] if cit.get("url") else "未提供 URL"
            lines.append(
                f"- [{cit['title']}]({url_part})（材料：{', '.join(cit['material_ids'])}；Confidence {cit.get('confidence_level') or 'N/A'}）"
                if cit.get("url")
                else f"- {cit['title']}（URL 缺失；材料：{', '.join(cit['material_ids'])}）"
            )
    else:
        lines.append("- 目前候選材料尚無已登錄之原廠技術來源 URL。")

    lines.append("")
    lines.append(f"---\n**{DISCLAIMER_TEXT}**")
    return "\n".join(lines)


def _build_ollama_prompt(
    query: str,
    parsed: dict[str, Any],
    recommendations: list[dict[str, Any]],
    engineering_warnings: list[str],
    citations: list[dict[str, Any]],
) -> str:
    """Create a strict grounded prompt forcing Ollama to cite only SQLite facts."""
    grounded_payload = {
        "query": query,
        "parsed_conditions": parsed,
        "recommendations": [
            {
                "rank": r["rank"],
                "material_id": r["material_id"],
                "name": r["name"],
                "type": r["type"],
                "suitability_status": r["suitability_status"],
                "sustainability_summary": r["sustainability_summary"],
                "grade_summaries": r["grade_summaries"],
                "matched_criteria": r["matched_criteria"],
                "unmet_or_missing_criteria": r["unmet_or_missing_criteria"],
                "recommended_processing_conditions": r["recommended_processing_conditions"],
            }
            for r in recommendations
        ],
        "engineering_warnings": engineering_warnings,
        "citations": citations,
    }
    grounded_json = json.dumps(grounded_payload, ensure_ascii=False, indent=2)

    return (
        "你是 Material Intelligence 的材料工程決策輔助專家。請嚴格根據以下 SQLite 檢索結果撰寫繁體中文選材分析報告。\n\n"
        "【嚴格零幻覺規則（必須 100% 遵守）】：\n"
        "1. 只能引用下方 JSON 中實際存在的數值、原始單位、測試標準（test_method）、牌號名稱與來源網址（url）。\n"
        "2. 嚴禁推估、編造或補充任何 JSON 內沒有的數字或標準。\n"
        "3. 遇到狀態為 Missing、Unverified 或 AI Estimated 的欄位，必須明確警告「尚未確認，建議補充實測或人工審核」。\n"
        "4. 若有加工型態差異或缺乏牌號警告（engineering_warnings），必須明確列出。\n"
        "5. 請區分「實測物性」與「建議加工條件（recommended_processing_conditions）」。\n"
        "6. 遇到缺漏物性或極端工況時，必須清楚說明風險限制（不可視為已合規或自行推估數值），並引導使用者查證原廠 TDS 或前往提交補件與人工審核。\n"
        f"6. 文末必須固定附上：「{DISCLAIMER_TEXT}」。\n\n"
        f"SQLite 檢索資料：\n{grounded_json}\n"
    )


def _try_ollama_generate(prompt: str) -> tuple[str | None, str | None]:
    """Try local Ollama generate endpoint with 15s timeout; return (text, model) or (None, None)."""
    base_url = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
    configured_model = os.getenv("OLLAMA_MODEL", "").strip()
    model_name = configured_model

    try:
        with httpx.Client(timeout=15.0) as client:
            if not model_name:
                tags_resp = client.get(f"{base_url}/api/tags", timeout=2.0)
                if tags_resp.status_code == 200:
                    tags_data = tags_resp.json()
                    models = tags_data.get("models") or []
                    if models and isinstance(models[0], dict) and models[0].get("name"):
                        model_name = str(models[0]["name"])
                if not model_name:
                    model_name = "llama3.1"

            gen_resp = client.post(
                f"{base_url}/api/generate",
                json={
                    "model": model_name,
                    "prompt": prompt,
                    "stream": False,
                },
                timeout=15.0,
            )
            if gen_resp.status_code != 200:
                return None, None
            payload = gen_resp.json()
            text = str(payload.get("response") or "").strip()
            if not text:
                return None, None
            if DISCLAIMER_TEXT not in text:
                text = f"{text}\n\n---\n**{DISCLAIMER_TEXT}**"
            return text, model_name
    except Exception:
        return None, None


def recommend_materials(
    query: str,
    material_ids: list[str] | None = None,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Run deterministic SQLite retrieval, rule evaluation, and Ollama/fallback reporting."""
    parsed = parse_query_conditions(query)
    materials_data, citations = _load_materials_snapshot(db_path=db_path, material_ids=material_ids)

    observed_keys: dict[str, str] = {}
    for mat in materials_data:
        for prop in mat["measured_properties"]:
            observed_keys.setdefault(prop["property_key"], prop["category"])

    evaluations = [
        _evaluate_material(mat, parsed, observed_keys)
        for mat in materials_data
    ]
# Guard against empty or symbol-only queries producing misleading scores
    has_meaningful_query = bool(re.search(r"[0-9A-Za-z\u4e00-\u9fff]", str(query or "")))
    if not has_meaningful_query:
        for item in evaluations:
            item["score"] = 0.0
            warnings_list = item.setdefault("warnings", [])
            msg = "查詢內容缺少有效文字或工況關鍵字，已將推薦分數歸零以避免誤判。"
            if msg not in warnings_list:
                warnings_list.insert(0, msg)

    evaluations.sort(
        key=lambda item: (item["score"], item["confirmed_property_count"]),
        reverse=True,
    )
    for idx, item in enumerate(evaluations, start=1):
        item["rank"] = idx

    engineering_warnings = _build_cross_material_warnings(evaluations)
    prompt = _build_ollama_prompt(query, parsed, evaluations, engineering_warnings, citations)

    ollama_report, model_used = _try_ollama_generate(prompt)
    if ollama_report:
        engine_mode = "ollama"
        report_markdown = ollama_report
    else:
        engine_mode = "deterministic_fallback"
        model_used = None
        report_markdown = _build_deterministic_report(
            query, parsed, evaluations, engineering_warnings, citations
        )

    return {
        "query": query,
        "parsed_conditions": parsed,
        "engine_mode": engine_mode,
        "model_used": model_used,
        "recommendations": evaluations,
        "engineering_warnings": engineering_warnings,
        "report_markdown": report_markdown,
        "citations": citations,
    }
