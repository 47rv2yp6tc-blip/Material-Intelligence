/**
 * Material Intelligence
 * Analysis Center v1.0
 *
 * Reads materials.json
 * Connects to analysis-engine.js
 * Displays engineering property comparisons.
 */

import {
    validatePropertyRecord,
    comparePropertyRecords,
    assessReliability,
    isRecommendedProcessingCondition,
    isAiEstimatedRecord
} from "./js/analysis-engine.js";

const API_DATA_URL = "/api/materials?include_details=true";
const DATA_URL = "./data/materials.json";

const materialASelect = document.getElementById("materialA");
const materialBSelect = document.getElementById("materialB");
const analyzeButton = document.getElementById("analyzeButton");

const selectedCount = document.getElementById("selectedCount");
const propertyCount = document.getElementById("propertyCount");
const reliabilityStatus = document.getElementById("reliabilityStatus");

const comparisonResult = document.getElementById("comparisonResult");
const reliabilityResult = document.getElementById("reliabilityResult");

let materials = [];

/**
 * Load material database from FastAPI with static JSON fallback.
 */
async function loadMaterials() {
    try {
        let data = null;

        try {
            const apiResponse = await fetch(API_DATA_URL);
            const contentType = apiResponse.headers.get("content-type") || "";
            if (apiResponse.ok && contentType.includes("application/json")) {
                data = await apiResponse.json();
            }
        } catch {
            // Fallback to static JSON when running without backend server.
        }

        if (!data) {
            const response = await fetch(DATA_URL);

            if (!response.ok) {
                throw new Error("Unable to load materials.json");
            }

            data = await response.json();
        }

        if (!Array.isArray(data.materials)) {
            throw new Error("Invalid material database structure.");
        }

        materials = data.materials;

        populateMaterialOptions();

    } catch (error) {
        console.error("Database loading error:", error);

        comparisonResult.textContent =
            "Unable to load material database. Please check Live Server and materials.json.";

        reliabilityResult.textContent =
            error.message;
    }
}

/**
 * Populate material selection menus.
 */
function populateMaterialOptions() {
    const selectors = [
        materialASelect,
        materialBSelect
    ];

    selectors.forEach(select => {
        select.innerHTML = "";

        const defaultOption = document.createElement("option");
        defaultOption.value = "";
        defaultOption.textContent = "Select material";

        select.appendChild(defaultOption);

        materials.forEach(material => {
            const option = document.createElement("option");

            option.value = material.id;

            option.textContent =
                `${material.id} - ${material.name}`;

            select.appendChild(option);
        });
    });

    updateOverview();
}

/**
 * Find a material by ID.
 */
function getMaterial(id) {
    return materials.find(material => material.id === id);
}

/**
 * Get the data record used for analysis, keeping measured properties
 * separated from recommended processing conditions.
 *
 * Priority:
 * 1. First grade-specific record
 * 2. Typical material data
 * 3. General material properties
 */
function getMaterialProperties(material) {
    if (!material) {
        return {
            properties: {},
            recommendedProcessing: {},
            source: null,
            sourceReliability: null,
            verificationStatus: null,
            dataLimitation: null,
            grade: null,
            manufacturer: null,
            recordType: "Unavailable"
        };
    }

    if (
        Array.isArray(material.grade_records) &&
        material.grade_records.length > 0
    ) {
        const record = material.grade_records[0];

        return {
            properties: record.properties || {},
            recommendedProcessing: record.recommended_processing_conditions || {},
            source: record.source || null,
            sourceReliability: record.source_reliability || null,
            verificationStatus: record.verification_status || null,
            dataLimitation: record.data_limitation || null,
            grade: record.grade || null,
            manufacturer: record.manufacturer || null,
            recordType: "Grade-specific data"
        };
    }

    if (
        material.typical_data &&
        Object.keys(material.typical_data).length > 0
    ) {
        return {
            properties: material.typical_data,
            recommendedProcessing: {},
            source: null,
            sourceReliability: null,
            verificationStatus: null,
            dataLimitation: null,
            grade: null,
            manufacturer: null,
            recordType: "Typical data"
        };
    }

    return {
        properties: material.properties || {},
        recommendedProcessing: {},
        source: null,
        sourceReliability: null,
        verificationStatus: null,
        dataLimitation: null,
        grade: null,
        manufacturer: null,
        recordType: "General material data"
    };
}

/**
 * Convert nested property categories into separate flat lists for
 * measured properties and recommended processing conditions.
 */
function flattenMaterialRecords(dataRecord) {
    const measured = [];
    const recommendedProcessing = [];

    Object.entries(dataRecord.properties || {}).forEach(([category, items]) => {
        if (!items || typeof items !== "object") {
            return;
        }

        Object.entries(items).forEach(([key, property]) => {
            if (!property || typeof property !== "object") {
                return;
            }

            const entry = {
                compoundKey: `${category}::${key}`,
                key,
                category,
                ...property
            };

            if (isRecommendedProcessingCondition(property)) {
                recommendedProcessing.push({
                    ...entry,
                    compoundKey: `recommended_processing::${key}`,
                    category: "recommended_processing"
                });
            } else {
                measured.push(entry);
            }
        });
    });

    Object.entries(dataRecord.recommendedProcessing || {}).forEach(([key, property]) => {
        if (!property || typeof property !== "object") {
            return;
        }

        recommendedProcessing.push({
            compoundKey: `recommended_processing::${key}`,
            key,
            category: "recommended_processing",
            ...property
        });
    });

    return { measured, recommendedProcessing };
}

/**
 * Format property labels cleanly.
 */
function formatLabel(text) {
    return String(text || "")
        .replaceAll("_", " ")
        .replace(/\b\w/g, letter => letter.toUpperCase());
}

/**
 * Format property values.
 */
function formatProperty(property) {
    if (!property || typeof property !== "object") {
        return "Data unavailable";
    }

    if (
        typeof property.min === "number" &&
        typeof property.max === "number"
    ) {
        return `${property.min}–${property.max} ${property.unit || ""}`.trim();
    }

    if (typeof property.min === "number") {
        return `Min. ${property.min} ${property.unit || ""}`.trim();
    }

    if (typeof property.max === "number") {
        return `Max. ${property.max} ${property.unit || ""}`.trim();
    }

    if (property.limit !== undefined && property.limit !== null) {
        return `${property.limit} ${property.unit || ""}`.trim();
    }

    if (typeof property.value === "number") {
        let value = property.value.toString();

        if (property.tolerance !== undefined && property.tolerance !== null) {
            value += ` ± ${property.tolerance}`;
        }

        if (property.operator) {
            value = `${property.operator} ${value}`;
        }

        return `${value} ${property.unit || ""}`.trim();
    }

    return "Data unavailable";
}

/**
 * Build a cell displaying a property value and its reliability/AI metadata.
 */
function createPropertyValueCell(property) {
    const cell = document.createElement("td");

    if (!property) {
        cell.textContent = "Data unavailable";
        cell.className = "muted-cell";
        return cell;
    }

    const valueLine = document.createElement("div");
    valueLine.className = "prop-value";
    valueLine.textContent = formatProperty(property);
    cell.appendChild(valueLine);

    const metaLine = document.createElement("div");
    metaLine.className = "prop-meta";

    const validation = validatePropertyRecord(property);
    const reliability = assessReliability(property);

    if (isAiEstimatedRecord(property)) {
        const aiTag = document.createElement("span");
        aiTag.className = "badge badge-ai";
        aiTag.textContent = "AI Estimated (Not Measured)";
        metaLine.appendChild(aiTag);
    } else {
        const statusTag = document.createElement("span");
        statusTag.className = `badge badge-conf-${reliability.level.toLowerCase()}`;
        statusTag.textContent = `Conf. ${reliability.level}`;
        metaLine.appendChild(statusTag);

        if (property.verification_status) {
            const verSpan = document.createElement("span");
            verSpan.textContent = ` · ${property.verification_status}`;
            metaLine.appendChild(verSpan);
        }
    }

    if (!validation.valid) {
        const warnSpan = document.createElement("div");
        warnSpan.className = "prop-warning";
        warnSpan.textContent = validation.issues.join(" ");
        cell.appendChild(metaLine);
        cell.appendChild(warnSpan);
        return cell;
    }

    cell.appendChild(metaLine);
    return cell;
}

/**
 * Build a cell showing test methods and conditions for both materials.
 */
function createMethodCell(propertyA, propertyB) {
    const cell = document.createElement("td");
    cell.className = "method-cell";

    const lines = [];
    if (propertyA) {
        lines.push(
            `A: ${propertyA.test_method || "Method N/A"}${propertyA.test_conditions ? ` (${propertyA.test_conditions})` : ""}`
        );
    }
    if (propertyB) {
        lines.push(
            `B: ${propertyB.test_method || "Method N/A"}${propertyB.test_conditions ? ` (${propertyB.test_conditions})` : ""}`
        );
    }

    if (lines.length === 0) {
        cell.textContent = "Not specified";
        return cell;
    }

    lines.forEach(line => {
        const div = document.createElement("div");
        div.textContent = line;
        cell.appendChild(div);
    });

    return cell;
}

/**
 * Build a cell summarizing comparison status, delta, and any issues.
 */
function createStatusCell(propertyA, propertyB) {
    const cell = document.createElement("td");

    if (!propertyA || !propertyB) {
        const badge = document.createElement("span");
        badge.className = "status-pill status-missing";
        badge.textContent = "Missing data";
        cell.appendChild(badge);

        const note = document.createElement("div");
        note.className = "status-detail";
        note.textContent = "Data unavailable for one material. Further verification required.";
        cell.appendChild(note);
        return cell;
    }

    const result = comparePropertyRecords(propertyA, propertyB);

    const badge = document.createElement("span");
    badge.className = `status-pill status-${result.status.replaceAll("_", "-")}`;
    badge.textContent = formatLabel(result.status);
    cell.appendChild(badge);

    if (result.canCalculateDifference && result.difference !== null) {
        const diffDiv = document.createElement("div");
        diffDiv.className = "status-delta";
        const sign = result.difference > 0 ? "+" : "";
        const roundedDiff = Number(result.difference.toFixed(4));
        let diffText = `Δ = ${sign}${roundedDiff} ${result.unit || ""}`.trim();

        if (result.percentageDifference !== null) {
            const pctSign = result.percentageDifference > 0 ? "+" : "";
            diffText += ` (${pctSign}${result.percentageDifference.toFixed(1)}%)`;
        }

        diffDiv.textContent = diffText;
        cell.appendChild(diffDiv);
    }

    if (result.summary) {
        const summaryDiv = document.createElement("div");
        summaryDiv.className = "status-detail";
        summaryDiv.textContent = result.summary;
        cell.appendChild(summaryDiv);
    }

    if (Array.isArray(result.issues) && result.issues.length > 0) {
        const issuesList = document.createElement("ul");
        issuesList.className = "issue-list";

        result.issues.forEach(issue => {
            const li = document.createElement("li");
            li.textContent = issue;
            issuesList.appendChild(li);
        });

        cell.appendChild(issuesList);
    }

    return cell;
}

/**
 * Create a table cell safely.
 */
function createCell(text) {
    const cell = document.createElement("td");
    cell.textContent = text;
    return cell;
}

/**
 * Update selection overview.
 */
function updateOverview() {
    const count = [
        materialASelect.value,
        materialBSelect.value
    ].filter(Boolean).length;

    selectedCount.textContent = `${count} / 2`;
}

/**
 * Run material comparison.
 */
function analyzeMaterials() {
    const idA = materialASelect.value;
    const idB = materialBSelect.value;

    if (!idA || !idB) {
        comparisonResult.textContent =
            "Please select two materials first.";
        reliabilityResult.textContent =
            "Data reliability information will appear here.";
        propertyCount.textContent = "--";
        reliabilityStatus.textContent = "Pending";
        return;
    }

    if (idA === idB) {
        comparisonResult.textContent =
            "Please select two different materials.";
        reliabilityResult.textContent =
            "Select two distinct materials to evaluate reliability.";
        propertyCount.textContent = "--";
        reliabilityStatus.textContent = "Pending";
        return;
    }

    const materialA = getMaterial(idA);
    const materialB = getMaterial(idB);

    const dataA = getMaterialProperties(materialA);
    const dataB = getMaterialProperties(materialB);

    const flatA = flattenMaterialRecords(dataA);
    const flatB = flattenMaterialRecords(dataB);

    const mapA = new Map(
        flatA.measured.map(property => [property.compoundKey, property])
    );
    const mapB = new Map(
        flatB.measured.map(property => [property.compoundKey, property])
    );

    const allKeys = new Set([
        ...mapA.keys(),
        ...mapB.keys()
    ]);

    const procMapA = new Map(
        flatA.recommendedProcessing.map(item => [item.compoundKey, item])
    );
    const procMapB = new Map(
        flatB.recommendedProcessing.map(item => [item.compoundKey, item])
    );

    const allProcKeys = new Set([
        ...procMapA.keys(),
        ...procMapB.keys()
    ]);

    displayComparison(
        materialA,
        materialB,
        mapA,
        mapB,
        allKeys,
        procMapA,
        procMapB,
        allProcKeys
    );

    displayReliability(
        materialA,
        materialB,
        dataA,
        dataB,
        flatA.measured,
        flatB.measured,
        flatA.recommendedProcessing,
        flatB.recommendedProcessing
    );

    updateOverview();
}

/**
 * Render a comparison table for a given set of keys.
 */
function buildComparisonTable(materialA, materialB, mapA, mapB, keys, showCategory) {
    const wrapper = document.createElement("div");
    wrapper.className = "table-wrapper";

    const table = document.createElement("table");
    table.className = "comparison-table";

    const headers = showCategory
        ? [
            "Category",
            "Property",
            materialA.id,
            materialB.id,
            "Test Method & Conditions",
            "Comparison Status & Details"
        ]
        : [
            "Guideline",
            materialA.id,
            materialB.id,
            "Reference Notes",
            "Comparison Status & Details"
        ];

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    headers.forEach(header => {
        const th = document.createElement("th");
        th.textContent = header;
        headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    let availableCount = 0;

    keys.forEach(compoundKey => {
        const propertyA = mapA.get(compoundKey);
        const propertyB = mapB.get(compoundKey);
        const referenceProp = propertyA || propertyB;

        if (propertyA && propertyB) {
            availableCount++;
        }

        const row = document.createElement("tr");

        if (showCategory) {
            row.appendChild(createCell(formatLabel(referenceProp.category)));
        }

        row.appendChild(createCell(formatLabel(referenceProp.key)));
        row.appendChild(createPropertyValueCell(propertyA));
        row.appendChild(createPropertyValueCell(propertyB));
        row.appendChild(createMethodCell(propertyA, propertyB));
        row.appendChild(createStatusCell(propertyA, propertyB));

        tbody.appendChild(row);
    });

    table.appendChild(tbody);
    wrapper.appendChild(table);

    return { wrapper, availableCount };
}

/**
 * Display engineering property comparison and separated processing guidelines.
 */
function displayComparison(
    materialA,
    materialB,
    mapA,
    mapB,
    allKeys,
    procMapA,
    procMapB,
    allProcKeys
) {
    comparisonResult.replaceChildren();

    const heading = document.createElement("p");
    heading.className = "comparison-heading";
    heading.textContent = `${materialA.name} vs ${materialB.name}`;
    comparisonResult.appendChild(heading);

    if (allKeys.size === 0) {
        const noMeasured = document.createElement("p");
        noMeasured.className = "muted-notice";
        noMeasured.textContent =
            "No measured engineering property data is currently available for comparison.";
        comparisonResult.appendChild(noMeasured);
        propertyCount.textContent = "0 / 0";
    } else {
        const { wrapper, availableCount } = buildComparisonTable(
            materialA,
            materialB,
            mapA,
            mapB,
            allKeys,
            true
        );

        comparisonResult.appendChild(wrapper);
        propertyCount.textContent = `${availableCount} / ${allKeys.size}`;
    }

    if (allProcKeys.size > 0) {
        const procSection = document.createElement("div");
        procSection.className = "processing-reference-section";

        const procTitle = document.createElement("h3");
        procTitle.textContent = "Recommended Processing Conditions (Non-Measured Reference)";

        const procDesc = document.createElement("p");
        procDesc.className = "section-description";
        procDesc.textContent =
            "Processing guidelines are kept separate from measured material properties and are not treated as experimental property measurements.";

        const { wrapper } = buildComparisonTable(
            materialA,
            materialB,
            procMapA,
            procMapB,
            allProcKeys,
            false
        );

        procSection.appendChild(procTitle);
        procSection.appendChild(procDesc);
        procSection.appendChild(wrapper);

        comparisonResult.appendChild(procSection);
    }
}

/**
 * Display source reliability information.
 */
function displayReliability(
    materialA,
    materialB,
    dataA,
    dataB,
    measuredA,
    measuredB,
    procA,
    procB
) {
    reliabilityResult.replaceChildren();

    const materialsToDisplay = [
        {
            material: materialA,
            data: dataA,
            measured: measuredA,
            processing: procA
        },
        {
            material: materialB,
            data: dataB,
            measured: measuredB,
            processing: procB
        }
    ];

    const levels = [];

    materialsToDisplay.forEach(item => {
        const section = document.createElement("div");
        section.className = "reliability-card";

        const title = document.createElement("h3");
        title.textContent = item.material.id;
        section.appendChild(title);

        const grade = document.createElement("p");
        grade.textContent = item.data.grade
            ? `Grade: ${item.data.grade}`
            : "Grade-specific information unavailable.";
        section.appendChild(grade);

        const recordType = document.createElement("p");
        recordType.textContent = `Data type: ${item.data.recordType}`;
        section.appendChild(recordType);

        if (item.data.manufacturer) {
            const manufacturer = document.createElement("p");
            manufacturer.textContent = `Manufacturer: ${item.data.manufacturer}`;
            section.appendChild(manufacturer);
        }

        if (item.data.sourceReliability) {
            const assessment = assessReliability(item.data.sourceReliability);
            levels.push(assessment.level);

            const confidence = document.createElement("p");
            confidence.textContent =
                `Source confidence: ${assessment.level} — ${assessment.description}`;
            section.appendChild(confidence);
        } else {
            const missing = document.createElement("p");
            missing.textContent =
                "Source reliability has not been established.";
            section.appendChild(missing);
        }

        if (item.data.verificationStatus) {
            const ver = document.createElement("p");
            ver.textContent = `Verification status: ${item.data.verificationStatus}`;
            section.appendChild(ver);
        }

        if (item.data.dataLimitation) {
            const lim = document.createElement("p");
            lim.textContent = `Data limitation: ${item.data.dataLimitation}`;
            section.appendChild(lim);
        }

        if (item.data.source?.url) {
            const link = document.createElement("a");
            link.href = item.data.source.url;
            link.textContent = "View original source";
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            section.appendChild(link);
        }

        const dataSummary = document.createElement("p");
        dataSummary.textContent =
            `Measured property records: ${item.measured.length} | Processing guideline records: ${item.processing.length}`;
        section.appendChild(dataSummary);

        reliabilityResult.appendChild(section);
    });

    if (levels.length === 0) {
        reliabilityStatus.textContent = "Insufficient";
    } else {
        reliabilityStatus.textContent = levels.join(" / ");
    }
}

/**
 * Event listeners.
 */
materialASelect.addEventListener("change", updateOverview);
materialBSelect.addEventListener("change", updateOverview);

analyzeButton.addEventListener("click", analyzeMaterials);

/**
 * Initialize application.
 */
loadMaterials();