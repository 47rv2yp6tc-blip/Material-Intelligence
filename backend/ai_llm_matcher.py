"""Real LLM-powered semantic material matcher grounded strictly in data/materials.json."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter(tags=["ai-match"])

DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "materials.json"
DEFAULT_MODELS = [
    "gemini-4-hydrogen",
    "gemini-4-carbon",
    "gemini-2.5-flash",
]


class AIMatchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=1200)


def _load_materials() -> list[dict[str, Any]]:
    raw = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    if isinstance(raw, list):
        return [m for m in raw if isinstance(m, dict)]
    if isinstance(raw, dict):
        mats = raw.get("materials")
        if isinstance(mats, list):
            return [m for m in mats if isinstance(m, dict)]
        if isinstance(mats, dict):
            return [mats]
    return []


def _format_prop(prop: Any) -> str | None:
    if not isinstance(prop, dict):
        return None
    ds = str(prop.get("data_status") or prop.get("verification_status") or "").lower()
    if ds == "missing":
        return "MISSING (not reported in OEM TDS; DO NOT estimate)"
    val = prop.get("value")
    unit = prop.get("unit") or ""
    std = prop.get("standard") or prop.get("test_method") or ""
    if val is not None:
        return f"{val} {unit}".strip() + (f" ({std})" if std else "")
    if prop.get("min") is not None or prop.get("max") is not None:
        return f"{prop.get('min', '')}-{prop.get('max', '')} {unit}".strip()
    return None


def _build_tds_context(materials: list[dict[str, Any]]) -> str:
    """Build a compact, strictly factual TDS digest from data/materials.json."""
    lines: list[str] = []
    for m in materials:
        mid = m.get("id", "")
        name = m.get("name", "")
        mtype = m.get("type", "")
        desc = m.get("description", "")
        lines.append(f"## [{mid}] {name} ({mtype})")
        if desc:
            lines.append(f"Description: {desc}")
        for gr in m.get("grade_records") or []:
            if not isinstance(gr, dict):
                continue
            grade = gr.get("grade", "")
            mfr = gr.get("manufacturer", "")
            app_txt = gr.get("application", "")
            reg = gr.get("regulatory_compliance") or gr.get("compliance") or ""
            src_reason = (gr.get("source_reliability") or {}).get("reason") or (gr.get("source") or {}).get("reason") or ""
            props_summary: list[str] = []
            props = gr.get("properties") or {}
            if isinstance(props, dict):
                for cat, sub in props.items():
                    if isinstance(sub, dict):
                        for pk, pv in sub.items():
                            formatted = _format_prop(pv)
                            if formatted:
                                props_summary.append(f"{pk}={formatted}")
            grade_line = f"- Grade: {grade} | Mfr: {mfr} | App: {app_txt}"
            if reg:
                grade_line += f" | Reg: {reg}"
            if src_reason:
                grade_line += f" | Note: {src_reason[:160]}"
            lines.append(grade_line)
            if props_summary:
                lines.append("  TDS: " + "; ".join(props_summary))
    return "\n".join(lines)


def _extract_json_payload(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        cleaned = cleaned[start : end + 1]
    return json.loads(cleaned)


def _enforce_zero_hallucination_guardrails(
    query: str,
    llm_data: dict[str, Any],
    materials: list[dict[str, Any]],
) -> dict[str, Any]:
    """Post-validate LLM output against real material IDs and hard safety rules."""
    valid_by_id = {str(m.get("id", "")).upper(): m for m in materials if m.get("id")}
    is_food_query = bool(re.search(r"食品|食安|餐具|餐盒|水壺|杯|飲料|包裝|food|fda|eu\s*10/2011|contact", query, re.I))

    safe_recs: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for item in llm_data.get("recommendations") or []:
        if not isinstance(item, dict):
            continue
        mid_raw = str(item.get("material_id") or "").strip()
        mat = valid_by_id.get(mid_raw.upper())
        if not mat:
            continue
        canonical_id = str(mat["id"])
        if canonical_id in seen_ids:
            continue
        seen_ids.add(canonical_id)

        status = str(item.get("status") or "recommended").lower()
        score = int(item.get("score") or 0)
        rationale = str(item.get("rationale") or "")

        # Hard compliance guardrail: never allow non-food-grade rPP for food contact
        if is_food_query and canonical_id.upper() == "RPP":
            status = "blocked"
            score = 0
            if "紅燈" not in rationale and "禁止" not in rationale:
                rationale = "【系統硬性法規紅燈攔截】Borealis Borcycle™ rPP 為工業級消費後再生料，原廠 TDS 明確禁止用於食品、飲料與飲用水接觸。"

        safe_recs.append(
            {
                "material_id": canonical_id,
                "material_name": str(item.get("material_name") or mat.get("name") or canonical_id),
                "grade": str(item.get("grade") or ""),
                "score": 0 if status == "blocked" else max(1, min(99, score)),
                "status": "blocked" if status == "blocked" else "recommended",
                "key_specs": str(item.get("key_specs") or ""),
                "rationale": rationale,
                "missing_warnings": [str(w) for w in (item.get("missing_warnings") or []) if w],
            }
        )

    red_flags = [str(f) for f in (llm_data.get("red_flags") or []) if f]
    if is_food_query and not any("rPP" in rf or "Borcycle" in rf for rf in red_flags):
        red_flags.insert(
            0,
            "法規紅燈攔截（rPP）：Borealis Borcycle™ 工業再生聚丙烯未具食品接觸認證且原廠禁止用於食安場景，已強制排除。",
        )

    safe_recs.sort(key=lambda r: (r["status"] == "blocked", -r["score"]))

    return {
        "interpreted_requirements": [str(x) for x in (llm_data.get("interpreted_requirements") or []) if x],
        "engineering_summary": str(llm_data.get("engineering_summary") or ""),
        "red_flags": red_flags,
        "recommendations": safe_recs,
    }


@router.get("/api/ai-match/status")
async def ai_match_status() -> dict[str, Any]:
    has_key = bool(os.getenv("GEMINI_API_KEY", "").strip())
    configured_model = os.getenv("GEMINI_MODEL", "").strip() or DEFAULT_MODELS[0]
    return {
        "llm_configured": has_key,
        "default_model": configured_model,
        "materials_count": len(_load_materials()),
    }


@router.post("/api/ai-match")
async def ai_match_materials(payload: AIMatchRequest) -> dict[str, Any]:
    query = payload.query.strip()
    materials = _load_materials()
    api_key = os.getenv("GEMINI_API_KEY", "").strip()

    if not api_key:
        return {
            "engine": "fallback",
            "reason": "尚未在伺服器環境變數設定 GEMINI_API_KEY，已自動切換為本地真實 TDS 引擎。",
        }

    tds_context = _build_tds_context(materials)
    system_instruction = (
        "You are a senior polymer materials engineer for the Material Intelligence platform.\n"
        "STRICT ZERO-HALLUCINATION RULES:\n"
        "1. ONLY recommend or evaluate materials and commercial grades present in the provided OEM TDS DATABASE below.\n"
        "2. NEVER invent, estimate, or fill in any property marked as MISSING. Explicitly note MISSING fields in missing_warnings.\n"
        "3. Infer implicit real-world engineering requirements from the user's application (e.g. dishwasher -> thermal/hydrolysis/FDA; drop-resistant -> notched impact; electronics -> UL94 V-0).\n"
        "4. If food, beverage, tableware, or drinking water contact is implied, ALWAYS mark rPP (Borealis Borcycle) as status='blocked', score=0, and explain the regulatory prohibition in red_flags.\n"
        "5. Reply in Traditional Chinese (繁體中文) if the user query contains Chinese characters, otherwise reply in English.\n"
        "6. Output STRICT JSON matching this exact structure (no extra keys, no markdown):\n"
        "{\n"
        '  "interpreted_requirements": ["string"],\n'
        '  "engineering_summary": "concise 2-3 sentence expert engineering analysis",\n'
        '  "red_flags": ["string"],\n'
        '  "recommendations": [\n'
        "    {\n"
        '      "material_id": "EXACT id from database e.g. PC, PEEK, rPP",\n'
        '      "material_name": "polymer name",\n'
        '      "grade": "exact commercial grade name from database",\n'
        '      "score": 85,\n'
        '      "status": "recommended or blocked",\n'
        '      "key_specs": "short line citing ONLY real TDS values from database",\n'
        '      "rationale": "specific engineering justification referencing user scenario and TDS data",\n'
        '      "missing_warnings": ["any relevant MISSING properties if applicable"]\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Include top 4 best-fitting recommended materials and up to 3 notably blocked/unsuitable materials (so engineers see why unsafe or under-spec options were rejected)."
    )

    user_prompt = f"OEM TDS DATABASE:\n{tds_context}\n\nUSER ENGINEERING REQUEST:\n{query}"

    custom_model = os.getenv("GEMINI_MODEL", "").strip()
    model_candidates = ([custom_model] if custom_model else []) + [
        m for m in DEFAULT_MODELS if m != custom_model
    ]

    last_error = "Unknown LLM error"
    async with httpx.AsyncClient(timeout=28.0) as client:
        for model_id in model_candidates:
            url = f"[https://generativelanguage.googleapis.com/v1beta/models/](https://generativelanguage.googleapis.com/v1beta/models/){model_id}:generateContent"
            body = {
                "system_instruction": {"parts": [{"text": system_instruction}]},
                "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                "generationConfig": {
                    "temperature": 0.15,
                    "responseMimeType": "application/json",
                },
            }
            try:
                resp = await client.post(
                    url,
                    headers={
                        "x-goog-api-key": api_key,
                        "Content-Type": "application/json",
                    },
                    json=body,
                )
                if resp.status_code != 200:
                    last_error = f"{model_id} HTTP {resp.status_code}: {resp.text[:180]}"
                    continue

                data = resp.json()
                candidates = data.get("candidates") or []
                parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
                raw_text = "".join(str(p.get("text") or "") for p in parts)
                parsed = _extract_json_payload(raw_text)
                validated = _enforce_zero_hallucination_guardrails(query, parsed, materials)

                if validated["recommendations"]:
                    return {
                        "engine": "gemini-llm",
                        "model": model_id,
                        **validated,
                    }
                last_error = f"{model_id} returned empty validated recommendations"
            except Exception as exc:
                last_error = f"{model_id} error: {exc}"

    return {
        "engine": "fallback",
        "reason": f"AI 模型暫時無法連線（{last_error}），已自動切換為本地真實 TDS 引擎。",
    }