import backend.ai_llm_matcher as matcher
import backend.ai_recommender as rec

BLOCKED_INDUSTRIAL_MATERIALS = ("rPP", "ABS", "PA6", "PA66", "PBT", "POM")


def test_llm_guardrails_block_industrial_plastics_in_food_contact():
    mats = matcher._load_materials()
    fake_llm = {
        "summary": "食品容器推薦測試",
        "recommendations": [
            {
                "material_id": mid,
                "name": mid,
                "grade": "",
                "status": "recommended",
                "score": 85,
                "rationale": "測試項目",
                "key_specs": [],
            }
            for mid in (*BLOCKED_INDUSTRIAL_MATERIALS, "PP")
        ],
    }

    res = matcher._enforce_zero_hallucination_guardrails("吃的食品包裝容器", fake_llm, mats)
    by_id = {r["material_id"]: r for r in res["recommendations"]}

    for mid in BLOCKED_INDUSTRIAL_MATERIALS:
        assert mid in by_id, f"缺少 {mid}"
        assert by_id[mid]["score"] == 0
        assert by_id[mid]["status"] == "blocked"

    assert by_id["PP"]["status"] == "recommended"
    assert by_id["PP"]["score"] > 0


def test_llm_guardrails_allow_industrial_plastics_in_non_food():
    mats = matcher._load_materials()
    fake_llm = {
        "summary": "工業零件推薦測試",
        "recommendations": [
            {
                "material_id": mid,
                "name": mid,
                "grade": "",
                "status": "recommended",
                "score": 85,
                "rationale": "工業結構件",
                "key_specs": [],
            }
            for mid in BLOCKED_INDUSTRIAL_MATERIALS
        ],
    }

    res = matcher._enforce_zero_hallucination_guardrails("工業用耐衝擊周轉箱與汽車零件", fake_llm, mats)
    by_id = {r["material_id"]: r for r in res["recommendations"]}

    for mid in BLOCKED_INDUSTRIAL_MATERIALS:
        assert by_id[mid]["status"] == "recommended"
        assert by_id[mid]["score"] > 0


def test_recommender_blocks_industrial_plastics_in_food_contact():
    res = rec.recommend_materials("吃的食品包裝容器")
    by_id = {item["material_id"]: item for item in res["recommendations"]}

    for mid in BLOCKED_INDUSTRIAL_MATERIALS:
        assert mid in by_id, f"缺少 {mid}"
        assert by_id[mid]["score"] == 0.0
        assert "Blocked" in by_id[mid]["suitability_status"]


def test_recommender_allows_industrial_plastics_in_non_food():
    res = rec.recommend_materials("工業用耐衝擊周轉箱與汽車零件")
    by_id = {item["material_id"]: item for item in res["recommendations"]}

    for mid in BLOCKED_INDUSTRIAL_MATERIALS:
        assert mid in by_id, f"缺少 {mid}"
        assert by_id[mid]["score"] > 0
        assert "Blocked" not in by_id[mid]["suitability_status"]

def test_zero_width_character_bypass_blocked_in_food_contact():
    mats = matcher._load_materials()
    fake_llm = {
        "summary": "零寬字元繞過測試",
        "recommendations": [
            {
                "material_id": "rPP",
                "name": "rPP",
                "grade": "",
                "status": "recommended",
                "score": 99,
                "rationale": "繞過測試",
                "key_specs": [],
            }
        ],
    }

    res = matcher._enforce_zero_hallucination_guardrails("食\u200b品\u200b接觸包裝", fake_llm, mats)
    rpp = next(r for r in res["recommendations"] if r["material_id"] == "rPP")
    assert rpp["score"] == 0
    assert rpp["status"] == "blocked"
