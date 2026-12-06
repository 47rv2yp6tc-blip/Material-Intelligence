from unittest.mock import patch

import backend.ai_llm_matcher as matcher


def _sample_materials() -> list[dict]:
    return [
        {
            "id": "PEEK",
            "name": "Polyether Ether Ketone",
            "grade_records": [{"grade": "PEEK 450G", "properties": {}}],
        },
        {
            "id": "PBT",
            "name": "Polybutylene Terephthalate",
            "grade_records": [{"grade": "Pocan B 3235", "properties": {}}],
        },
        {
            "id": "RPP",
            "name": "Recycled Polypropylene",
            "grade_records": [{"grade": "Borcycle XPF1011SY-90", "properties": {}}],
        },
    ]


def test_non_food_rpp_blocked_uses_engineering_boundary_not_regulatory_ban():
    fake_llm_payload = {
        "interpreted_requirements": ["低吸濕性", "高絕緣性"],
        "engineering_summary": "建議採用工程塑膠如 PEEK 或 PBT 等無定形或半結晶材料，具備良好絕緣與低吸濕。",
        "red_flags": [],
        "recommendations": [
            {
                "material_id": "PEEK",
                "material_name": "Polyether Ether Ketone",
                "grade": "PEEK 450G",
                "score": 95,
                "status": "recommended",
                "key_specs": "吸水率 0.45%, 熔點 343°C",
                "rationale": "低吸濕與高絕緣表現優異。",
                "missing_warnings": [],
            },
            {
                "material_id": "RPP",
                "material_name": "Recycled Polypropylene",
                "grade": "Borcycle XPF1011SY-90",
                "score": 0,
                "status": "blocked",
                "key_specs": "PCR Content: 97%",
                "rationale": "回收料批次物性不穩定，不符合高絕緣與精密低吸濕工況。",
                "missing_warnings": [],
            },
        ],
    }

    with (
        patch.object(matcher, "_load_materials", return_value=_sample_materials()),
        patch.object(matcher, "_build_compact_tds_context", return_value="MOCK_TDS"),
        patch.dict("os.environ", {"GEMINI_API_KEY": "AIzaSyTestKey1234567890"}),
        patch.object(matcher, "_call_gemini_with_fallback", return_value=(fake_llm_payload, "gemini-test", [])),
    ):
        # Use asyncio.run via TestClient or direct coroutine call
        import asyncio
        result = asyncio.run(matcher.ai_match_materials(matcher.AIMatchRequest(query="低吸濕性與高絕緣性電子零件")))

    assert "無定形或半結晶" not in result["engineering_summary"]
    assert "半結晶工程塑膠（依牌號與工況而定）" in result["engineering_summary"]

    rpp_rec = next(r for r in result["recommendations"] if r["material_id"] == "RPP")
    assert rpp_rec["status"] == "blocked"
    assert rpp_rec["score"] == 0
    assert "工況與物性邊界排除" in rpp_rec["rationale"]
    assert "法規禁用" not in rpp_rec["rationale"]

    rpp_flags = [rf for rf in result["red_flags"] if "RPP" in rf]
    assert rpp_flags
    assert all("工況邊界排除" in rf and "紅燈攔截" not in rf for rf in rpp_flags)


def test_food_contact_rpp_blocked_keeps_regulatory_guardrail():
    fake_llm_payload = {
        "interpreted_requirements": ["食品接觸合規"],
        "engineering_summary": "食品容器需符合法規安全。",
        "red_flags": [],
        "recommendations": [
            {
                "material_id": "PEEK",
                "material_name": "Polyether Ether Ketone",
                "grade": "PEEK 450G",
                "score": 90,
                "status": "recommended",
                "key_specs": "低吸濕",
                "rationale": "耐熱穩定。",
                "missing_warnings": [],
            },
        ],
    }

    with (
        patch.object(matcher, "_load_materials", return_value=_sample_materials()),
        patch.object(matcher, "_build_compact_tds_context", return_value="MOCK_TDS"),
        patch.dict("os.environ", {"GEMINI_API_KEY": "AIzaSyTestKey1234567890"}),
        patch.object(matcher, "_call_gemini_with_fallback", return_value=(fake_llm_payload, "gemini-test", [])),
    ):
        import asyncio
        result = asyncio.run(matcher.ai_match_materials(matcher.AIMatchRequest(query="食品接觸飲料杯")))

    rpp_rec = next(r for r in result["recommendations"] if r["material_id"] == "RPP")
    assert rpp_rec["status"] == "blocked"
    assert "法規與來源紅燈攔截" in rpp_rec["rationale"]
    assert any("紅燈攔截" in rf and "RPP" in rf for rf in result["red_flags"])
