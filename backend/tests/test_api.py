"""API endpoint and security boundary tests using FastAPI TestClient."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from backend.config import SEED_MATERIALS_PATH
from backend.main import create_app


SUBMITTER_HEADERS = {"Authorization": "Bearer submitter-test-key"}
REVIEWER_HEADERS = {"Authorization": "Bearer reviewer-test-key"}
ADMIN_HEADERS = {"Authorization": "Bearer admin-test-key"}


def _make_client(tmp_path: Path, monkeypatch: Any) -> TestClient:
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_SUBMITTER_KEY", "submitter-test-key")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_SUBMITTER_ID", "authorized_submitter")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_REVIEWER_KEY", "reviewer-test-key")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_REVIEWER_ID", "authorized_reviewer")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_ADMIN_KEY", "admin-test-key")
    monkeypatch.setenv("MATERIAL_INTELLIGENCE_ADMIN_ID", "authorized_admin")

    db_path = tmp_path / "api.db"
    backup_dir = tmp_path / "backups"
    app = create_app(db_path=db_path, backup_dir=backup_dir, seed_path=SEED_MATERIALS_PATH)
    return TestClient(app)


def test_materials_and_sources_endpoints(tmp_path: Path, monkeypatch: Any) -> None:
    with _make_client(tmp_path, monkeypatch) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["materials_count"] == 14

        assert client.post("/api/sources", json={"title": "Unauthorized"}).status_code == 401
        assert client.post("/api/admin/init-db").status_code == 401

        # List & search
        all_resp = client.get("/api/materials")
        assert all_resp.status_code == 200
        assert all_resp.json()["count"] == 14

        search_resp = client.get("/api/materials", params={"q": "polypropylene"})
        assert search_resp.status_code == 200
        assert {m["id"] for m in search_resp.json()["materials"]} == {"PP", "rPP"}

        # Detail endpoint
        pet_resp = client.get("/api/materials/pet")
        assert pet_resp.status_code == 200
        pet = pet_resp.json()
        assert pet["id"] == "PET"
        assert len(pet["grade_records"]) >= 1
        assert "melting_temperature" in pet["grade_records"][0]["properties"]["thermal"]
        assert "drying_temperature" in pet["grade_records"][0]["recommended_processing_conditions"]

        # Not found
        missing = client.get("/api/materials/UNKNOWN")
        assert missing.status_code == 404

        # Sources list & create
        sources = client.get("/api/sources")
        assert sources.status_code == 200
        assert sources.json()["count"] >= 1

        new_src = client.post(
            "/api/sources",
            headers=ADMIN_HEADERS,
            json={
                "title": "ISO 1043-1 Plastics Symbols",
                "manufacturer_or_org": "ISO",
                "url": "https://www.iso.org/standard/50599.html",
                "revision_date": "2011-11-01",
                "source_type": "International Standard",
                "confidence_level": "B",
                "classification": "Reliable",
                "verification_status": "Source Confirmed",
            },
        )
        assert new_src.status_code == 201
        assert new_src.json()["id"] >= 2


def test_idempotent_init_and_backup_endpoints(tmp_path: Path, monkeypatch: Any) -> None:
    with _make_client(tmp_path, monkeypatch) as client:
        r1 = client.post("/api/admin/init-db", headers=ADMIN_HEADERS)
        r2 = client.post("/api/admin/init-db", headers=ADMIN_HEADERS)
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert client.get("/api/materials").json()["count"] == 14

        backup_resp = client.post("/api/admin/backup", headers=ADMIN_HEADERS)
        assert backup_resp.status_code == 200
        backup_file = backup_resp.json()["backup_file"]
        assert (tmp_path / "backups" / backup_file).exists()


def test_review_queue_api_workflow(tmp_path: Path, monkeypatch: Any) -> None:
    with _make_client(tmp_path, monkeypatch) as client:
        submit = client.post(
            "/api/review-queue",
            headers=SUBMITTER_HEADERS,
            json={
                "submission_type": "property_record",
                "target_material_id": "rPP",
                "proposed_payload": {
                    "material_id": "rPP",
                    "record_kind": "measured_property",
                    "category": "physical",
                    "property_key": "density",
                    "value": 0.91,
                    "unit": "g/cm3",
                    "confidence_level": "D",
                    "verification_status": "AI Estimated",
                    "source_ref": "ai_literature",
                },
                "submitted_by": "ai_agent",
                "is_ai_generated": True,
                "confidence_level": "D",
                "verification_status": "AI Estimated",
            },
        )
        assert submit.status_code == 201
        item_id = submit.json()["id"]
        assert submit.json()["status"] == "pending"

        # No token and submitter role cannot approve
        assert client.post(
            f"/api/review-queue/{item_id}/approve",
            json={"review_notes": "Unauthorized"},
        ).status_code == 401
        assert client.post(
            f"/api/review-queue/{item_id}/approve",
            headers=SUBMITTER_HEADERS,
            json={"review_notes": "Unauthorized"},
        ).status_code == 403

        # Human approval succeeds and updates official material record
        good_approve = client.post(
            f"/api/review-queue/{item_id}/approve",
            headers=REVIEWER_HEADERS,
            json={"review_notes": "Verified."},
        )
        assert good_approve.status_code == 200
        assert good_approve.json()["status"] == "approved"

        rpp = client.get("/api/materials/rPP").json()
        assert rpp["properties"]["physical"]["density"]["value"] == 0.91

        # Audit logs contain submission and approval
        logs = client.get("/api/audit-logs", headers=REVIEWER_HEADERS).json()["audit_logs"]
        actions = {log["action"] for log in logs}
        assert {"REVIEW_SUBMITTED", "REVIEW_APPROVED", "SEED_IMPORT"}.issubset(actions)


def test_static_allowlist_protects_database_and_backend_files(tmp_path: Path, monkeypatch: Any) -> None:
    with _make_client(tmp_path, monkeypatch) as client:
        assert client.get("/").status_code == 200
        assert client.get("/analysis.html").status_code == 200
        assert client.get("/js/analysis-engine.js").status_code == 200
        assert client.get("/data/materials.json").status_code == 200

        # Sensitive paths must NOT be exposed publicly
        assert client.get("/backend/config.py").status_code == 404
        assert client.get("/backend/storage/material_intelligence.db").status_code == 404
        assert client.get("/data/material_intelligence.db").status_code == 404
        assert client.get("/requirements.txt").status_code == 404
