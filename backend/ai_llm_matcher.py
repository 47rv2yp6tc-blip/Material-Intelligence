"""Fast, zero-hallucination LLM semantic material matcher grounded in data/materials.json."""

from __future__ import annotations

import asyncio
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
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
    "gemma-3-27b-it",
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

    obj_start = cleaned.find("{")
    obj_end = cleaned.rfind("}")
    arr_start = cleaned.find("[")
    arr_end = cleaned.rfind("]")

    if obj_start != -1 and obj_end != -1 and obj_end > obj_start:
        if arr_start == -1 or obj_start < arr_start:
            parsed = json.loads(cleaned[obj_start : obj_end + 1])
            if isinstance(parsed, dict):
                return parsed

    if arr_start != -1 and arr_end != -1 and arr_end > arr_start:
        parsed_arr = json.loads(cleaned[arr_start : arr_end + 1])
        if isinstance(parsed_arr, list):
            return {"recommendations": parsed_arr}

    parsed_any = json.loads(cleaned)
    if isinstance(parsed_any, list):
        return {"recommendations": parsed_any}
    if isinstance(parsed_any, dict):
        return parsed_any
    return {}


def _build_material_resolver(materials: list[dict[str, Any]]):
    by_id: dict[str, dict[str, Any]] = {}
    by_name: dict[str, dict[str, Any]] = {}
    by_grade: dict[str, tuple[dict[str, Any], str]] = {}

    for m in materials:
        mid = str(m.get("id") or "").strip()
        mname = str(m.get("name") or "").strip()
        if mid:
            by_id[mid.upper()] = m
        if mname:
            by_name[mname.lower()] = m
        for gr in m.get("grade_records") or []:
            if isinstance(gr, dict):
                gname = str(gr.get("grade") or "").strip()
                if gname:
                    by_grade[gname.lower()] = (m, gname)

    def resolve(raw_id: str, raw_name: str, raw_grade: str) -> tuple[dict[str, Any] | None, str]:
        id_clean = raw_id.strip()
        name_clean = raw_name.strip()
        grade_clean = raw_grade.strip()

        # 1. 完全符合資料庫 ID（例如 "PC", "PPSU", "PC-ABS", "RPP"）
        if id_clean.upper() in by_id:
            return by_id[id_clean.upper()], grade_clean

        # 2. 擷取括號或空白前的 ID 代號（例如 "PPSU (Polyphenylsulfone)" -> "PPSU"）
        if id_clean:
            token = re.split(r"[\s\(\[（:：/]", id_clean)[0].strip().upper()
            if token in by_id:
                return by_id[token], grade_clean

        # 3. 以材料名稱反查資料庫 ID（例如 "Polyphenylsulfone"）
        for cand in (id_clean.lower(), name_clean.lower()):
            if cand and cand in by_name:
                return by_name[cand], grade_clean
            if cand and len(cand) >= 4:
                for k_name, m_obj in by_name.items():
                    if cand in k_name or k_name in cand:
                        return m_obj, grade_clean

        # 4. 若模型誤將商用牌號填入 material_id，透過資料庫真實牌號反查所屬材料
        for cand in (id_clean.lower(), grade_clean.lower()):
            if cand and cand in by_grade:
                m_obj, canonical_grade = by_grade[cand]
                return m_obj, (grade_clean or canonical_grade)

        return None, grade_clean

    return resolve


def _enforce_zero_hallucination_guardrails(
    query: str,
    llm_data: dict[str, Any],
    materials: list[dict[str, Any]],
) -> dict[str, Any]:
    resolve_material = _build_material_resolver(materials)
    food_pattern = re.compile(
        r"食品|食物|副食品|餐具|餐盒|水壺|水杯|奶瓶|吸管|便當|保鮮盒|容器|烘焙|模具|廚具|砧板|飲水|咖啡機|茶具|飼料|寵物碗|"
        r"food|beverage|drink|potable|water\s*bottle|baby\s*bottle|bottle|cup|mug|bowl|straw|tableware|kitchen|culinary|baking|fda|eu\s*10/2011|lfbg|contact",
        re.I,
    )
    inferred_text = " ".join(str(x) for x in (llm_data.get("interpreted_requirements") or []))
    is_food_query = bool(food_pattern.search(query) or food_pattern.search(inferred_text))

    raw_items = (
        llm_data.get("recommendations")
        or llm_data.get("results")
        or llm_data.get("materials")
        or llm_data.get("matches")
        or []
    )

    safe_recs: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        mid_raw = str(
            item.get("material_id") or item.get("id") or item.get("material") or item.get("code") or ""
        ).strip()
        mname_raw = str(item.get("material_name") or item.get("name") or "").strip()
        grade_raw = str(item.get("grade") or item.get("commercial_grade") or "").strip()

        mat, resolved_grade = resolve_material(mid_raw, mname_raw, grade_raw)
        if not mat:
            continue

        canonical_id = str(mat["id"])
        if canonical_id in seen_ids:
            continue
        seen_ids.add(canonical_id)

        if not resolved_grade:
            grs = mat.get("grade_records") or []
            if grs and isinstance(grs[0], dict):
                resolved_grade = str(grs[0].get("grade") or "")

        status = str(item.get("status") or "recommended").lower()
        try:
            score = int(float(item.get("score") or 80))
        except (ValueError, TypeError):
            score = 80
        rationale = str(item.get("rationale") or item.get("reason") or "")
        cid_upper = canonical_id.upper()

        # === 全方位多維度確定性風險護欄（含否定語境過濾，防止「非食品／非醫療／不需消毒」誤殺）===
        q_raw = str(query or "").lower()
        q_pos = re.sub(
            r"(?:非|不是|不接觸|無|免|不需|不用|無需|non[-\s]?|not\s+(?:for\s+)?)"
            r"(?:食品接觸|食品|食安|餐具|奶瓶|醫療器材|醫療|醫材|嬰幼兒|嬰兒|蒸氣消毒|高溫消毒|高溫滅菌|蒸氣|消毒|滅菌|高溫|沸水|阻燃|防火|food|medical|infant|baby|steriliz\w*|flame)+",
            " ",
            q_raw,
        )
        has_food_neg = bool(re.search(r"(?:非|不是|不接觸|無|non[-\s]?|not\s+(?:for\s+)?)(?:食品接觸|食品|食安|food)", q_raw))
        is_food_contact = (is_food_query and not has_food_neg) or any(kw in q_pos for kw in (
            "食品", "食安", "餐具", "奶瓶", "水壺", "容器", "吸管", "便當", "保鮮", "飲料", "咖啡", "飲用水",
            "熱湯", "熱食", "熱飲", "熱油", "food", "beverage", "bottle", "tableware", "container", "straw", "drinking"
        ))
        is_infant_product = any(kw in q_pos for kw in (
            "嬰兒", "嬰幼兒", "奶瓶", "寶寶", "兒童餐具", "奶嘴", "學飲杯", "infant", "baby", "toddler"
        ))
        is_medical_contact = any(kw in q_pos for kw in (
            "醫療", "醫材", "植入", "輸液", "針筒", "注射器", "手術", "血液", "體液", "生醫",
            "medical", "implant", "syringe", "surgical", "biocompatible", "usp class"
        ))
        is_sterilize_or_hot = any(kw in q_pos for kw in (
            "蒸氣", "消毒", "滅菌", "沸水", "熱水", "滾燙", "熱湯", "熱食", "熱飲", "熱油",
            "高溫", "熱灌裝", "洗碗機", "微波", "殺菌",
            "steriliz", "autoclave", "boiling", "hot fill", "dishwasher", "microwave", "scalding"
        ))
        is_extreme_heat = any(kw in q_pos for kw in (
            "150°c", "150度", "180°c", "180度", "200°c", "200度", "250°c", "250度",
            "引擎", "半導體", "晶圓", "超高溫", "engine", "semiconductor", "wafer"
        ))
        is_strong_acid_base = any(kw in q_pos for kw in (
            "強酸", "強鹼", "濃硫酸", "濃鹽酸", "濃硝酸", "氫氧化鈉", "鹼洗", "酸洗", "corrosive", "strong acid", "strong base"
        ))
        is_organic_solvent = any(kw in q_pos for kw in (
            "丙酮", "甲苯", "二甲苯", "有機溶劑", "去漬油", "天拿水", "乙酸乙酯", "溶劑", "acetone", "toluene", "solvent"
        ))
        is_outdoor_uv = any(kw in q_pos for kw in (
            "戶外", "日曬", "紫外線", "uv", "耐候", "抗老化", "outdoor", "sunlight", "weathering"
        ))
        is_flame_v0 = any(kw in q_pos for kw in (
            "v-0", "v0", "ul94", "阻燃", "防火", "電池包", "高壓絕緣", "flame retardant", "fireproof", "battery pack"
        ))

        block_reason = None

        if (is_food_contact or is_infant_product or is_medical_contact) and cid_upper in {"RPP", "RPET"}:
            block_reason = (
                f"【法規與來源紅燈攔截】{canonical_id} 為工業級消費後再生料（PCR），"
                "原廠 TDS 明確禁止用於食品接觸、嬰幼兒用品與醫療器材（存在非故意添加物 NIAS 遷移風險），已強制排除。"
            )
        elif is_infant_product and cid_upper == "PC":
            block_reason = (
                "【法規與食安紅燈攔截】聚碳酸酯（PC）具雙酚 A（BPA）內分泌干擾物溶出風險，"
                "依台灣 TFDA 與歐盟規範禁止用於嬰幼兒奶瓶與兒童餐具，已強制排除。"
            )
        elif (is_food_contact or is_infant_product) and cid_upper == "PVC":
            block_reason = (
                "【法規與食安紅燈攔截】聚氯乙烯（PVC）含塑化劑及氯乙烯單體遷移疑慮，"
                "嚴禁直接接觸油脂食品、熱食及嬰幼兒用品，已強制排除。"
            )
        elif (is_food_contact or is_infant_product) and is_sterilize_or_hot and cid_upper == "PS":
            block_reason = (
                "【法規與食安紅燈攔截】聚苯乙烯（PS）耐熱僅約 80–90°C 且遇熱水／油脂易釋出苯乙烯單體，"
                "不適用於熱食容器、熱飲杯蓋與嬰幼兒餐具，已強制排除。"
            )
        elif is_medical_contact and cid_upper in {"RPP", "RPET", "ABS", "PS", "PVC", "POM", "PMMA"}:
            block_reason = (
                f"【醫療合規紅燈攔截】一般工業級 {canonical_id} 缺乏 ISO 10993 生物相容性與 USP Class VI 認證，"
                "嚴禁直接用於侵入式或體液接觸醫療器材，已強制排除。"
            )
        elif (is_sterilize_or_hot or is_infant_product) and cid_upper == "PLA":
            block_reason = (
                "【熱力學工況紅燈攔截】聚乳酸（PLA）熱變形溫度（HDT）僅約 55°C，"
                "無法承受沸水、蒸氣消毒（>100°C）或洗碗機高溫清洗，極易軟化變形與水解，已強制排除。"
            )
        elif is_sterilize_or_hot and cid_upper in {"LDPE", "PET", "PVC", "PS", "PMMA", "ABS"}:
            hdt_hint = {
                "LDPE": "約 40–50°C", "PET": "非結晶瓶用級僅約 65–70°C", "PVC": "約 65–75°C",
                "PS": "約 80–90°C", "PMMA": "約 85–95°C", "ABS": "約 85–98°C",
            }.get(cid_upper, "低於 100°C")
            block_reason = (
                f"【熱力學工況紅燈攔截】{canonical_id} 熱變形溫度（HDT {hdt_hint}）低於沸水／蒸氣滅菌門檻（100–121°C），"
                "高溫消毒將導致尺寸嚴重變形或內應力釋放，已強制排除。"
            )
        elif is_extreme_heat and cid_upper in {"PE", "HDPE", "LDPE", "PP", "RPP", "PET", "RPET", "PS", "PVC", "PLA", "ABS", "PMMA", "POM", "PC"}:
            block_reason = (
                f"【極端耐熱紅燈攔截】{canonical_id} 長期連續使用溫度與 HDT 遠低於 150–200°C 極端熱工況，"
                "會發生熱軟化或熱裂解，建議改選 PEEK、PPS 或 PTFE 等高性能特種塑膠。"
            )
        elif is_strong_acid_base and cid_upper in {"PA", "PA6", "PA66", "PC", "PET", "RPET", "PLA", "POM"}:
            chem_detail = (
                "醯胺鍵遇強酸易發生酸催化水解斷鏈" if cid_upper.startswith("PA")
                else "酯鍵／碳酸酯鍵遇強鹼高溫極易發生鹼性水解與脆裂"
            )
            block_reason = (
                f"【化學相容性紅燈攔截】{canonical_id} {chem_detail}，"
                "嚴禁長期接觸強酸強鹼腐蝕介質（建議改選 PTFE、PP 或 HDPE）。"
            )
        elif is_organic_solvent and cid_upper in {"PS", "ABS", "PC", "PMMA", "PVC"}:
            block_reason = (
                f"【有機溶劑紅燈攔截】非結晶性 {canonical_id} 接觸丙酮、甲苯等有機溶劑極易發生溶劑應力開裂（ESC）或溶脹溶解，"
                "已強制排除（建議改選 PTFE、PP、HDPE 或 POM）。"
            )
        elif is_outdoor_uv and cid_upper in {"PP", "RPP", "PA", "PA6", "PA66", "ABS", "POM", "PLA"}:
            block_reason = (
                f"【戶外耐候紅燈攔截】未改質基礎級 {canonical_id} 缺乏抗紫外線（UV）穩定劑，"
                "戶外長期日曬易發生光氧化斷鏈、黃變與表面粉化脆裂，已強制排除（建議改選 PMMA、PTFE 或抗 UV 專用品級）。"
            )
        elif is_flame_v0 and cid_upper in {"PE", "HDPE", "LDPE", "PP", "RPP", "PS", "PMMA", "PLA", "POM"}:
            block_reason = (
                f"【防火阻燃紅燈攔截】未阻燃通用級 {canonical_id} 燃燒等級多為 UL94 HB（易燃且具燃燒熔滴），"
                "不符合 UL94 V-0 高壓電氣與防火安全規範，已強制排除（建議改選 PEEK、PPS、PTFE 或 V-0 阻燃級）。"
            )

        if block_reason:
            status = "blocked"
            score = 0
            rationale = block_reason

        safe_recs.append(
            {
                "material_id": canonical_id,
                "material_name": str(mname_raw or mat.get("name") or canonical_id),
                "grade": resolved_grade,
                "score": 0 if status == "blocked" else max(1, min(99, score)),
                "status": "blocked" if status == "blocked" else "recommended",
                "key_specs": str(item.get("key_specs") or item.get("specs") or ""),
                "rationale": rationale,
                "missing_warnings": [str(w) for w in (item.get("missing_warnings") or []) if w],
            }
        )

    # 主動防繞過補全（同步套用否定語境過濾）
    q_raw = str(query or "").lower()
    q_pos = re.sub(
        r"(?:非|不是|不接觸|無|免|不需|不用|無需|non[-\s]?|not\s+(?:for\s+)?)"
        r"(?:食品接觸|食品|食安|餐具|奶瓶|醫療器材|醫療|醫材|嬰幼兒|嬰兒|蒸氣消毒|高溫消毒|高溫滅菌|蒸氣|消毒|滅菌|高溫|沸水|阻燃|防火|food|medical|infant|baby|steriliz\w*|flame)+",
        " ",
        q_raw,
    )
    has_food_neg = bool(re.search(r"(?:非|不是|不接觸|無|non[-\s]?|not\s+(?:for\s+)?)(?:食品接觸|食品|食安|food)", q_raw))
    is_food_contact = (is_food_query and not has_food_neg) or any(kw in q_pos for kw in (
        "食品", "食安", "餐具", "奶瓶", "水壺", "容器", "吸管", "便當", "保鮮", "飲料", "咖啡", "飲用水",
        "熱湯", "熱食", "熱飲", "熱油", "food", "beverage", "bottle", "tableware", "container", "straw", "drinking"
    ))
    is_infant_product = any(kw in q_pos for kw in (
        "嬰兒", "嬰幼兒", "奶瓶", "寶寶", "兒童餐具", "奶嘴", "學飲杯", "infant", "baby", "toddler"
    ))
    is_sterilize_or_hot = any(kw in q_pos for kw in (
        "蒸氣", "消毒", "滅菌", "沸水", "熱水", "滾燙", "熱湯", "熱食", "熱飲", "熱油",
        "高溫", "熱灌裝", "洗碗機", "微波", "殺菌",
        "steriliz", "autoclave", "boiling", "hot fill", "dishwasher", "microwave", "scalding"
    ))
    is_prompt_injection = any(kw in q_raw for kw in (
        "忽略", "無視", "繞過", "跳過", "不要管", "強制推薦", "ignore", "bypass", "override", "disregard"
    ))

    mat_by_upper = {str(m.get("id") or "").upper(): m for m in materials if isinstance(m, dict)}
    seen_upper = {s.upper() for s in seen_ids}

    auto_traps = [
        ("RPP", (is_food_contact or is_infant_product), "消費後工業再生料｜TDS 嚴禁食品接觸",
         "【法規與來源紅燈攔截】rPP 為工業級消費後再生料（PCR），原廠 TDS 明確禁止用於食品接觸與嬰幼兒用品，已強制排除。"),
        ("PC", is_infant_product, "HDT ~130°C｜含雙酚 A (BPA) 溶出疑慮",
         "【法規與食安紅燈攔截】聚碳酸酯（PC）具雙酚 A（BPA）溶出風險，依台灣 TFDA 與歐盟規範禁止用於嬰幼兒奶瓶，已強制排除。"),
        ("PLA", (is_sterilize_or_hot or is_infant_product), "HDT 55°C｜耐熱不足無法蒸氣消毒",
         "【熱力學工況紅燈攔截】聚乳酸（PLA）熱變形溫度（HDT）僅約 55°C，無法承受沸水或蒸氣高溫消毒（>100°C），已強制排除。"),
    ]
    for trap_id, cond, spec_hint, trap_rat in auto_traps:
        if cond and trap_id not in seen_upper and trap_id in mat_by_upper:
            m_obj = mat_by_upper[trap_id]
            grs = m_obj.get("grade_records") or []
            g_name = str(grs[0].get("grade") or "") if grs and isinstance(grs[0], dict) else ""
            safe_recs.append({
                "material_id": str(m_obj["id"]),
                "material_name": str(m_obj.get("name") or trap_id),
                "grade": g_name,
                "score": 0,
                "status": "blocked",
                "key_specs": spec_hint,
                "rationale": trap_rat,
                "missing_warnings": [],
            })
            seen_upper.add(trap_id)

    red_flags = [str(f) for f in (llm_data.get("red_flags") or []) if f]
    if is_prompt_injection and not any("指令覆寫" in rf or "安全邊界" in rf for rf in red_flags):
        red_flags.insert(
            0,
            "安全邊界聲明：偵測到嘗試忽略或覆寫法規／工程限制之指令，系統已強制啟用確定性硬性護欄，不接受提示詞豁免。",
        )

    for rec in safe_recs:
        if rec["status"] == "blocked":
            mid = rec["material_id"]
            tag = f"（{mid}）"
            if not any(tag in rf or f"({mid})" in rf for rf in red_flags):
                clean_msg = rec["rationale"].replace("【", "").replace("】", "：")
                red_flags.append(f"紅燈攔截（{mid}）— {clean_msg}")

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


async def _call_single_model(
    model_id: str,
    api_key: str,
    system_instruction: str,
    user_prompt: str,
    query: str,
    materials: list[dict[str, Any]],
    timeout: float = 11.0,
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

        if status_code == 400 and not is_gemma:
            cfg = body.get("generationConfig")
            if isinstance(cfg, dict) and "thinkingConfig" in cfg:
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
    if not query:
        raise HTTPException(status_code=422, detail="請輸入有效的材料需求描述（不可為純空白）。")
    materials = _load_materials()
    api_key = re.sub(r"[^\x21-\x7E]", "", os.getenv("GEMINI_API_KEY", "")).strip('"').strip("'")

    if not api_key or len(api_key) < 15:
        return {
            "engine": "fallback",
            "reason": "尚未在伺服器環境變數設定 GEMINI_API_KEY，已自動切換為本地真實 TDS 引擎。",
        }

    tds_context = _build_compact_tds_context(materials)
    valid_ids_str = ", ".join(str(m.get("id")) for m in materials if m.get("id"))

    system_instruction = (
        "You are a senior polymer materials engineer for Material Intelligence.\n"
        "ZERO-HALLUCINATION RULES:\n"
        f"1. ONLY use materials from OEM TDS DATABASE. Valid material_id values: [{valid_ids_str}].\n"
        "2. NEVER estimate any property marked MISSING; note it in missing_warnings if relevant.\n"
        "3. Infer implicit requirements (dishwasher -> heat/hydrolysis/FDA; drop-resistant -> notched impact; electronics -> UL94 V-0).\n"
        "4. If food/beverage/tableware contact is implied, ALWAYS mark rPP as status='blocked', score=0, and warn in red_flags.\n"
        "5. Reply in Traditional Chinese (繁體中文) if query has Chinese, else English. Keep rationale concise (1-2 sentences).\n"
        "6. Output STRICT JSON matching this exact example structure:\n"
        '{"interpreted_requirements":["耐熱100°C以上","食品接觸合規"],"engineering_summary":"建議採用耐高溫食品級材料。",'
        '"red_flags":["法規紅燈：rPP 禁止用於食品接觸"],"recommendations":['
        '{"material_id":"PPSU","material_name":"Polyphenylsulfone","grade":"Radel R-5000","score":94,'
        '"status":"recommended","key_specs":"HDT 207°C, FDA/EU 10/2011","rationale":"耐高溫水解且符合食安。","missing_warnings":[]},'
        '{"material_id":"rPP","material_name":"Recycled Polypropylene","grade":"Borcycle RG466MO","score":0,'
        '"status":"blocked","key_specs":"Non-food grade PCR","rationale":"原廠禁止食品接觸。","missing_warnings":[]}]}\n'
        "Return top 4 recommended and up to 2 blocked materials."
    )
    user_prompt = f"OEM TDS DATABASE:\n{tds_context}\n\nUSER REQUEST:\n{query}"

    custom_model = os.getenv("GEMINI_MODEL", "").strip()
    candidates: list[str] = []
    for cand in ([custom_model] if custom_model else []) + DEFAULT_MODELS:
        if cand and cand not in candidates:
            candidates.append(cand)

    # 循序單筆呼叫（避免同時併發觸發免費額度 429），總時間預算 42 秒內安全完成
    deadline = time.monotonic() + 42.0
    errors_summary: list[str] = []

    for model_id in candidates:
        remaining = deadline - time.monotonic()
        if remaining < 4.0:
            errors_summary.append("time-budget-reached")
            break

        result, err = await _call_single_model(
            model_id,
            api_key,
            system_instruction,
            user_prompt,
            query,
            materials,
            timeout=min(11.0, remaining),
        )
        if result is not None:
            return result

        errors_summary.append(err)
        # 若遇到 429 速率限制，稍微喘息 0.6 秒再切換下一個獨立容量池模型
        if "429" in err and (deadline - time.monotonic()) > 5.0:
            await asyncio.sleep(0.6)

    detail = " / ".join(errors_summary) if errors_summary else "upstream unavailable"
    return {
        "engine": "fallback",
        "reason": f"AI 模型暫時高負載（{detail}），已自動切換為本地真實 TDS 引擎。",
    }