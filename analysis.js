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
const API_AI_RECOMMEND_URL = "/api/ai/recommend";
const DATA_URL = "./data/materials.json";

const materialASelect = document.getElementById("materialA");
const materialBSelect = document.getElementById("materialB");
const analyzeButton = document.getElementById("analyzeButton");

const aiQueryInput = document.getElementById("aiQueryInput");
const aiSearchButton = document.getElementById("aiSearchButton");
const multiCompareCheckboxes = document.getElementById("multiCompareCheckboxes");
const multiComparisonResult = document.getElementById("multiComparisonResult");
const aiReportResult = document.getElementById("aiReportResult");

const selectedCount = document.getElementById("selectedCount");
const propertyCount = document.getElementById("propertyCount");
const reliabilityStatus = document.getElementById("reliabilityStatus");

const comparisonResult = document.getElementById("comparisonResult");
const reliabilityResult = document.getElementById("reliabilityResult");

let materials = [];

function isSafeHttpUrl(url) {
    if (typeof url !== "string" || !url.trim()) {
        return false;
    }
    try {
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
}

function getSelectedMultiMaterialIds() {
    if (!multiCompareCheckboxes) {
        return materials.map(m => m.id);
    }
    const checked = Array.from(
        multiCompareCheckboxes.querySelectorAll("input[type='checkbox']:checked")
    ).map(cb => cb.value);
    return checked;
}

function renderMultiCompareCheckboxes() {
    if (!multiCompareCheckboxes) {
        return;
    }
    const label = document.createElement("span");
    label.className = "preset-label";
    label.textContent = "並排比較材料：";
    multiCompareCheckboxes.replaceChildren(label);

    materials.forEach(mat => {
        const wrap = document.createElement("label");
        wrap.className = "mat-checkbox";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.value = mat.id;
        cb.checked = true;
        cb.addEventListener("change", () => {
            renderMultiMaterialComparison(getSelectedMultiMaterialIds());
        });

        wrap.appendChild(cb);
        wrap.appendChild(document.createTextNode(` ${mat.id}`));
        multiCompareCheckboxes.appendChild(wrap);
    });
}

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
        renderMultiCompareCheckboxes();
        renderMultiMaterialComparison(getSelectedMultiMaterialIds());

        const urlParams = new URLSearchParams(window.location.search);
        const initialQuery = (urlParams.get("q") || "").trim();
        if (initialQuery && aiQueryInput) {
            aiQueryInput.value = initialQuery;
            await runAiRecommendation(initialQuery);
        }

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
 * Collect flattened property map across grade_records, typical_data, and standalone properties.
 */
function collectMaterialMeasuredMap(material) {
    const map = new Map();
    const categories = ["mechanical", "thermal", "physical", "processing", "sustainability"];

    const pushSource = propObj => {
        if (!propObj || typeof propObj !== "object") {
            return;
        }
        categories.forEach(cat => {
            const catItems = propObj[cat];
            if (!catItems || typeof catItems !== "object") {
                return;
            }
            Object.entries(catItems).forEach(([key, val]) => {
                if (!val || typeof val !== "object" || isRecommendedProcessingCondition(val)) {
                    return;
                }
                if (!map.has(key)) {
                    map.set(key, { key, category: cat, ...val });
                }
            });
        });
    };

    if (Array.isArray(material.grade_records)) {
        material.grade_records.forEach(g => pushSource(g.properties));
    }
    pushSource(material.properties);
    pushSource(material.typical_data);

    return map;
}

/**
 * Render multi-material side-by-side comparison table with unit, standard, Missing & Unverified badges.
 */
function renderMultiMaterialComparison(selectedIds) {
    if (!multiComparisonResult) {
        return;
    }

    const selectedMaterials = selectedIds
        .map(id => getMaterial(id))
        .filter(Boolean);

    if (selectedMaterials.length === 0) {
        multiComparisonResult.textContent = "請至少勾選一項材料以進行並排比較。";
        return;
    }

    const coreKeys = [
        { key: "melting_temperature", category: "thermal" },
        { key: "tensile_strength", category: "mechanical" },
        { key: "elongation_at_break", category: "mechanical" }
    ];

    const materialPropMaps = new Map();
    const orderedKeys = new Map();
    coreKeys.forEach(item => orderedKeys.set(item.key, item.category));

    selectedMaterials.forEach(mat => {
        const propMap = collectMaterialMeasuredMap(mat);
        materialPropMaps.set(mat.id, propMap);
        propMap.forEach((prop, key) => {
            if (!orderedKeys.has(key)) {
                orderedKeys.set(key, prop.category);
            }
        });
    });

    const wrapper = document.createElement("div");
    wrapper.className = "table-wrapper";

    const table = document.createElement("table");
    table.className = "comparison-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Category", "Property / Indicator", ...selectedMaterials.map(m => `${m.id} (${m.type})`)].forEach(title => {
        const th = document.createElement("th");
        th.textContent = title;
        headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    // Sustainability & Recycling row
    const sustainRow = document.createElement("tr");
    sustainRow.appendChild(createCell("Sustainability"));
    sustainRow.appendChild(createCell("Type / Recycling / PCR"));
    selectedMaterials.forEach(mat => {
        const td = document.createElement("td");
        const typeBadge = document.createElement("span");
        const isRecycled = String(mat.type || "").toLowerCase() === "recycled";
        typeBadge.className = `badge ${isRecycled ? "badge-recycled" : "badge-virgin"}`;
        typeBadge.textContent = mat.type || "Unknown";
        td.appendChild(typeBadge);

        const procDiv = document.createElement("div");
        procDiv.className = "prop-meta";
        procDiv.textContent = `製程：${mat.recycling_process || (isRecycled ? "待確認" : "不適用 (Virgin)")}`;
        td.appendChild(procDiv);

        const pMap = materialPropMaps.get(mat.id);
        const pcrProp = pMap.get("pcr_content") || pMap.get("recycled_content");
        const pcrDiv = document.createElement("div");
        pcrDiv.className = "prop-meta";
        if (pcrProp) {
            pcrDiv.textContent = `PCR：${formatProperty(pcrProp)}${pcrProp.test_method ? ` (${pcrProp.test_method})` : ""}`;
        } else if (isRecycled) {
            pcrDiv.textContent = "PCR：尚未記載";
        }
        td.appendChild(pcrDiv);
        sustainRow.appendChild(td);
    });
    tbody.appendChild(sustainRow);

    // Commercial Grade & Source row
    const gradeRow = document.createElement("tr");
    gradeRow.appendChild(createCell("Traceability"));
    gradeRow.appendChild(createCell("Commercial Grade & TDS"));
    selectedMaterials.forEach(mat => {
        const td = document.createElement("td");
        const grades = Array.isArray(mat.grade_records) ? mat.grade_records : [];
        if (grades.length === 0) {
            const miss = document.createElement("span");
            miss.className = "badge-missing-alert";
            miss.textContent = "缺少資料（MISSING）";
            td.appendChild(miss);

            const note = document.createElement("div");
            note.className = "prop-meta";
            note.textContent = "尚無原廠 TDS 牌號";
            td.appendChild(note);
        } else {
            grades.forEach(g => {
                const gTitle = document.createElement("div");
                gTitle.className = "prop-value";
                gTitle.textContent = `${g.manufacturer} ${g.grade}`;
                td.appendChild(gTitle);

                const gMeta = document.createElement("div");
                gMeta.className = "prop-meta";
                gMeta.textContent = `${g.application || "Application N/A"} · ${g.verification_status || "Unverified"}`;
                td.appendChild(gMeta);

                if (isSafeHttpUrl(g.source?.url)) {
                    const link = document.createElement("a");
                    link.className = "cell-action-link";
                    link.href = g.source.url;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.textContent = "原廠 TDS ↗";
                    td.appendChild(link);
                }
            });
        }
        gradeRow.appendChild(td);
    });
    tbody.appendChild(gradeRow);

    // Property rows
    orderedKeys.forEach((cat, key) => {
        const row = document.createElement("tr");
        row.appendChild(createCell(formatLabel(cat)));
        row.appendChild(createCell(formatLabel(key)));

        selectedMaterials.forEach(mat => {
            const prop = materialPropMaps.get(mat.id).get(key);
            const td = document.createElement("td");

            if (!prop || formatProperty(prop) === "Data unavailable") {
                const badge = document.createElement("span");
                badge.className = "badge-missing-alert";
                badge.textContent = "缺少資料（MISSING）";
                td.appendChild(badge);

                const link = document.createElement("a");
                link.className = "cell-action-link";
                link.href = `material.html?id=${encodeURIComponent(mat.id)}`;
                link.textContent = "前往補充實測資料 →";
                const linkWrap = document.createElement("div");
                linkWrap.appendChild(link);
                td.appendChild(linkWrap);
                row.appendChild(td);
                return;
            }

            const valDiv = document.createElement("div");
            valDiv.className = "prop-value";
            valDiv.textContent = formatProperty(prop);
            td.appendChild(valDiv);

            const stdDiv = document.createElement("div");
            stdDiv.className = "prop-meta";
            stdDiv.textContent = `標準：${prop.test_method || "未標註"}`;
            td.appendChild(stdDiv);

            const statusDiv = document.createElement("div");
            statusDiv.className = "prop-meta";
            const ver = prop.verification_status || "Unverified";
            if (ver === "Unverified" || ver === "AI Estimated") {
                const warnBadge = document.createElement("span");
                warnBadge.className = "badge-unverified-alert";
                warnBadge.textContent = ver === "AI Estimated" ? "待複核 (AI Estimated)" : "待複核 (Unverified)";
                statusDiv.appendChild(warnBadge);
            } else {
                const conf = (prop.confidence_level || "D").toLowerCase();
                const okBadge = document.createElement("span");
                okBadge.className = `badge badge-conf-${conf}`;
                okBadge.textContent = `Conf. ${prop.confidence_level || "D"}`;
                statusDiv.appendChild(okBadge);
                statusDiv.appendChild(document.createTextNode(` · ${ver}`));
            }
            td.appendChild(statusDiv);
            row.appendChild(td);
        });

        tbody.appendChild(row);
    });

    table.appendChild(tbody);
    wrapper.appendChild(table);
    multiComparisonResult.replaceChildren(wrapper);
}

/**
 * Safely render simple Markdown text into structured DOM nodes without innerHTML.
 */
function renderSafeMarkdown(markdownText) {
    const box = document.createElement("div");
    box.className = "ai-markdown-box";
    const lines = String(markdownText || "").split(/\r?\n/);
    let currentList = null;

    const flushList = () => {
        if (currentList) {
            box.appendChild(currentList);
            currentList = null;
        }
    };

    lines.forEach(rawLine => {
        const line = rawLine.trim();
        if (!line) {
            flushList();
            return;
        }
        if (line === "---") {
            flushList();
            box.appendChild(document.createElement("hr"));
            return;
        }
        if (line.startsWith("#### ")) {
            flushList();
            const h4 = document.createElement("h4");
            h4.textContent = line.slice(5);
            box.appendChild(h4);
            return;
        }
        if (line.startsWith("### ")) {
            flushList();
            const h3 = document.createElement("h3");
            h3.textContent = line.slice(4);
            box.appendChild(h3);
            return;
        }
        if (line.startsWith("## ")) {
            flushList();
            const h2 = document.createElement("h2");
            h2.textContent = line.slice(3);
            box.appendChild(h2);
            return;
        }
        if (line.startsWith("- ") || line.startsWith("* ")) {
            if (!currentList) {
                currentList = document.createElement("ul");
            }
            const li = document.createElement("li");
            li.textContent = line.slice(2).replaceAll("**", "").replaceAll("`", "");
            currentList.appendChild(li);
            return;
        }
        flushList();
        const p = document.createElement("p");
        p.textContent = line.replaceAll("**", "").replaceAll("`", "");
        box.appendChild(p);
    });

    flushList();
    return box;
}

/**
 * Call POST /api/ai/recommend and render ranked candidates, warnings, report, and citations.
 */
async function runAiRecommendation(queryText) {
    const query = (queryText || "").trim();
    if (!query) {
        aiReportResult.textContent = "請先輸入選材需求描述。";
        return;
    }

    const selectedIds = getSelectedMultiMaterialIds();
    renderMultiMaterialComparison(selectedIds.length ? selectedIds : materials.map(m => m.id));

    aiSearchButton.disabled = true;
    aiSearchButton.textContent = "分析中…";
    aiReportResult.textContent = "正在檢索 SQLite 實測資料並產出零幻覺選材報告…";

    try {
        const res = await fetch(API_AI_RECOMMEND_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                query,
                material_ids: selectedIds.length ? selectedIds : null
            })
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.detail || `HTTP ${res.status}`);
        }
        renderAiReportResult(data);
    } catch (err) {
        aiReportResult.textContent = `AI 選材分析失敗：${err.message}`;
    } finally {
        aiSearchButton.disabled = false;
        aiSearchButton.textContent = "智慧選材分析";
    }
}

function renderAiReportResult(data) {
    const container = document.createElement("div");
    container.className = "ai-report-container";

    // Meta bar: engine mode & parsed conditions
    const metaBar = document.createElement("div");
    metaBar.className = "ai-meta-bar";

    const engineBadge = document.createElement("span");
    const isOllama = data.engine_mode === "ollama";
    engineBadge.className = `badge ${isOllama ? "engine-badge-ollama" : "engine-badge-fallback"}`;
    engineBadge.textContent = isOllama
        ? `Ollama LLM (${data.model_used || "local"})`
        : "確定性規則引擎備援 (Deterministic Fallback)";
    metaBar.appendChild(engineBadge);

    const tags = Array.isArray(data.parsed_conditions?.matched_tags)
        ? data.parsed_conditions.matched_tags
        : [];
    tags.forEach(tag => {
        const pill = document.createElement("span");
        pill.className = "condition-pill";
        pill.textContent = tag;
        metaBar.appendChild(pill);
    });
    container.appendChild(metaBar);

    // Engineering warnings
    if (Array.isArray(data.engineering_warnings) && data.engineering_warnings.length > 0) {
        const warnBox = document.createElement("div");
        warnBox.className = "ai-warnings-box";

        const wTitle = document.createElement("h3");
        wTitle.textContent = "工程風險與加工型態差異提醒";
        warnBox.appendChild(wTitle);

        const wList = document.createElement("ul");
        data.engineering_warnings.forEach(msg => {
            const li = document.createElement("li");
            li.textContent = msg;
            wList.appendChild(li);
        });
        warnBox.appendChild(wList);
        container.appendChild(warnBox);
    }

    // Ranked candidate cards
    if (Array.isArray(data.recommendations) && data.recommendations.length > 0) {
        const grid = document.createElement("div");
        grid.className = "ai-rank-grid";

        data.recommendations.forEach(rec => {
            const card = document.createElement("div");
            card.className = "ai-rank-card";

            const header = document.createElement("div");
            header.className = "ai-rank-header";

            const title = document.createElement("div");
            title.className = "ai-rank-title";
            title.textContent = `#${rec.rank} ${rec.material_id} — ${rec.name}`;
            header.appendChild(title);

            const typeBadge = document.createElement("span");
            typeBadge.className = `badge ${rec.sustainability_summary?.is_recycled ? "badge-recycled" : "badge-virgin"}`;
            typeBadge.textContent = rec.type;
            header.appendChild(typeBadge);
            card.appendChild(header);

            const sub = document.createElement("div");
            sub.className = "ai-rank-sub";
            sub.textContent = `${rec.suitability_status} · ${rec.sustainability_summary?.summary || ""}`;
            card.appendChild(sub);

            if (Array.isArray(rec.matched_criteria) && rec.matched_criteria.length > 0) {
                const mTitle = document.createElement("strong");
                mTitle.textContent = "符合條件與實測依據：";
                card.appendChild(mTitle);

                const mUl = document.createElement("ul");
                mUl.className = "ai-criteria-list";
                rec.matched_criteria.forEach(m => {
                    const li = document.createElement("li");
                    const std = m.test_method ? ` (${m.test_method})` : "";
                    li.textContent = `${m.property_key || m.criterion}: ${m.value}${std}`;
                    mUl.appendChild(li);
                });
                card.appendChild(mUl);
            }

            if (Array.isArray(rec.unmet_or_missing_criteria) && rec.unmet_or_missing_criteria.length > 0) {
                const uTitle = document.createElement("strong");
                uTitle.textContent = "缺漏 / 未確認項目：";
                card.appendChild(uTitle);

                const uUl = document.createElement("ul");
                uUl.className = "ai-criteria-list";
                rec.unmet_or_missing_criteria.forEach(u => {
                    const li = document.createElement("li");
                    li.textContent = `[${u.status}] ${u.property_key} — ${u.message}`;
                    uUl.appendChild(li);
                });
                card.appendChild(uUl);
            }

            const detailLink = document.createElement("a");
            detailLink.className = "cell-action-link";
            detailLink.href = `material.html?id=${encodeURIComponent(rec.material_id)}`;
            detailLink.textContent = "檢視材料詳情與補充實測資料 →";
            card.appendChild(detailLink);

            grid.appendChild(card);
        });
        container.appendChild(grid);
    }

    // Markdown report
    container.appendChild(renderSafeMarkdown(data.report_markdown));

    // Citations
    const citBox = document.createElement("div");
    citBox.className = "ai-citations-box";
    const citTitle = document.createElement("h3");
    citTitle.textContent = "原廠 TDS 原始引用來源 (Citations)";
    citBox.appendChild(citTitle);

    if (Array.isArray(data.citations) && data.citations.length > 0) {
        const ul = document.createElement("ul");
        ul.className = "ai-criteria-list";
        data.citations.forEach(cit => {
            const li = document.createElement("li");
            if (isSafeHttpUrl(cit.url)) {
                const a = document.createElement("a");
                a.href = cit.url;
                a.target = "_blank";
                a.rel = "noopener noreferrer";
                a.textContent = `${cit.title} (${cit.url})`;
                li.appendChild(a);
            } else {
                li.textContent = `${cit.title} (URL 未提供)`;
            }
            ul.appendChild(li);
        });
        citBox.appendChild(ul);
    } else {
        const emptyCit = document.createElement("p");
        emptyCit.textContent = "目前所選材料尚無原廠 TDS 引用網址。";
        citBox.appendChild(emptyCit);
    }
    container.appendChild(citBox);

    aiReportResult.replaceChildren(container);
}

/**
 * Event listeners.
 */
materialASelect.addEventListener("change", updateOverview);
materialBSelect.addEventListener("change", updateOverview);

analyzeButton.addEventListener("click", analyzeMaterials);

if (aiSearchButton && aiQueryInput) {
    aiSearchButton.addEventListener("click", () => runAiRecommendation(aiQueryInput.value));
    aiQueryInput.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            runAiRecommendation(aiQueryInput.value);
        }
    });
}

document.querySelectorAll(".preset-chip").forEach(btn => {
    btn.addEventListener("click", () => {
        const q = btn.getAttribute("data-query") || "";
        if (aiQueryInput) {
            aiQueryInput.value = q;
        }
        runAiRecommendation(q);
    });
});

/**
 * Initialize application.
 */
loadMaterials();