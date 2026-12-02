from __future__ import annotations

import sqlite3
import threading
from pathlib import Path

import pytest

from backend import database, governance
from backend.schemas import (
    ReviewApproveRequest,
    ReviewRejectRequest,
    ReviewSubmissionCreate,
)


@pytest.fixture()
def temp_db(tmp_path: Path) -> Path:
    db_file = tmp_path / "test_mi.db"
    database.init_schema(db_file)
    return db_file


def _seed_pending_material(db_file: Path, mat_id: str = "PET-TEST") -> int:
    sub = ReviewSubmissionCreate(
        submission_type="material",
        target_material_id=mat_id,
        proposed_payload={
            "id": mat_id,
            "name": "Polyethylene Terephthalate",
            "type": "Thermoplastic Polyester",
            "category": "Virgin Polymer",
        },
        submitted_by="ai_researcher",
        is_ai_generated=True,
        confidence_level="A",
        verification_status="Source Confirmed",
    )
    created = governance.submit_to_review_queue(sub, db_path=db_file)
    return int(created["id"])


def test_01_normal_approve(temp_db: Path) -> None:
    item_id = _seed_pending_material(temp_db, "PET-01")
    res = governance.approve_review_item(
        item_id,
        ReviewApproveRequest(reviewer="alice", review_notes="TDS verified"),
        db_path=temp_db,
    )
    assert res["status"] == "approved"
    assert res["applied_record_ref"] == "materials:PET-01"
    mat = governance.get_material_detail("PET-01", db_path=temp_db)
    assert mat is not None and mat["id"] == "PET-01"


def test_02_normal_reject(temp_db: Path) -> None:
    item_id = _seed_pending_material(temp_db, "PP-02")
    res = governance.reject_review_item(
        item_id,
        ReviewRejectRequest(reviewer="bob", review_notes="Missing test method"),
        db_path=temp_db,
    )
    assert res["status"] == "rejected"
    assert governance.get_material_detail("PP-02", db_path=temp_db) is None


def test_03_duplicate_approve(temp_db: Path) -> None:
    item_id = _seed_pending_material(temp_db, "RPET-03")
    governance.approve_review_item(
        item_id, ReviewApproveRequest(reviewer="alice"), db_path=temp_db
    )
    with pytest.raises(ValueError, match="already been 'approved'"):
        governance.approve_review_item(
            item_id, ReviewApproveRequest(reviewer="charlie"), db_path=temp_db
        )


def test_04_duplicate_reject(temp_db: Path) -> None:
    item_id = _seed_pending_material(temp_db, "RPP-04")
    governance.reject_review_item(
        item_id, ReviewRejectRequest(reviewer="bob", review_notes="Invalid unit"), db_path=temp_db
    )
    with pytest.raises(ValueError, match="already been 'rejected'"):
        governance.reject_review_item(
            item_id, ReviewRejectRequest(reviewer="charlie", review_notes="Duplicate"), db_path=temp_db
        )


def test_05_concurrent_approve_vs_reject(temp_db: Path) -> None:
    item_id = _seed_pending_material(temp_db, "PET-RACE-05")
    barrier = threading.Barrier(2)
    outcomes: list[str] = []
    errors: list[Exception] = []

    def do_approve() -> None:
        barrier.wait()
        try:
            governance.approve_review_item(
                item_id, ReviewApproveRequest(reviewer="alice"), db_path=temp_db
            )
            outcomes.append("approved")
        except Exception as exc:
            errors.append(exc)

    def do_reject() -> None:
        barrier.wait()
        try:
            governance.reject_review_item(
                item_id, ReviewRejectRequest(reviewer="bob", review_notes="Rejected"), db_path=temp_db
            )
            outcomes.append("rejected")
        except Exception as exc:
            errors.append(exc)

    t1 = threading.Thread(target=do_approve)
    t2 = threading.Thread(target=do_reject)
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    assert len(outcomes) == 1
    assert len(errors) == 1 and isinstance(errors[0], ValueError)
    item = governance.get_review_item(item_id, db_path=temp_db)
    assert item is not None and item["status"] == outcomes[0]
    mat = governance.get_material_detail("PET-RACE-05", db_path=temp_db)
    assert (mat is not None) == (outcomes[0] == "approved")


def test_06_concurrent_double_approve(temp_db: Path) -> None:
    item_id = _seed_pending_material(temp_db, "PP-RACE-06")
    barrier = threading.Barrier(2)
    successes: list[str] = []
    errors: list[Exception] = []

    def worker(reviewer: str) -> None:
        barrier.wait()
        try:
            governance.approve_review_item(
                item_id, ReviewApproveRequest(reviewer=reviewer), db_path=temp_db
            )
            successes.append(reviewer)
        except Exception as exc:
            errors.append(exc)

    t1 = threading.Thread(target=worker, args=("alice",))
    t2 = threading.Thread(target=worker, args=("bob",))
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    assert len(successes) == 1
    assert len(errors) == 1 and isinstance(errors[0], ValueError)
    logs = [
        log
        for log in governance.list_audit_logs(db_path=temp_db, action="REVIEW_APPROVED")
        if log["entity_id"] == str(item_id)
    ]
    assert len(logs) == 1


def test_07_rollback_on_apply_failure(temp_db: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    item_id = _seed_pending_material(temp_db, "PET-FAIL-07")

    def boom(*args, **kwargs):
        raise RuntimeError("Simulated official table write failure")

    monkeypatch.setattr(governance, "_apply_approved_submission", boom)

    with pytest.raises(RuntimeError, match="Simulated official table write failure"):
        governance.approve_review_item(
            item_id, ReviewApproveRequest(reviewer="alice"), db_path=temp_db
        )

    item = governance.get_review_item(item_id, db_path=temp_db)
    assert item is not None and item["status"] == "pending"
    assert governance.get_material_detail("PET-FAIL-07", db_path=temp_db) is None
    approved_logs = [
        log
        for log in governance.list_audit_logs(db_path=temp_db, action="REVIEW_APPROVED")
        if log["entity_id"] == str(item_id)
    ]
    assert len(approved_logs) == 0


def test_08_rollback_on_audit_failure(temp_db: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    item_id = _seed_pending_material(temp_db, "RPET-FAIL-08")

    def boom_audit(*args, **kwargs):
        raise RuntimeError("Simulated audit log insert failure")

    monkeypatch.setattr(governance, "record_audit_log", boom_audit)

    with pytest.raises(RuntimeError, match="Simulated audit log insert failure"):
        governance.approve_review_item(
            item_id, ReviewApproveRequest(reviewer="alice"), db_path=temp_db
        )

    item = governance.get_review_item(item_id, db_path=temp_db)
    assert item is not None and item["status"] == "pending"
    assert governance.get_material_detail("RPET-FAIL-08", db_path=temp_db) is None


def test_09_connection_closed_on_success_and_failure(
    temp_db: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    id_ok = _seed_pending_material(temp_db, "CONN-OK-09")
    id_rej = _seed_pending_material(temp_db, "CONN-REJ-09")

    opened_conns: list[sqlite3.Connection] = []
    real_get_conn = governance.get_connection

    def tracked_get_conn(*args, **kwargs):
        c = real_get_conn(*args, **kwargs)
        opened_conns.append(c)
        return c

    monkeypatch.setattr(governance, "get_connection", tracked_get_conn)

    # approve 成功 + 失敗
    governance.approve_review_item(id_ok, ReviewApproveRequest(reviewer="alice"), db_path=temp_db)
    with pytest.raises(ValueError):
        governance.approve_review_item(id_ok, ReviewApproveRequest(reviewer="alice"), db_path=temp_db)

    # reject 成功 + 失敗
    governance.reject_review_item(
        id_rej, ReviewRejectRequest(reviewer="bob", review_notes="Reject"), db_path=temp_db
    )
    with pytest.raises(ValueError):
        governance.reject_review_item(
            id_rej, ReviewRejectRequest(reviewer="bob", review_notes="Reject again"), db_path=temp_db
        )

    assert len(opened_conns) == 4
    for c in opened_conns:
        with pytest.raises(sqlite3.ProgrammingError, match="closed database"):
            c.execute("SELECT 1")
