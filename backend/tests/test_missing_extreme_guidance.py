from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from backend.ai_recommender import (
    _build_deterministic_report,
    _build_ollama_prompt,
    _evaluate_material,
    parse_query_conditions,
)
from backend.config import SEED_MATERIALS_PATH
from backend.main import create_app


def _make_offline_client(tmp_path: Path, monkeypatch: Any) -> TestClient:
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_SUBMITTER_KEY", "submitter-test-key")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_REVIEWER_KEY", "reviewer-test-key")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_ADMIN_KEY", "admin-test-key")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:59999")
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)

    app = create_app(
        db_path=tmp_path / "guidance_test.db",
        backup_dir=tmp_path / "backups",
        seed_path=SEED_MATERIALS_PATH,
    )
    return TestClient(app)


def test_api_recommend_extreme_condition_includes_risk_and_verification_guidance(
    tmp_path: Path, monkeypatch: Any
) -> None:
    with _make_offline_client(tmp_path, monkeypatch) as client:
        resp = client.post(
            "/api/ai/recommend",
            json={"query": "高溫 130°C 滅菌與食品接觸應用"},
        )
        assert resp.status_code == 200
        report = resp.json().get("report_markdown", "")

        assert "缺漏物性、極端工況限制與查證／補件指引" in report
        assert "風險限制說明" in report
        assert "查證與補件建議" in report
        assert "TDS" in report and ("審核" in report or "補件" in report)


def test_report_and_prompt_include_guidance_for_missing_criteria_and_warnings() -> None:
    query = "高溫耐候結構件"
    parsed = parse_query_conditions(query)
    sample_mat = {
        "id": "MAT-TEST-01",
        "material_id": "MAT-TEST-01",
        "name": "Test Polymer",
        "type": "Thermoplastic",
        "category": "Polymer",
        "description": "Synthetic test polymer with missing HDT",
        "measured_properties": [],
        "recommended_processing_conditions": [],
        "grades": [],
        "sources": [],
    }
    evaluated = _evaluate_material(sample_mat, parsed, {"hdt_a": "Thermal"})
    evaluated["rank"] = 1
    warnings = ["MAT-TEST-01 尚無對應商用牌號（Missing），不可假設其成型加工視窗相同。"]

    report = _build_deterministic_report(query, parsed, [evaluated], warnings, [])
    prompt = _build_ollama_prompt(query, parsed, [evaluated], warnings, [])

    assert "風險限制說明" in report
    assert "查證與補件建議" in report
    assert "TDS" in report and ("審核" in report or "補件" in report)
    assert "查證原廠 TDS" in prompt or "補件" in prompt
