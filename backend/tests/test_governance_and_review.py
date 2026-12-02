"""Tests for human-in-the-loop review governance and audit logs."""

from __future__ import annotations

from pathlib import Path

import pytest
from pydantic import ValidationError

from backend.config import SEED_MATERIALS_PATH
from backend.database import get_connection
from backend.governance import (
    approve_review_item,
    get_material_detail,
    list_audit_logs,
    list_review_queue,
    reject_review_item,
    submit_to_review_queue,
)
from backend.schemas import (
    ReviewApproveRequest,
    ReviewRejectRequest,
    ReviewSubmissionCreate,
)
from backend.seed import seed_from_materials_json


def test_ai_submission_stays_in_review_queue_until_approved(tmp_path: Path) -> None:
    db_path = tmp_path / "gov.db"
    seed_from_materials_json(db_path=db_path, seed_path=SEED_MATERIALS_PATH)

    submission = ReviewSubmissionCreate(
        submission_type="property_record",
        target_material_id="rPET",
        proposed_payload={
            "material_id": "rPET",
            "record_kind": "measured_property",
            "category": "thermal",
            "property_key": "melting_temperature",
            "value": 248.0,
            "unit": "°C",
            "test_method": "ASTM D3418",
            "confidence_level": "D",
            "verification_status": "AI Estimated",
            "source_ref": "ai_literature_synthesis",
        },
        source_info={"note": "Estimated from literature range"},
        submitted_by="ai_researcher",
        is_ai_generated=True,
        confidence_level="D",
        verification_status="AI Estimated",
    )

    queued = submit_to_review_queue(submission, db_path=db_path)
    assert queued["status"] == "pending"
    assert queued["is_ai_generated"] is True

    # Before approval: rPET must NOT have the new property in official tables
    rpet_before = get_material_detail("rPET", db_path=db_path)
    assert rpet_before is not None
    assert rpet_before["properties"]["thermal"] == {}

    # Approve by human engineer
    approved = approve_review_item(
        queued["id"],
        ReviewApproveRequest(reviewer="engineer_lin", review_notes="Checked against reference."),
        db_path=db_path,
    )
    assert approved["status"] == "approved"
    assert approved["reviewer"] == "engineer_lin"
    assert approved["applied_record_ref"].startswith("property_records:")

    # After approval: rPET now includes the approved property
    rpet_after = get_material_detail("rPET", db_path=db_path)
    assert rpet_after is not None
    assert "melting_temperature" in rpet_after["properties"]["thermal"]
    assert rpet_after["properties"]["thermal"]["melting_temperature"]["value"] == 248.0

    actions = [log["action"] for log in list_audit_logs(db_path=db_path)]
    assert "REVIEW_SUBMITTED" in actions
    assert "REVIEW_APPROVED" in actions


def test_rejection_preserves_review_record_and_logs_audit(tmp_path: Path) -> None:
    db_path = tmp_path / "reject.db"
    seed_from_materials_json(db_path=db_path, seed_path=SEED_MATERIALS_PATH)

    submission = ReviewSubmissionCreate(
        submission_type="property_record",
        target_material_id="PP",
        proposed_payload={
            "material_id": "PP",
            "record_kind": "measured_property",
            "category": "mechanical",
            "property_key": "tensile_strength",
            "value": 32.0,
            "unit": "MPa",
            "confidence_level": "D",
            "verification_status": "AI Estimated",
            "source_ref": "ai_guess",
        },
        submitted_by="ai_researcher",
        is_ai_generated=True,
        confidence_level="D",
        verification_status="AI Estimated",
    )
    queued = submit_to_review_queue(submission, db_path=db_path)

    rejected = reject_review_item(
        queued["id"],
        ReviewRejectRequest(
            reviewer="engineer_lin",
            review_notes="Lacks verifiable TDS or ASTM test method.",
        ),
        db_path=db_path,
    )
    assert rejected["status"] == "rejected"
    assert rejected["review_notes"] == "Lacks verifiable TDS or ASTM test method."

    # Rejected record remains preserved in review_queue
    all_rejected = list_review_queue(db_path=db_path, status="rejected")
    assert len(all_rejected) == 1
    assert all_rejected[0]["id"] == queued["id"]

    # Official PP mechanical properties remain empty
    pp = get_material_detail("PP", db_path=db_path)
    assert pp is not None
    assert pp["properties"]["mechanical"] == {}

    # Re-approving a rejected item must fail
    with pytest.raises(ValueError):
        approve_review_item(
            queued["id"],
            ReviewApproveRequest(reviewer="engineer_lin"),
            db_path=db_path,
        )

    with get_connection(db_path) as conn:
        reject_logs = conn.execute(
            "SELECT COUNT(*) FROM audit_logs WHERE action = 'REVIEW_REJECTED'"
        ).fetchone()[0]
        assert reject_logs == 1


def test_prohibit_ai_auto_approval_and_invalid_confidence() -> None:
    with pytest.raises(ValidationError):
        ReviewApproveRequest(reviewer="AI")

    with pytest.raises(ValidationError):
        ReviewApproveRequest(reviewer="auto")

    with pytest.raises(ValidationError):
        ReviewSubmissionCreate(
            submission_type="property_record",
            target_material_id="PET",
            proposed_payload={
                "material_id": "PET",
                "category": "mechanical",
                "property_key": "tensile_strength",
                "value": 55.0,
                "unit": "MPa",
                "confidence_level": "A",
                "verification_status": "AI Estimated",
                "source_ref": "ai_model",
            },
            submitted_by="ai_researcher",
            is_ai_generated=True,
            confidence_level="A",
            verification_status="AI Estimated",
        )
