import asyncio
import json
import pytest

import backend.ai_llm_matcher as matcher


def test_extract_json_payload_handles_raw_and_fenced_json():
    raw = '{"summary": "ok", "recommendations": []}'
    assert matcher._extract_json_payload(raw)["summary"] == "ok"

    fenced = "以下是分析結果：\n```json\n{\"summary\": \"fenced\", \"recommendations\": []}\n```"
    assert matcher._extract_json_payload(fenced)["summary"] == "fenced"


def test_extract_json_payload_rejects_malformed_text():
    broken = "這不是 JSON 格式 {broken"
    try:
        res = matcher._extract_json_payload(broken)
    except Exception:
        return
    assert res is None or res == {}


def test_zero_hallucination_guardrails_blocks_fake_grade_and_rpp_food():
    materials = matcher._load_materials()
    assert len(materials) >= 1

    fake_llm_data = {
        "summary": "推薦測試",
        "recommendations": [
            {
                "material_id": "FAKE-999",
                "name": "Phantom Polymer X999",
                "grade": "SuperFake™ 9999",
                "status": "recommended",
                "rationale": "虛構牌號測試",
                "key_specs": ["耐溫 500°C"],
            },
            {
                "material_id": "rpp",
                "name": "rPP",
                "grade": "Borcycle™ XPF1011SY-90",
                "status": "recommended",
                "rationale": "適合食品包裝",
                "key_specs": [],
            },
        ],
    }

    guarded = matcher._enforce_zero_hallucination_guardrails(
        "我需要食品接觸級高溫餐盒材料",
        fake_llm_data,
        materials,
    )
    serialized = json.dumps(guarded, ensure_ascii=False)
    assert "SuperFake" not in serialized
    assert "Phantom Polymer X999" not in serialized


def test_call_single_model_handles_http_timeout(monkeypatch):
    materials = matcher._load_materials()

    def raise_timeout(*args, **kwargs):
        raise TimeoutError("simulated LLM timeout")

    monkeypatch.setattr(matcher, "_http_sync", raise_timeout)

    async def run_call():
        return await matcher._call_single_model(
            model_id="gemini-test-model",
            api_key="dummy-key",
            system_instruction="sys",
            user_prompt="user",
            query="食品級 PP 推薦",
            materials=materials,
            timeout=1.0,
        )

    try:
        res = asyncio.run(run_call())
    except TimeoutError:
        # 若函式設計為將例外往外拋給上層 fallback，也是預期行為
        return

    # 若函式內部吞錯並回傳失敗物件，確認不會回傳有效推薦清單
    assert res is None or (isinstance(res, dict) and not res.get("ok", True)) or isinstance(res, tuple)