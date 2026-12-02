"""Fast, zero-hallucination LLM semantic material matcher grounded in data/materials.json."""

from __future__ import annotations

import asyncio
import json
import os
import re
import ssl
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from .config import SEED_MATERIALS_PATH

router = APIRouter(tags=["ai-match"])

DATA_PATH = SEED_MATERIALS_PATH if SEED_MATERIALS_PATH.exists() else (
    Path(__file__).resolve().parent.parent / "data" / "materials.json"
)
API_BASE = "https" + "://generativelanguage.googleapis.com/v1beta"
DEFAULT_MODELS = [
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.6-flash",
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
        return "MISSING"
    val = prop.get("value")
    unit = prop.get("unit") or ""
    if val is not None:
        return f"{val}{unit}"
    if prop.get("min") is not None or prop.get("max") is not None:
        return f"{prop.get('min', '')}-{prop.get('max', '')}{unit}"
    return None


def _build_compact_tds_context(materials: list[dict[str, Any]]) -> str:
    """Compact TDS digest keeping all real grades, metrics, compliance, and MISSING flags."""
    lines: list[str] = []
    for m in materials:
        mid = m.get("id", "")
        name = m.get("name", "")
        mtype = m.get("type", "")
        lines.append(f"[{mid}] {name} ({mtype})")
        for gr in m.get("grade_records") or []:
            if not isinstance(gr, dict):
                continue
            grade = gr.get("grade", "")
            mfr = gr.get("manufacturer", "")
            reg = gr.get("regulatory_compliance") or gr.get("compliance") or ""
            app_txt = (gr.get("application") or "")[:90]
            kv: list[str] = []
            props = gr.get("properties") or {}
            if isinstance(props, dict):
                for sub in props.values():
                    if isinstance(sub, dict):
                        for pk, pv in sub.items():
                            fmt = _format_prop(pv)
                            if fmt:
                                kv.append(f"{pk}:{fmt}")
            line = f"  * {grade} ({mfr})"
            if app_txt:
                line += f" | {app_txt}"
            if reg:
                line += f" | Reg:{reg}"
            if kv:
                line += " | " + ", ".join(kv)
            lines.append(line)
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
    valid_by_id = {str(m.get("id", "")).upper(): m for m in materials if m.get("id")}
    is_food_query = bool(
        re.search(r"食品|食物|餐具|餐盒|水壺|便當|容器|food|fda|eu\s*10/2011|contact", query, re.I)
    )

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

        if is_food_query and canonical_id.upper() == "RPP":
            status = "blocked"
            score = 0
            if "紅燈" not in rationale and "禁止" not in rationale:
                rationale = (
                    "【系統硬性法規攔截】Borealis Borcycle™ rPP 為工業級消費後再生料，"
                    "原廠 TDS 明確禁止用於食品、餐具與飲用水接觸。"
                )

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
            "法規紅燈攔截（rPP）：Borealis Borcycle™ 工業再生料未通過食品接觸認證，原廠禁止用於食品場景，已強制排除。",
        )

    safe_recs.sort(key=lambda r: (r["status"] == "blocked", -r["score"]))

    return {
        "interpreted_requirements": [str(x) for x in (llm_data.get("interpreted_requirements") or []) if x],
        "engineering_summary": str(llm_data.get("engineering_summary") or ""),
        "red_flags": red_flags,
        "recommendations": safe_recs,
    }


def _http_sync(
    url: str,
    api_key: str,
    body: dict[str, Any] | None = None,
    timeout: float = 12.0,
) -> tuple[int, str]:
    headers = {"x-goog-api-key": api_key}
    data_bytes = None
    method = "GET"
    if body is not None:
        headers["Content-Type"] = "application/json"
        data_bytes = json.dumps(body).encode("utf-8")
        method = "POST"

    req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()),
    )
    try:
        with opener.open(req, timeout=timeout) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", errors="replace")


def _discover_available_models(api_key: str, timeout: float = 4.0) -> list[str]:
    status, text = _http_sync(f"{API_BASE}/models", api_key, body=None, timeout=timeout)
    if status != 200:
        return []
    data = json.loads(text)
    found: list[str] = []
    for m in data.get("models") or []:
        methods = m.get("supportedGenerationMethods") or []
        raw_name = str(m.get("name") or "")
        short = raw_name.removeprefix("models/")
        lower = short.lower()
        if "generateContent" not in methods:
            continue
        if any(skip in lower for skip in ("image", "audio", "tts", "live", "embedding", "2.5", "2.0", "1.5")):
            continue
        if "flash" in lower or "pro" in lower or "gemma-3-27b" in lower:
            found.append(short)
    found.sort(reverse=True)
    return found


async def _call_single_model(
    model_id: str,
    api_key: str,
    system_instruction: str,
    user_prompt: str,
    query: str,
    materials: list[dict[str, Any]],
    timeout: float = 12.0,
) -> tuple[dict[str, Any] | None, str]:
    url = f"{API_BASE}/models/{model_id}:generateContent"
    lower = model_id.lower()
    is_gemma = "gemma" in lower
    is_lite = "lite" in lower

    if is_gemma:
        body: dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": f"{system_instruction}\n\n{user_prompt}"}]}],
            "generationConfig": {"temperature": 0.1, "maxOutputTokens": 1200},
        }
    else:
        gen_cfg: dict[str, Any] = {
            "temperature": 0.1,
            "maxOutputTokens": 1200,
            "responseMimeType": "application/json",
        }
        if not is_lite:
            gen_cfg["thinkingConfig"] = {"thinkingBudget": 0}
        body = {
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": gen_cfg,
        }

    try:
        status_code, resp_text = await asyncio.to_thread(_http_sync, url, api_key, body, timeout)

        # 若該模型不支援 thinkingConfig 或 responseMimeType 導致 400，移除選用參數後立即重試一次
        if status_code == 400 and not is_gemma:
            cfg = body.get("generationConfig")
            if isinstance(cfg, dict) and ("thinkingConfig" in cfg or "responseMimeType" in cfg):
                cfg.pop("thinkingConfig", None)
                status_code, resp_text = await asyncio.to_thread(_http_sync, url, api_key, body, timeout)

        if status_code != 200:
            return None, f"{model_id} HTTP {status_code}"

        data = json.loads(resp_text)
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
            }, ""
        return None, f"{model_id} empty-recommendations"
    except Exception as exc:
        return None, f"{model_id} {type(exc).__name__}"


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
    api_key = re.sub(r"[^\x21-\x7E]", "", os.getenv("GEMINI_API_KEY", "")).strip('"').strip("'")

    if not api_key or len(api_key) < 15:
        return {
            "engine": "fallback",
            "reason": "尚未在伺服器環境變數設定 GEMINI_API_KEY，已自動切換為本地真實 TDS 引擎。",
        }

    tds_context = _build_compact_tds_context(materials)
    system_instruction = (
        "You are a senior polymer materials engineer for Material Intelligence.\n"
        "ZERO-HALLUCINATION RULES:\n"
        "1. ONLY use materials and commercial grades listed in the OEM TDS DATABASE.\n"
        "2. NEVER estimate any property marked MISSING; note it in missing_warnings if relevant.\n"
        "3. Infer implicit requirements (e.g. dishwasher -> heat/hydrolysis/FDA; drop-resistant -> notched impact; electronics -> UL94 V-0).\n"
        "4. If food/beverage/tableware contact is implied, ALWAYS mark rPP as status='blocked', score=0, and warn in red_flags.\n"
        "5. Reply in Traditional Chinese (繁體中文) if query has Chinese, else English. Keep rationale concise (1-2 sentences).\n"
        "6. Output STRICT JSON:\n"
        '{"interpreted_requirements":["string"],"engineering_summary":"2 sentences","red_flags":["string"],'
        '"recommendations":[{"material_id":"exact id","material_name":"name","grade":"exact grade",'
        '"score":85,"status":"recommended or blocked","key_specs":"real TDS values","rationale":"concise reason","missing_warnings":[]}]}\n'
        "Return top 4 recommended and up to 2 blocked materials."
    )
    user_prompt = f"OEM TDS DATABASE:\n{tds_context}\n\nUSER REQUEST:\n{query}"

    primary_model = os.getenv("GEMINI_MODEL", "").strip() or DEFAULT_MODELS[0]
    errors_summary: list[str] = []

    # 1. 優先嘗試主力旗艦模型（gemini-3.8-flash）
    result, err = await _call_single_model(
        primary_model, api_key, system_instruction, user_prompt, query, materials, timeout=11.0
    )
    if result is not None:
        return result
    errors_summary.append(err)

    # 2. 若主力模型暫時 503 高負載，立即探索可用模型並跨不同容量池（Lite / Pro / 備援 Flash）並行競速
    discovered = await asyncio.to_thread(_discover_available_models, api_key, 4.0)
    pool_candidates = [m for m in (DEFAULT_MODELS + discovered) if m != primary_model]

    hedge_models: list[str] = []
    for predicate in (
        lambda m: "lite" in m.lower() and "omni" not in m.lower(),
        lambda m: "pro" in m.lower(),
        lambda m: "flash" in m.lower() and "lite" not in m.lower() and "omni" not in m.lower(),
        lambda m: "gemma-3-27b" in m.lower() or "lite" in m.lower(),
    ):
        for cand in pool_candidates:
            if cand not in hedge_models and predicate(cand):
                hedge_models.append(cand)
                break

    if hedge_models:
        tasks = [
            asyncio.create_task(
                _call_single_model(m_id, api_key, system_instruction, user_prompt, query, materials, timeout=14.0)
            )
            for m_id in hedge_models
        ]
        try:
            for finished in asyncio.as_completed(tasks):
                res, h_err = await finished
                if res is not None:
                    for t in tasks:
                        if not t.done():
                            t.cancel()
                    return res
                errors_summary.append(h_err)
        finally:
            for t in tasks:
                if not t.done():
                    t.cancel()

    detail = " / ".join(errors_summary) if errors_summary else "upstream unavailable"
    return {
        "engine": "fallback",
        "reason": f"AI 模型暫時高負載（{detail}），已自動切換為本地真實 TDS 引擎。",
    }