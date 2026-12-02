"""Pydantic schemas for strict validation of materials, sources, and review submissions."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

ConfidenceLevel = Literal["A", "B", "C", "D"]
VerificationStatus = Literal[
    "Source Confirmed",
    "Cross-checked",
    "Experimentally Verified",
    "Unverified",
    "AI Estimated",
]
RecordKind = Literal[
    "measured_property",
    "recommended_processing_condition",
    "typical_property",
]
PropertyCategory = Literal[
    "mechanical",
    "thermal",
    "physical",
    "processing",
    "sustainability",
    "recommended_processing",
]
SubmissionType = Literal["material", "grade_record", "property_record", "data_source"]

DISALLOWED_REVIEWER_NAMES = {"ai", "auto", "automatic", "bot", "system_auto"}


class PropertyRecordPayload(BaseModel):
    """Schema for validating proposed property records before queuing or approval."""

    model_config = ConfigDict(extra="allow")

    material_id: str = Field(..., min_length=1)
    grade_record_id: int | None = None
    source_id: int | None = None
    record_kind: RecordKind = "measured_property"
    category: PropertyCategory
    property_key: str = Field(..., min_length=1)
    value: float | None = None
    tolerance: float | None = None
    min: float | None = None
    max: float | None = None
    limit: float | None = None
    operator: Literal["<", "<=", ">", ">=", "="] | None = None
    unit: str = Field(..., min_length=1)
    test_method: str | None = None
    test_conditions: str | None = None
    data_status: str | None = None
    confidence_level: ConfidenceLevel
    verification_status: VerificationStatus
    source_ref: str = Field(..., min_length=1)
    note: str | None = None

    @model_validator(mode="after")
    def validate_measurements_and_ai_rules(self) -> PropertyRecordPayload:
        has_numeric = any(
            item is not None
            for item in (self.value, self.min, self.max, self.limit)
        )
        if not has_numeric:
            raise ValueError(
                "Property record must include at least one of: value, min, max, or limit."
            )

        if self.min is not None and self.max is not None and self.min > self.max:
            raise ValueError("Invalid range: min cannot be greater than max.")

        if self.verification_status == "AI Estimated" and self.confidence_level != "D":
            raise ValueError("AI Estimated records must use confidence_level 'D'.")

        if (
            self.data_status
            and self.data_status.strip().lower() == "recommended processing condition"
            and self.record_kind != "recommended_processing_condition"
        ):
            self.record_kind = "recommended_processing_condition"

        return self


class DataSourceCreate(BaseModel):
    """Schema for creating a traceable data source record."""

    title: str = Field(..., min_length=1)
    manufacturer_or_org: str | None = None
    url: str | None = None
    revision_date: str | None = None
    source_type: str | None = None
    confidence_level: ConfidenceLevel
    classification: str | None = None
    reliability_reason: str | None = None
    data_limitation: str | None = None
    verification_status: VerificationStatus = "Source Confirmed"


class ReviewSubmissionCreate(BaseModel):
    """Schema for submitting AI or external candidate data into review_queue."""

    submission_type: SubmissionType
    target_material_id: str | None = None
    target_grade_record_id: int | None = None
    proposed_payload: dict[str, Any]
    source_info: dict[str, Any] | None = None
    submitted_by: str = Field(..., min_length=1)
    is_ai_generated: bool = True
    confidence_level: ConfidenceLevel = "D"
    verification_status: VerificationStatus = "AI Estimated"

    @model_validator(mode="after")
    def validate_submission(self) -> ReviewSubmissionCreate:
        if self.verification_status == "AI Estimated" and self.confidence_level != "D":
            raise ValueError("AI Estimated submissions must use confidence_level 'D'.")

        if self.submission_type == "property_record":
            payload_copy = dict(self.proposed_payload)
            if self.target_material_id and "material_id" not in payload_copy:
                payload_copy["material_id"] = self.target_material_id
            if (
                self.target_grade_record_id is not None
                and "grade_record_id" not in payload_copy
            ):
                payload_copy["grade_record_id"] = self.target_grade_record_id
            payload_copy.setdefault("confidence_level", self.confidence_level)
            payload_copy.setdefault("verification_status", self.verification_status)
            PropertyRecordPayload.model_validate(payload_copy)

        elif self.submission_type == "data_source":
            DataSourceCreate.model_validate(self.proposed_payload)

        elif self.submission_type == "grade_record":
            for req in ("manufacturer", "grade"):
                if not str(self.proposed_payload.get(req) or "").strip():
                    raise ValueError(f"grade_record submission requires '{req}'.")
            if not (
                self.target_material_id
                or str(self.proposed_payload.get("material_id") or "").strip()
            ):
                raise ValueError("grade_record submission requires target_material_id.")

        elif self.submission_type == "material":
            for req in ("id", "name", "type", "category"):
                if not str(self.proposed_payload.get(req) or "").strip():
                    raise ValueError(f"material submission requires '{req}'.")

        return self


class ReviewApproveRequest(BaseModel):
    """Schema for explicit human approval of a pending review_queue item."""

    reviewer: str | None = None
    review_notes: str | None = None

    @model_validator(mode="after")
    def validate_human_reviewer(self) -> ReviewApproveRequest:
        if self.reviewer is None:
            return self
        normalized = self.reviewer.strip().lower()
        if not normalized or normalized in DISALLOWED_REVIEWER_NAMES:
            raise ValueError(
                "Approval requires a valid human reviewer identifier (auto/AI approval is prohibited)."
            )
        return self


class ReviewRejectRequest(BaseModel):
    """Schema for human rejection of a pending review_queue item."""

    reviewer: str | None = None
    review_notes: str = Field(..., min_length=1)

    @model_validator(mode="after")
    def validate_rejection(self) -> ReviewRejectRequest:
        if self.reviewer is not None:
            normalized = self.reviewer.strip().lower()
            if not normalized or normalized in DISALLOWED_REVIEWER_NAMES:
                raise ValueError("Rejection requires a valid reviewer identifier.")
        if not self.review_notes.strip():
            raise ValueError("Rejection requires non-empty review_notes.")
        return self


class AIRecommendRequest(BaseModel):
    """Schema for natural-language material search and zero-hallucination recommendation."""

    query: str = Field(..., min_length=1)
    material_ids: list[str] | None = None

    @model_validator(mode="after")
    def validate_query_and_ids(self) -> AIRecommendRequest:
        cleaned_query = self.query.strip()
        if not cleaned_query:
            raise ValueError("Query must not be blank.")
        self.query = cleaned_query

        if self.material_ids is not None:
            cleaned_ids = [str(item).strip() for item in self.material_ids if str(item).strip()]
            self.material_ids = cleaned_ids or None
        return self


class AIRecommendResponse(BaseModel):
    """Structured zero-hallucination recommendation and traceable report."""

    query: str
    parsed_conditions: dict[str, Any]
    engine_mode: Literal["ollama", "deterministic_fallback"]
    model_used: str | None = None
    recommendations: list[dict[str, Any]]
    engineering_warnings: list[str]
    report_markdown: str
    citations: list[dict[str, Any]]
