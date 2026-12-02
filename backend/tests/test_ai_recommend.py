"""Tests for zero-hallucination AI recommendation API and deterministic fallback."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import httpx
from fastapi.testclient import TestClient

from backend.config import SEED_MATERIALS_PATH
from backend.database import get_connection
from backend.main import create_app


def _make_client(tmp_path: Path, monkeypatch: Any) -> TestClient:
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_SUBMITTER_KEY", "submitter-test-key")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_REVIEWER_KEY", "reviewer-test-key")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_ADMIN_KEY", "admin-test-key")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:59999")
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)

    db_path = tmp_path / "ai_test.db"
    backup_dir = tmp_path / "backups"
    app = create_app(db_path=db_path, backup_dir=backup_dir, seed_path=SEED_MATERIALS_PATH)
    return TestClient(app)


def test_ai_recommend_fallback_preserves_real_data_and_flags_rpp_missing(
    tmp_path: Path, monkeypatch: Any
) -> None:
    """Without Ollama, /api/ai/recommend smoothly returns 200 deterministic_fallback with zero fabrication."""
    with _make_client(tmp_path, monkeypatch) as client:
        resp = client.post(
            "/api/ai/recommend",
            json={"query": "食品包裝、耐熱、優先再生材料"},
        )
        assert resp.status_code == 200
        data = resp.json()

        assert data["engine_mode"] == "deterministic_fallback"
        assert data["model_used"] is None
        assert data["parsed_conditions"]["prefer_recycled"] is True
        assert data["parsed_conditions"]["food_packaging"] is True
        assert data["parsed_conditions"]["heat_resistance"] is True

        # Check citations preserve real manufacturer TDS URL
        urls = [c["url"] for c in data["citations"] if c.get("url")]
        assert (
            "https://www.nanya-polyester.com/uploads/images/product/pet-resin/02-Normally/3842-statement-EN.pdf"
            in urls
        )

        by_id = {item["material_id"]: item for item in data["recommendations"]}
        assert set(by_id.keys()) == {"PET", "rPET", "PP", "rPP"}

        # PET retains exact SQLite measured values and standard
        pet_matched = {m.get("property_key"): m for m in by_id["PET"]["matched_criteria"]}
        assert "melting_temperature" in pet_matched
        assert "244 ± 3 °C" == pet_matched["melting_temperature"]["value"]
        assert pet_matched["melting_temperature"]["test_method"] == "ASTM D3418"

        # rPP explicitly marks elongation_at_break & melting_temperature as Missing without inventing values
        rpp = by_id["rPP"]
        assert rpp["matched_criteria"] == [
            item for item in rpp["matched_criteria"] if item.get("criterion") == "sustainability_type"
        ]
        rpp_missing = {u["property_key"]: u for u in rpp["unmet_or_missing_criteria"]}
        assert rpp_missing["elongation_at_break"]["status"] == "Missing"
        assert rpp_missing["melting_temperature"]["status"] == "Missing"
        assert "reported_value" not in rpp_missing["elongation_at_break"]

        assert "AI 輔助決策聲明（不可取代工程師最終驗證）" in data["report_markdown"]


def test_ai_analyze_alias_and_material_ids_filter(
    tmp_path: Path, monkeypatch: Any
) -> None:
    """POST /api/ai/analyze acts as an alias and respects material_ids filter."""
    with _make_client(tmp_path, monkeypatch) as client:
        resp = client.post(
            "/api/ai/analyze",
            json={
                "query": "高耐熱食品容器評估",
                "material_ids": ["PET", "rPP"],
            },
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["engine_mode"] == "deterministic_fallback"
        assert {item["material_id"] for item in data["recommendations"]} == {"PET", "rPP"}


def test_ai_recommend_detects_processing_form_and_pcr_from_sqlite(
    tmp_path: Path, monkeypatch: Any
) -> None:
    """When SQLite holds extrusion vs injection grades and PCR data, warnings and PCR metadata reflect exact DB values."""
    with _make_client(tmp_path, monkeypatch) as client:
        db_path = tmp_path / "ai_test.db"
        with get_connection(db_path) as conn:
            conn.execute(
                """
                INSERT INTO data_sources (
                    source_key, title, manufacturer_or_org, url, revision_date, source_type,
                    confidence_level, classification, verification_status, created_at, updated_at
                )
                VALUES (
                    'mitsubishi|ertalyte-sterra|https://example.com/ertalyte-sterra.pdf',
                    'Ertalyte Sterra PET-P Technical Data Sheet',
                    'Mitsubishi Chemical Advanced Materials',
                    'https://example.com/ertalyte-sterra.pdf',
                    '2025-01-01',
                    'Official Manufacturer Document',
                    'A',
                    'Verified',
                    'Source Confirmed',
                    '2026-01-01T00:00:00+00:00',
                    '2026-01-01T00:00:00+00:00'
                )
                """
            )
            src_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            conn.execute(
                """
                INSERT INTO grade_records (
                    material_id, source_id, manufacturer, grade, application, data_type,
                    verification_status, confidence_level, created_at, updated_at
                )
                VALUES (
                    'rPET', ?, 'Mitsubishi Chemical', 'Ertalyte® Sterra™ PET-P',
                    'Extruded Stock Shape for Machined Parts', 'Manufacturer TDS',
                    'Source Confirmed', 'A', '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
                )
                """,
                (src_id,),
            )
            grade_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            conn.execute(
                """
                INSERT INTO property_records (
                    natural_key, material_id, grade_record_id, source_id, record_kind,
                    category, property_key, value, operator, unit, test_method,
                    confidence_level, verification_status, source_ref, created_at, updated_at
                )
                VALUES (
                    'rPET|sterra|pcr', 'rPET', ?, ?, 'measured_property',
                    'sustainability', 'pcr_content', 97.0, '>', '%', 'EN 15343:2007',
                    'A', 'Source Confirmed', 'grade_source',
                    '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
                )
                """,
                (grade_id, src_id),
            )
            conn.commit()

        resp = client.post(
            "/api/ai/recommend",
            json={"query": "食品包裝、耐熱、優先再生材料", "material_ids": ["PET", "rPET", "rPP"]},
        )
        assert resp.status_code == 200
        data = resp.json()
        by_id = {item["material_id"]: item for item in data["recommendations"]}

        rpet_sustain = by_id["rPET"]["sustainability_summary"]
        assert rpet_sustain["pcr_content"] == "> 97 %"
        assert "EN 15343:2007" in rpet_sustain["standards"]

        warnings_text = " ".join(data["engineering_warnings"])
        assert "加工型態差異警告" in warnings_text
        assert "Ertalyte® Sterra™ PET-P" in warnings_text
        assert "Tairilin 3842" in warnings_text


def test_ai_recommend_uses_ollama_when_available_and_falls_back_on_timeout(
    tmp_path: Path, monkeypatch: Any
) -> None:
    """Verify Ollama path works when mocked and falls back gracefully on timeout."""
    with _make_client(tmp_path, monkeypatch) as client:
        class _SuccessClient:
            def __init__(self, *args: Any, **kwargs: Any) -> None:
                pass

            def __enter__(self) -> _SuccessClient:
                return self

            def __exit__(self, *args: Any) -> None:
                return None

            def get(self, url: str, **kwargs: Any) -> httpx.Response:
                return httpx.Response(200, json={"models": [{"name": "llama3.1:latest"}]})

            def post(self, url: str, **kwargs: Any) -> httpx.Response:
                return httpx.Response(
                    200,
                    json={"response": "## Ollama Report\nPET 熔點為 244 ± 3 °C (ASTM D3418)。"},
                )

        monkeypatch.setattr("backend.ai_recommender.httpx.Client", _SuccessClient)
        ok_resp = client.post("/api/ai/recommend", json={"query": "耐熱材料"})
        assert ok_resp.status_code == 200
        ok_data = ok_resp.json()
        assert ok_data["engine_mode"] == "ollama"
        assert ok_data["model_used"] == "llama3.1:latest"
        assert "AI 輔助決策聲明（不可取代工程師最終驗證）" in ok_data["report_markdown"]

        class _TimeoutClient(_SuccessClient):
            def post(self, url: str, **kwargs: Any) -> httpx.Response:
                raise httpx.ReadTimeout("Timed out after 15s")

        monkeypatch.setattr("backend.ai_recommender.httpx.Client", _TimeoutClient)
        fb_resp = client.post("/api/ai/recommend", json={"query": "耐熱材料"})
        assert fb_resp.status_code == 200
        assert fb_resp.json()["engine_mode"] == "deterministic_fallback"
