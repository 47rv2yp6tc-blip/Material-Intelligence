/**
 * Material Intelligence
 * Analysis Engine v1.0
 *
 * Purpose:
 * 1. Validate material property records.
 * 2. Check data reliability.
 * 3. Check whether two property records can be compared.
 * 4. Prevent unsupported numerical comparisons.
 *
 * This is a deterministic rule-based engine.
 * It does not generate or predict material properties.
 */

const CONFIDENCE_LEVELS = ["A", "B", "C", "D"];

const VALID_VERIFICATION_STATUSES = [
    "Source Confirmed",
    "Cross-checked",
    "Experimentally Verified",
    "Unverified",
    "AI Estimated"
];

/**
 * Check whether a value is present.
 */
function isMissing(value) {
    return (
        value === undefined ||
        value === null ||
        value === ""
    );
}

/**
 * Check whether a value is a finite number.
 */
function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
}

/**
 * Normalize text for comparison.
 */
function normalizeText(value) {
    if (typeof value !== "string") {
        return "";
    }

    return value.trim().toLowerCase();
}

/**
 * Check whether a record represents a recommended processing condition
 * rather than a measured material property.
 */
function isRecommendedProcessingCondition(property) {
    if (!property || typeof property !== "object") {
        return false;
    }

    return (
        normalizeText(property.data_status) === "recommended processing condition" ||
        normalizeText(property.record_category) === "recommended_processing_condition"
    );
}

/**
 * Check whether a record is an AI-generated estimate.
 */
function isAiEstimatedRecord(property) {
    if (!property || typeof property !== "object") {
        return false;
    }

    return property.verification_status === "AI Estimated";
}

/**
 * Classify how the property value is represented.
 */
function getPropertyValueType(property) {
    if (!property || typeof property !== "object") {
        return "missing";
    }

    if (
        (!isMissing(property.operator) && isFiniteNumber(property.value)) ||
        !isMissing(property.limit)
    ) {
        return "operator_limit";
    }

    if (isFiniteNumber(property.min) || isFiniteNumber(property.max)) {
        return "range";
    }

    if (isFiniteNumber(property.value)) {
        return "exact";
    }

    return "missing";
}

/**
 * Summarize bound/operator comparisons without inventing exact deltas.
 */
function analyzeOperatorLimits(propertyA, propertyB) {
    const unit = propertyA.unit || "";
    const opA = propertyA.operator ? propertyA.operator.trim() : "";
    const opB = propertyB.operator ? propertyB.operator.trim() : "";
    const valA = isFiniteNumber(propertyA.value) ? propertyA.value : propertyA.limit;
    const valB = isFiniteNumber(propertyB.value) ? propertyB.value : propertyB.limit;

    if (!isFiniteNumber(valA) || !isFiniteNumber(valB)) {
        return "Bound/limit records require manual specification review.";
    }

    const isUpperA = opA === "<=" || opA === "<" || !isMissing(propertyA.limit);
    const isUpperB = opB === "<=" || opB === "<" || !isMissing(propertyB.limit);
    const isLowerA = opA === ">=" || opA === ">";
    const isLowerB = opB === ">=" || opB === ">";

    if (isUpperA && isUpperB) {
        if (valA === valB) {
            return `Both specifications define the same upper bound (${opA || "<="} ${valA} ${unit}).`.trim();
        }
        const stricter = valA < valB ? "Material A" : "Material B";
        return `${stricter} specifies a stricter upper limit (${opA || "<="} ${valA} vs ${opB || "<="} ${valB} ${unit}); actual values require COA.`.trim();
    }

    if (isLowerA && isLowerB) {
        if (valA === valB) {
            return `Both specifications define the same lower bound (${opA} ${valA} ${unit}).`.trim();
        }
        const higher = valA > valB ? "Material A" : "Material B";
        return `${higher} specifies a higher minimum bound (${opA} ${valA} vs ${opB} ${valB} ${unit}).`.trim();
    }

    if (!opA && isMissing(propertyA.limit) && (isUpperB || isLowerB)) {
        const satisfies =
            (opB === "<=" && valA <= valB) ||
            (opB === "<" && valA < valB) ||
            (opB === ">=" && valA >= valB) ||
            (opB === ">" && valA > valB) ||
            (!isMissing(propertyB.limit) && valA <= valB);
        return satisfies
            ? `Material A value (${valA} ${unit}) falls within Material B specification (${opB || "<="} ${valB} ${unit}).`
            : `Material A value (${valA} ${unit}) exceeds Material B specification (${opB || "<="} ${valB} ${unit}).`;
    }

    if (!opB && isMissing(propertyB.limit) && (isUpperA || isLowerA)) {
        const satisfies =
            (opA === "<=" && valB <= valA) ||
            (opA === "<" && valB < valA) ||
            (opA === ">=" && valB >= valA) ||
            (opA === ">" && valB > valA) ||
            (!isMissing(propertyA.limit) && valB <= valA);
        return satisfies
            ? `Material B value (${valB} ${unit}) falls within Material A specification (${opA || "<="} ${valA} ${unit}).`
            : `Material B value (${valB} ${unit}) exceeds Material A specification (${opA || "<="} ${valA} ${unit}).`;
    }

    return "Specification bounds differ in direction or form; manual engineering review required.";
}

/**
 * Analyze overlap between range and/or exact values without fabricating a single point delta.
 */
function analyzeRanges(propertyA, propertyB) {
    const unit = propertyA.unit || "";
    const lowA = isFiniteNumber(propertyA.min)
        ? propertyA.min
        : (isFiniteNumber(propertyA.value) ? propertyA.value : -Infinity);
    const highA = isFiniteNumber(propertyA.max)
        ? propertyA.max
        : (isFiniteNumber(propertyA.value) ? propertyA.value : Infinity);

    const lowB = isFiniteNumber(propertyB.min)
        ? propertyB.min
        : (isFiniteNumber(propertyB.value) ? propertyB.value : -Infinity);
    const highB = isFiniteNumber(propertyB.max)
        ? propertyB.max
        : (isFiniteNumber(propertyB.value) ? propertyB.value : Infinity);

    const overlapMin = Math.max(lowA, lowB);
    const overlapMax = Math.min(highA, highB);
    const overlaps = overlapMin <= overlapMax;

    let summary = "";
    if (overlaps) {
        if (Number.isFinite(overlapMin) && Number.isFinite(overlapMax)) {
            summary = overlapMin === overlapMax
                ? `Ranges/values meet at ${overlapMin} ${unit}.`.trim()
                : `Ranges overlap between ${overlapMin}–${overlapMax} ${unit}.`.trim();
        } else if (Number.isFinite(overlapMin)) {
            summary = `Ranges overlap at >= ${overlapMin} ${unit}.`.trim();
        } else if (Number.isFinite(overlapMax)) {
            summary = `Ranges overlap at <= ${overlapMax} ${unit}.`.trim();
        } else {
            summary = "Ranges overlap.";
        }
    } else {
        const direction = highA < lowB
            ? "Material B range is higher than Material A."
            : "Material A range is higher than Material B.";
        summary = `No numerical overlap between reported ranges. ${direction}`;
    }

    return {
        overlaps,
        overlapMin: Number.isFinite(overlapMin) ? overlapMin : null,
        overlapMax: Number.isFinite(overlapMax) ? overlapMax : null,
        summary
    };
}

/**
 * Validate a single material property record.
 *
 * Expected example:
 * {
 *   value: 85,
 *   unit: "MPa",
 *   confidence_level: "A",
 *   verification_status: "Source Confirmed",
 *   source_ref: "grade_source",
 *   test_method: "ASTM D638",
 *   test_conditions: "23°C"
 * }
 */
function validatePropertyRecord(property) {
    const issues = [];

    if (!property || typeof property !== "object") {
        return {
            valid: false,
            issues: ["Property record is missing or invalid."],
            valueType: "missing",
            isAiEstimated: false,
            isRecommendedProcessing: false
        };
    }

    // Check numerical value or reported range.
    const hasValue = !isMissing(property.value);

    const hasRange =
        !isMissing(property.min) ||
        !isMissing(property.max);

    const hasLimit =
        !isMissing(property.limit);

    if (!hasValue && !hasRange && !hasLimit) {
        issues.push("No numerical value or reported range.");
    }

    if (
        isFiniteNumber(property.min) &&
        isFiniteNumber(property.max) &&
        property.min > property.max
    ) {
        issues.push("Invalid range: min is greater than max.");
    }

    // Check unit.
    if (isMissing(property.unit)) {
        issues.push("Missing unit.");
    }

    // Check confidence level.
    if (
        isMissing(property.confidence_level) ||
        !CONFIDENCE_LEVELS.includes(property.confidence_level)
    ) {
        issues.push("Missing or invalid confidence level.");
    }

    // Check verification status.
    if (
        isMissing(property.verification_status) ||
        !VALID_VERIFICATION_STATUSES.includes(
            property.verification_status
        )
    ) {
        issues.push("Missing or invalid verification status.");
    }

    // AI estimates must always carry confidence level D.
    const aiEstimated = isAiEstimatedRecord(property);
    if (aiEstimated && property.confidence_level !== "D") {
        issues.push("AI Estimated records must use confidence level D.");
    }

    // Check source reference.
    if (isMissing(property.source_ref)) {
        issues.push("Missing source reference.");
    }

    return {
        valid: issues.length === 0,
        issues,
        valueType: getPropertyValueType(property),
        isAiEstimated: aiEstimated,
        isRecommendedProcessing: isRecommendedProcessingCondition(property)
    };
}

/**
 * Compare two property records.
 *
 * Possible results:
 * - comparable
 * - partially_comparable
 * - not_comparable
 */
function comparePropertyRecords(propertyA, propertyB) {
    const issues = [];

    if (!propertyA || !propertyB) {
        return {
            status: "not_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "missing",
            containsAiEstimate: false,
            isRecommendedProcessing: false,
            issues: ["One or both property records are missing."]
        };
    }

    const validationA = validatePropertyRecord(propertyA);
    const validationB = validatePropertyRecord(propertyB);

    if (!validationA.valid) {
        issues.push(
            "Material A: " + validationA.issues.join(" ")
        );
    }

    if (!validationB.valid) {
        issues.push(
            "Material B: " + validationB.issues.join(" ")
        );
    }

    const recProcA = isRecommendedProcessingCondition(propertyA);
    const recProcB = isRecommendedProcessingCondition(propertyB);
    const containsAiEstimate =
        isAiEstimatedRecord(propertyA) ||
        isAiEstimatedRecord(propertyB);

    // Recommended processing conditions cannot be compared against measured material properties.
    if (recProcA !== recProcB) {
        issues.push(
            "Cannot compare a recommended processing condition with a measured material property."
        );

        return {
            status: "not_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "incompatible_classification",
            containsAiEstimate,
            isRecommendedProcessing: true,
            issues
        };
    }

    if (recProcA && recProcB) {
        issues.push(
            "Recommended processing conditions are guideline windows, not measured material properties."
        );
    }

    // Units must exist and match.
    const unitA = normalizeText(propertyA.unit);
    const unitB = normalizeText(propertyB.unit);

    if (!unitA || !unitB) {
        issues.push("Unit information is incomplete.");

        return {
            status: "not_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "incompatible_unit",
            containsAiEstimate,
            isRecommendedProcessing: recProcA || recProcB,
            issues
        };
    }

    if (unitA !== unitB) {
        issues.push("Units are different.");

        return {
            status: "not_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "incompatible_unit",
            containsAiEstimate,
            isRecommendedProcessing: recProcA || recProcB,
            issues
        };
    }

    // Test methods must be identified and compatible for measured properties.
    const methodA = normalizeText(propertyA.test_method);
    const methodB = normalizeText(propertyB.test_method);

    if (methodA && methodB && methodA !== methodB) {
        issues.push("Test methods are different.");

        return {
            status: "not_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "incompatible_method",
            containsAiEstimate,
            isRecommendedProcessing: recProcA || recProcB,
            unit: propertyA.unit,
            issues
        };
    }

    if ((!methodA || !methodB) && !(recProcA && recProcB)) {
        issues.push("Test method information is incomplete.");
    }

    // Test conditions should be consistent for measured properties.
    const conditionsA = normalizeText(propertyA.test_conditions);
    const conditionsB = normalizeText(propertyB.test_conditions);

    if (!(recProcA && recProcB)) {
        if (!conditionsA || !conditionsB) {
            issues.push("Test conditions are incomplete.");
        } else if (conditionsA !== conditionsB) {
            issues.push("Test conditions are different.");
        }
    }

    // AI estimates cannot be treated as verified measurements.
    if (containsAiEstimate) {
        issues.push(
            "At least one value is AI estimated and cannot be treated as measured experimental data."
        );
    }

    if (
        propertyA.verification_status === "Unverified" ||
        propertyB.verification_status === "Unverified"
    ) {
        issues.push("At least one value is unverified.");
    }

    const typeA = getPropertyValueType(propertyA);
    const typeB = getPropertyValueType(propertyB);

    if (typeA === "missing" || typeB === "missing") {
        issues.push("One or both records lack comparable numerical values.");

        return {
            status: "not_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "missing_value",
            containsAiEstimate,
            isRecommendedProcessing: recProcA || recProcB,
            unit: propertyA.unit,
            issues
        };
    }

    // Operator / limit bounds cannot be subtracted as point measurements.
    if (typeA === "operator_limit" || typeB === "operator_limit") {
        issues.push(
            "Operator/bound specifications cannot be subtracted as exact measured values."
        );

        return {
            status: "partially_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "limit_comparison",
            summary: analyzeOperatorLimits(propertyA, propertyB),
            containsAiEstimate,
            isRecommendedProcessing: recProcA || recProcB,
            unit: propertyA.unit,
            issues
        };
    }

    // Range values cannot produce a single exact point difference.
    if (typeA === "range" || typeB === "range") {
        issues.push(
            "Range values cannot produce a single exact numerical difference."
        );

        const rangeAnalysis = analyzeRanges(propertyA, propertyB);

        return {
            status: "partially_comparable",
            canCalculateDifference: false,
            difference: null,
            percentageDifference: null,
            comparisonType: "range_comparison",
            rangeAnalysis,
            summary: rangeAnalysis.summary,
            containsAiEstimate,
            isRecommendedProcessing: recProcA || recProcB,
            unit: propertyA.unit,
            issues
        };
    }

    // Both records are exact numerical values.
    const status = issues.length === 0
        ? "comparable"
        : "partially_comparable";

    const canCalculateDifference =
        status === "comparable" &&
        !containsAiEstimate &&
        !(recProcA || recProcB);

    return {
        status,
        canCalculateDifference,
        difference: canCalculateDifference
            ? propertyB.value - propertyA.value
            : null,
        percentageDifference: canCalculateDifference &&
            propertyA.value !== 0
            ? (
                (propertyB.value - propertyA.value) /
                Math.abs(propertyA.value)
            ) * 100
            : null,
        comparisonType: "exact_comparison",
        containsAiEstimate,
        isRecommendedProcessing: recProcA || recProcB,
        unit: propertyA.unit,
        issues
    };
}

/**
 * Return a simple reliability summary.
 */
function assessReliability(property) {
    if (!property) {
        return {
            level: "D",
            description: "No available data."
        };
    }

    const level = CONFIDENCE_LEVELS.includes(
        property.confidence_level
    )
        ? property.confidence_level
        : "D";

    const descriptions = {
        A: "Official manufacturer specifications or traceable quality documents.",
        B: "Peer-reviewed research or recognized public databases.",
        C: "Secondary technical information or industry references.",
        D: "Estimated, predicted, or insufficiently verified information."
    };

    return {
        level,
        description: descriptions[level],
        isAiEstimated: isAiEstimatedRecord(property)
    };
}

/**
 * Public functions.
 */
export {
    validatePropertyRecord,
    comparePropertyRecords,
    assessReliability,
    isRecommendedProcessingCondition,
    isAiEstimatedRecord,
    getPropertyValueType
};