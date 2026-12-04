// 強制所有 /api/ 請求略過瀏覽器快取，確保跨裝置即時同步
if (!window.__miNoStorePatched) {
    window.__miNoStorePatched = true;
    const _origFetch = window.fetch.bind(window);
    window.fetch = (input, init = {}) => {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.startsWith('/api/')) {
            init = { cache: 'no-store', ...init };
        }
        return _origFetch(input, init);
    };
}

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
const API_AI_MATCH_URL = "/api/ai-match";
const API_AI_RECOMMEND_URL = "/api/ai/recommend";
const DATA_URL = "./data/materials.json";

const materialASelect = document.getElementById("materialA");
const materialBSelect = document.getElementById("materialB");
const analyzeButton = document.getElementById("analyzeButton");

const aiQueryInput = document.getElementById("aiQueryInput");
const aiSearchButton = document.getElementById("aiSearchButton");
const multiCompareCheckboxes = document.getElementById("multiCompareCheckboxes");
const propertyChartResult = document.getElementById("propertyChartResult");
const chartMetricTabs = document.getElementById("chartMetricTabs");
const multiComparisonResult = document.getElementById("multiComparisonResult");
const aiReportResult = document.getElementById("aiReportResult");

const selectedCount = document.getElementById("selectedCount");
const propertyCount = document.getElementById("propertyCount");
const reliabilityStatus = document.getElementById("reliabilityStatus");

const comparisonResult = document.getElementById("comparisonResult");
const reliabilityResult = document.getElementById("reliabilityResult");

let materials = [];
let activeChartMetric = "all";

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
            const ids = getSelectedMultiMaterialIds();
            renderPropertyComparisonChart(ids, activeChartMetric);
            renderMultiMaterialComparison(ids);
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
        const initialIds = getSelectedMultiMaterialIds();
        renderPropertyComparisonChart(initialIds, activeChartMetric);
        renderMultiMaterialComparison(initialIds);

        const urlParams = new URLSearchParams(window.location.search);
        const initialQuery = (urlParams.get("q") || "").trim();
        if (initialQuery && aiQueryInput) {
            aiQueryInput.value = initialQuery;
            await runAiRecommendation(initialQuery);
        }

    } catch (error) {
        console.error("Database loading error:", error);

        comparisonResult.textContent =
            "無法載入材料資料庫，請確認後端伺服器與 materials.json 是否正常。";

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
        defaultOption.textContent = "請選擇材料";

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
            "請先選擇兩項材料。";
        reliabilityResult.textContent =
            "來源可信度與資料限制說明將顯示於此。";
        propertyCount.textContent = "--";
        reliabilityStatus.textContent = "待分析";
        return;
    }

    if (idA === idB) {
        comparisonResult.textContent =
            "請選擇兩項不同的材料進行差異比對。";
        reliabilityResult.textContent =
            "請選擇兩項不同材料以評估來源可信度。";
        propertyCount.textContent = "--";
        reliabilityStatus.textContent = "待分析";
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
            "分類",
            "物性項目",
            materialA.id,
            materialB.id,
            "測試標準與條件",
            "比對狀態與差異"
        ]
        : [
            "建議項目",
            materialA.id,
            materialB.id,
            "參考備註",
            "比對狀態與差異"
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
            "目前無可對照之實測工程物性紀錄。";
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
        procTitle.textContent = "建議加工條件（非實測物性參考）";

        const procDesc = document.createElement("p");
        procDesc.className = "section-description";
        procDesc.textContent =
            "加工指引與實測材料物性分開呈現，不應視為實驗室量測物性值。";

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
        reliabilityStatus.textContent = "資料不足";
    } else {
        reliabilityStatus.textContent = levels.join(" / ");
    }
}

const SVG_NS = "http://www.w3.org/2000/svg";

const CHART_METRICS = [
    {
        id: "tensile_strength",
        title: "拉伸強度 Tensile Strength (MPa)",
        subtitle: "機械強度指標（僅繪製經確認實測值）",
        keys: ["tensile_strength"],
        fallbackKeys: ["tensile_strength_test"],
        unit: "MPa",
        barColor: "#2876a8"
    },
    {
        id: "modulus",
        title: "彈性模數 Tensile / Flexural Modulus (MPa)",
        subtitle: "剛性指標（僅繪製經確認實測值）",
        keys: ["tensile_modulus", "flexural_modulus", "elastic_modulus"],
        fallbackKeys: [],
        unit: "MPa",
        barColor: "#1f7a4c"
    },
    {
        id: "pcr_content",
        title: "消費後再生比例 PCR Content (%)",
        subtitle: "永續循環指標（例如 EN 15343:2007）",
        keys: ["pcr_content", "recycled_content", "post_consumer_recycled_content"],
        fallbackKeys: [],
        unit: "%",
        barColor: "#0f766e"
    }
];

function normalizeChartUnitScale(rawVal, prop) {
    if (rawVal === null || !Number.isFinite(rawVal)) {
        return null;
    }
    const u = String(prop?.unit || "").trim().toLowerCase();
    if (u === "kg/m³" || u === "kg/m3") {
        return Number((rawVal / 1000).toFixed(4));
    }
    return rawVal;
}

function extractNumericForChart(prop) {
    if (!prop || typeof prop !== "object") {
        return null;
    }
    if (typeof prop.value === "number" && Number.isFinite(prop.value)) {
        return normalizeChartUnitScale(prop.value, prop);
    }
    if (typeof prop.min === "number" && typeof prop.max === "number") {
        return (prop.min + prop.max) / 2;
    }
    if (typeof prop.min === "number" && Number.isFinite(prop.min)) {
        return prop.min;
    }
    if (typeof prop.max === "number" && Number.isFinite(prop.max)) {
        return prop.max;
    }
    if (typeof prop.limit === "number" && Number.isFinite(prop.limit)) {
        return prop.limit;
    }
    return null;
}

function isAiEstimatedForChart(prop) {
    return String(prop?.verification_status || "").trim() === "AI Estimated";
}

function isConfirmedPropertyForChart(prop) {
    const status = String(prop?.verification_status || "").trim();
    return (
        status === "Source Confirmed" ||
        status === "Cross-checked" ||
        status === "Experimentally Verified"
    );
}

/**
 * Render native offline SVG horizontal bar charts for selected materials.
 */
function renderPropertyComparisonChart(selectedIds, metricFilter = "all") {
    if (!propertyChartResult) {
        return;
    }

    const selectedMaterials = selectedIds
        .map(id => getMaterial(id))
        .filter(Boolean);

    if (selectedMaterials.length === 0) {
        propertyChartResult.textContent = "請至少勾選一項材料以檢視視覺對比圖表。";
        return;
    }

    const metricsToShow = metricFilter === "all"
        ? CHART_METRICS
        : CHART_METRICS.filter(m => m.id === metricFilter);

    const cards = [];

    metricsToShow.forEach(metric => {
        const card = document.createElement("div");
        card.className = "chart-metric-card";

        const title = document.createElement("div");
        title.className = "chart-metric-title";
        title.textContent = metric.title;
        card.appendChild(title);

        const sub = document.createElement("div");
        sub.className = "chart-metric-sub";
        sub.textContent = metric.subtitle;
        card.appendChild(sub);

        const rowsData = selectedMaterials.map(mat => {
            const pMap = collectMaterialMeasuredMap(mat);
            let prop = null;
            for (const key of metric.keys) {
                if (pMap.has(key)) {
                    prop = pMap.get(key);
                    break;
                }
            }
            if (!prop) {
                for (const fk of metric.fallbackKeys) {
                    if (pMap.has(fk)) {
                        prop = pMap.get(fk);
                        break;
                    }
                }
            }

            if (!prop || String(prop.data_status || "").toLowerCase().includes("missing")) {
                return { material: mat, state: "missing", numeric: null, label: "未公開 / 缺漏（不推估）" };
            }

            if (isAiEstimatedForChart(prop)) {
                return {
                    material: mat,
                    state: "ai_estimated",
                    numeric: null,
                    label: "AI 預估・非實測（不推估）"
                };
            }

            const num = extractNumericForChart(prop);
            if (num === null) {
                return { material: mat, state: "missing", numeric: null, label: "未公開 / 缺漏（不推估）" };
            }

            const confirmed = isConfirmedPropertyForChart(prop);
            return {
                material: mat,
                state: confirmed ? "confirmed" : "unverified_published",
                numeric: num,
                prop,
                label: `${formatProperty(prop)}${prop.test_method ? ` (${prop.test_method})` : ""}${confirmed ? "" : " · 待複核"}`
            };
        });

        const maxVal = Math.max(
            1,
            ...rowsData
                .filter(r => (r.state === "confirmed" || r.state === "unverified_published") && r.numeric > 0)
                .map(r => r.numeric)
        );

        const rowHeight = 36;
        const svgWidth = 460;
        const svgHeight = rowsData.length * rowHeight + 8;
        const trackX = 56;
        const trackWidth = 175;

        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("viewBox", `0 0 ${svgWidth} ${svgHeight}`);
        svg.setAttribute("class", "chart-svg");
        svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", metric.title);

        rowsData.forEach((row, idx) => {
            const y = idx * rowHeight + 6;
            const g = document.createElementNS(SVG_NS, "g");

            const nameText = document.createElementNS(SVG_NS, "text");
            nameText.setAttribute("x", "2");
            nameText.setAttribute("y", String(y + 16));
            nameText.setAttribute("font-size", "12");
            nameText.setAttribute("font-weight", "700");
            nameText.setAttribute("fill", "#203d59");
            nameText.textContent = row.material.id;
            g.appendChild(nameText);

            if (row.state === "confirmed" || row.state === "unverified_published") {
                const bgTrack = document.createElementNS(SVG_NS, "rect");
                bgTrack.setAttribute("x", String(trackX));
                bgTrack.setAttribute("y", String(y + 3));
                bgTrack.setAttribute("width", String(trackWidth));
                bgTrack.setAttribute("height", "18");
                bgTrack.setAttribute("rx", "4");
                bgTrack.setAttribute("fill", "#eef3f8");
                g.appendChild(bgTrack);

                const barW = Math.max(8, Math.round((row.numeric / maxVal) * trackWidth));
                const bar = document.createElementNS(SVG_NS, "rect");
                bar.setAttribute("x", String(trackX));
                bar.setAttribute("y", String(y + 3));
                bar.setAttribute("width", String(barW));
                bar.setAttribute("height", "18");
                bar.setAttribute("rx", "4");
                bar.setAttribute("fill", metric.barColor);
                if (row.state === "unverified_published") {
                    bar.setAttribute("fill-opacity", "0.55");
                    bar.setAttribute("stroke", metric.barColor);
                    bar.setAttribute("stroke-dasharray", "3,2");
                }

                const tooltip = document.createElementNS(SVG_NS, "title");
                tooltip.textContent = `${row.material.id}: ${row.label}`;
                bar.appendChild(tooltip);
                g.appendChild(bar);

                const valText = document.createElementNS(SVG_NS, "text");
                valText.setAttribute("x", String(trackX + trackWidth + 8));
                valText.setAttribute("y", String(y + 16));
                valText.setAttribute("font-size", "10.5");
                valText.setAttribute("font-weight", "700");
                valText.setAttribute("fill", row.state === "confirmed" ? "#1f3b57" : "#92400e");
                valText.textContent = row.label;
                g.appendChild(valText);
            } else {
                const isAi = row.state === "ai_estimated";
                const missTrack = document.createElementNS(SVG_NS, "rect");
                missTrack.setAttribute("x", String(trackX));
                missTrack.setAttribute("y", String(y + 3));
                missTrack.setAttribute("width", String(trackWidth));
                missTrack.setAttribute("height", "18");
                missTrack.setAttribute("rx", "4");
                missTrack.setAttribute("fill", isAi ? "#fffbeb" : "#fff5f5");
                missTrack.setAttribute("stroke", isAi ? "#f59e0b" : "#fca5a5");
                missTrack.setAttribute("stroke-dasharray", "4,3");
                g.appendChild(missTrack);

                const missText = document.createElementNS(SVG_NS, "text");
                missText.setAttribute("x", String(trackX + 8));
                missText.setAttribute("y", String(y + 15.5));
                missText.setAttribute("font-size", "10.5");
                missText.setAttribute("font-weight", "700");
                missText.setAttribute("fill", isAi ? "#92400e" : "#991b1b");
                missText.textContent = row.label;
                g.appendChild(missText);
            }

            svg.appendChild(g);
        });

        card.appendChild(svg);
        cards.push(card);
    });

    propertyChartResult.replaceChildren(...cards);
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
    ["物性分類", "指標項目", ...selectedMaterials.map(m => `${m.id} (${m.type})`)].forEach(title => {
        const th = document.createElement("th");
        th.textContent = title;
        headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    // Sustainability & Recycling row
    const sustainRow = document.createElement("tr");
    sustainRow.appendChild(createCell("永續性指標"));
    sustainRow.appendChild(createCell("材料類型 / 回收製程 / PCR"));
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
        const pcrProp = pMap.get("post_consumer_recycled_content") || pMap.get("pcr_content") || pMap.get("recycled_content");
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
    gradeRow.appendChild(createCell("資料追溯性"));
    gradeRow.appendChild(createCell("商用牌號與原廠 TDS"));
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
 * Append inline Markdown tokens (**bold**, `code`, [label](url)) safely via DOM nodes.
 */
function appendFormattedInline(parentEl, text) {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parentEl.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }

        const token = match[0];
        if (token.startsWith("**") && token.endsWith("**")) {
            const strong = document.createElement("strong");
            strong.textContent = token.slice(2, -2);
            parentEl.appendChild(strong);
        } else if (token.startsWith("`") && token.endsWith("`")) {
            const code = document.createElement("code");
            code.textContent = token.slice(1, -1);
            parentEl.appendChild(code);
        } else if (token.startsWith("[")) {
            const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
            if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
                const a = document.createElement("a");
                a.href = linkMatch[2];
                a.target = "_blank";
                a.rel = "noopener noreferrer";
                a.textContent = linkMatch[1];
                parentEl.appendChild(a);
            } else {
                parentEl.appendChild(document.createTextNode(token));
            }
        }

        lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
        parentEl.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
}

/**
 * Safely render Markdown text into rich structured HTML DOM nodes (zero raw ### / **).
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
        const trimmed = rawLine.trim();
        if (!trimmed) {
            flushList();
            return;
        }
        if (trimmed === "---") {
            flushList();
            box.appendChild(document.createElement("hr"));
            return;
        }
        if (trimmed.includes("AI 輔助決策聲明")) {
            flushList();
            const banner = document.createElement("div");
            banner.className = "ai-disclaimer-banner";
            appendFormattedInline(banner, trimmed);
            box.appendChild(banner);
            return;
        }
        if (trimmed.startsWith("#### ")) {
            flushList();
            const h4 = document.createElement("h4");
            appendFormattedInline(h4, trimmed.slice(5));
            box.appendChild(h4);
            return;
        }
        if (trimmed.startsWith("### ")) {
            flushList();
            const h3 = document.createElement("h3");
            appendFormattedInline(h3, trimmed.slice(4));
            box.appendChild(h3);
            return;
        }
        if (trimmed.startsWith("## ")) {
            flushList();
            const h2 = document.createElement("h2");
            appendFormattedInline(h2, trimmed.slice(3));
            box.appendChild(h2);
            return;
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
            if (!currentList || currentList.tagName !== "UL") {
                flushList();
                currentList = document.createElement("ul");
            }
            const li = document.createElement("li");
            appendFormattedInline(li, trimmed.slice(2));
            currentList.appendChild(li);
            return;
        }
        const orderedMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
        if (orderedMatch) {
            if (!currentList || currentList.tagName !== "OL") {
                flushList();
                currentList = document.createElement("ol");
            }
            const li = document.createElement("li");
            appendFormattedInline(li, orderedMatch[1]);
            currentList.appendChild(li);
            return;
        }

        flushList();
        const p = document.createElement("p");
        appendFormattedInline(p, trimmed);
        box.appendChild(p);
    });

    flushList();
    return box;
}

/**
 * Call POST /api/ai/recommend and render ranked candidates, warnings, report, and citations.
 */
let isAiRecommendationSubmitting = false;

function applyRecommendedMaterialsToWorkbench(recommendedIds, queryText = "") {
    const validIds = recommendedIds.filter(id => materials.some(m => m.id === id));
    if (validIds.length === 0) return;

    if (multiCompareCheckboxes) {
        multiCompareCheckboxes.querySelectorAll("input[type='checkbox']").forEach(cb => {
            cb.checked = validIds.includes(cb.value);
        });
    }
    renderPropertyComparisonChart(validIds, activeChartMetric);
    renderMultiMaterialComparison(validIds);

    if (materialASelect && validIds[0]) materialASelect.value = validIds[0];
    if (materialBSelect && validIds[1]) {
        materialBSelect.value = validIds[1];
    } else if (materialBSelect && validIds[0]) {
        const alt = materials.find(m => m.id !== validIds[0]);
        if (alt) materialBSelect.value = alt.id;
    }
    if (typeof updateOverview === "function") updateOverview();
    if (typeof analyzeMaterials === "function" && materialASelect?.value && materialBSelect?.value && materialASelect.value !== materialBSelect.value) {
        analyzeMaterials();
    }

    const scenSel = document.getElementById("mi-v4-scenario");
    if (scenSel && queryText) {
        if (/食品|飲|餐|奶瓶|廚|烘焙|包裝|food|fda|eu/i.test(queryText)) {
            scenSel.value = "food";
        } else if (/高溫|耐熱|140|150|200|heat|hdt|peek/i.test(queryText)) {
            scenSel.value = "heat";
        }
    }
}

async function runAiRecommendation(queryText) {
    if (isAiRecommendationSubmitting) return;
    const query = (queryText || "").trim();
    if (!query) {
        aiReportResult.textContent = "請先輸入工況或風險文字描述（例如：需耐 100°C 熱水清洗且符合食品接觸法規）。";
        return;
    }

    if (aiQueryInput && aiQueryInput.value !== query) aiQueryInput.value = query;
    const riskBarInput = document.getElementById("mi-v4-risk-query");
    if (riskBarInput && riskBarInput.value !== query) riskBarInput.value = query;

    isAiRecommendationSubmitting = true;
    aiSearchButton.disabled = true;
    aiSearchButton.textContent = "AI 風險評估中…";
    aiReportResult.textContent = "正在透過 Gemini 可追溯引擎拆解工況風險並核對 14 大高分子原廠 TDS…";

    try {
        const res = await fetch(API_AI_MATCH_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query })
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.detail || `HTTP ${res.status}`);
        }
        renderAiReportResult(data, query);
    } catch (err) {
        aiReportResult.textContent = `AI 風險評估連線異常（${err.message}），請稍後再試或檢查後端服務狀態。`;
    } finally {
        isAiRecommendationSubmitting = false;
        aiSearchButton.disabled = false;
        aiSearchButton.textContent = "執行 AI 風險評估與選材";
    }
}

function createAiFeedbackWidget(queryStr, reportData) {
    const box = document.createElement("div");
    box.style.cssText = "margin-top:16px;padding:12px 14px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;display:flex;flex-direction:column;gap:8px;";

    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;";

    const title = document.createElement("span");
    title.style.cssText = "font-size:0.88rem;font-weight:700;color:#1e293b;";
    title.textContent = "工程師評估回饋：此份 AI 推薦與風險判讀是否準確？";
    row.appendChild(title);

    const btnGroup = document.createElement("div");
    btnGroup.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.style.cssText = "padding:5px 12px;border-radius:6px;border:1px solid #10b981;background:#ecfdf5;color:#065f46;font-size:0.84rem;font-weight:600;cursor:pointer;";
    upBtn.textContent = "👍 推薦準確";

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.style.cssText = "padding:5px 12px;border-radius:6px;border:1px solid #f59e0b;background:#fffbeb;color:#92400e;font-size:0.84rem;font-weight:600;cursor:pointer;";
    downBtn.textContent = "👎 條件不符";

    btnGroup.appendChild(upBtn);
    btnGroup.appendChild(downBtn);
    row.appendChild(btnGroup);
    box.appendChild(row);

    const statusMsg = document.createElement("div");
    statusMsg.style.cssText = "font-size:0.82rem;color:#475569;";

    const saveFeedback = (rating, note = "") => {
        try {
            const key = "mi_ai_feedback_logs";
            const logs = JSON.parse(localStorage.getItem(key) || "[]");
            logs.unshift({
                timestamp: new Date().toISOString(),
                query: queryStr || (aiQueryInput ? aiQueryInput.value.trim() : ""),
                engine: reportData?.engine || reportData?.engine_mode || "unknown",
                rating,
                note
            });
            localStorage.setItem(key, JSON.stringify(logs.slice(0, 50)));
            upBtn.disabled = true;
            downBtn.disabled = true;
            statusMsg.style.color = "#0f766e";
            statusMsg.textContent = `已記錄您的評估回饋（${rating === "positive" ? "推薦準確" : "條件不符"}，累計 ${Math.min(logs.length, 50)} 筆本地稽核紀錄），將納入人工覆核參考。`;
        } catch {
            statusMsg.textContent = "感謝您的評估回饋！";
        }
    };

    upBtn.addEventListener("click", () => saveFeedback("positive"));

    downBtn.addEventListener("click", () => {
        if (box.querySelector(".mi-fb-detail")) return;
        const detail = document.createElement("div");
        detail.className = "mi-fb-detail";
        detail.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;";

        const inp = document.createElement("input");
        inp.type = "text";
        inp.maxLength = 150;
        inp.placeholder = "簡述偏差原因（例如：耐熱溫度門檻不符、需特定認證牌號）...";
        inp.style.cssText = "flex:1;min-width:220px;padding:5px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:0.83rem;";

        const sendBtn = document.createElement("button");
        sendBtn.type = "button";
        sendBtn.style.cssText = "padding:5px 12px;border-radius:6px;border:none;background:#0f172a;color:#fff;font-size:0.83rem;font-weight:600;cursor:pointer;";
        sendBtn.textContent = "送出偏差回報";
        sendBtn.addEventListener("click", () => {
            saveFeedback("negative", inp.value.trim());
            detail.remove();
        });

        detail.appendChild(inp);
        detail.appendChild(sendBtn);
        box.appendChild(detail);
    });

    box.appendChild(statusMsg);
    return box;
}

function renderAiReportResult(data, queryText = "") {
    const container = document.createElement("div");
    container.className = "ai-report-container";

    const metaBar = document.createElement("div");
    metaBar.className = "ai-meta-bar";

    const engineBadge = document.createElement("span");
    const isGemini = data.engine === "gemini-llm";
    engineBadge.className = `badge ${isGemini ? "engine-badge-ollama" : "engine-badge-fallback"}`;
    engineBadge.textContent = isGemini
        ? `Gemini AI 可追溯風控引擎 (${data.model || "gemini"})`
        : `本地確定性 TDS 風控備援引擎${data.reason ? `（${data.reason}）` : ""}`;
    metaBar.appendChild(engineBadge);

    const reqTags = Array.isArray(data.interpreted_requirements) ? data.interpreted_requirements : [];
    reqTags.forEach(tag => {
        const pill = document.createElement("span");
        pill.className = "condition-pill";
        pill.textContent = `風險因子：${tag}`;
        metaBar.appendChild(pill);
    });
    container.appendChild(metaBar);

    if (Array.isArray(data.red_flags) && data.red_flags.length > 0) {
        const flagBox = document.createElement("div");
        flagBox.className = "ai-warnings-box";
        flagBox.style.cssText = "background:#fef2f2;border:1px solid #fca5a5;color:#991b1b;padding:12px 14px;border-radius:10px;margin:10px 0;";
        const fTitle = document.createElement("h3");
        fTitle.style.color = "#b91c1c";
        fTitle.textContent = "法規與安全紅燈攔截警示 (Hard Compliance Gate)";
        flagBox.appendChild(fTitle);

        const fList = document.createElement("ul");
        data.red_flags.forEach(msg => {
            const li = document.createElement("li");
            li.textContent = msg;
            fList.appendChild(li);
        });
        flagBox.appendChild(fList);
        container.appendChild(flagBox);
    }

    if (data.engineering_summary) {
        const sumBox = document.createElement("div");
        sumBox.style.cssText = "background:#f8fafc;border-left:4px solid #2563eb;padding:10px 14px;border-radius:6px;margin:10px 0;color:#1e293b;";
        const sLabel = document.createElement("strong");
        sLabel.textContent = "AI 工程風險評估總結：";
        sumBox.appendChild(sLabel);
        sumBox.appendChild(document.createTextNode(data.engineering_summary));
        container.appendChild(sumBox);
    }

    const recs = Array.isArray(data.recommendations) ? data.recommendations : [];
    const safeRecIds = recs.filter(r => r.status !== "blocked" && Number(r.score) > 0).map(r => r.material_id);

    if (safeRecIds.length > 0) {
        const syncBtn = document.createElement("button");
        syncBtn.type = "button";
        syncBtn.className = "analyze-button";
        syncBtn.style.cssText = "margin:6px 0 14px 0;background:#0f766e;";
        syncBtn.textContent = `一鍵套用推薦材料（${safeRecIds.join("、")}）至比較圖表與風險評估表`;
        syncBtn.addEventListener("click", () => {
            applyRecommendedMaterialsToWorkbench(safeRecIds, queryText);
            syncBtn.textContent = `已套用 ${safeRecIds.join("、")} 至比較圖表與評估表 ✓`;
            document.getElementById("propertyChartResult")?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
        container.appendChild(syncBtn);
    }

    if (recs.length > 0) {
        const grid = document.createElement("div");
        grid.className = "ai-rank-grid";

        recs.forEach((rec, idx) => {
            const isBlocked = rec.status === "blocked" || Number(rec.score) === 0;
            const card = document.createElement("div");
            card.className = "ai-rank-card";
            if (isBlocked) {
                card.style.cssText = "border:1.5px solid #ef4444;background:#fef2f2;";
            }

            const header = document.createElement("div");
            header.className = "ai-rank-header";

            const title = document.createElement("div");
            title.className = "ai-rank-title";
            title.textContent = isBlocked
                ? `[紅燈禁用] ${rec.material_id} — ${rec.material_name || ""}`
                : `#${idx + 1} ${rec.material_id} — ${rec.material_name || ""}（適配度 ${rec.score} 分）`;
            header.appendChild(title);

            const gradeBadge = document.createElement("span");
            gradeBadge.className = `badge ${isBlocked ? "badge-recycled" : "badge-virgin"}`;
            gradeBadge.textContent = rec.grade || (isBlocked ? "BLOCKED" : "RECOMMENDED");
            header.appendChild(gradeBadge);
            card.appendChild(header);

            if (rec.key_specs) {
                const sub = document.createElement("div");
                sub.className = "ai-rank-sub";
                sub.textContent = `原廠實測關鍵規格：${rec.key_specs}`;
                card.appendChild(sub);
            }

            if (rec.rationale) {
                const rat = document.createElement("p");
                rat.style.cssText = "margin:8px 0;font-size:0.9rem;line-height:1.5;";
                rat.textContent = rec.rationale;
                card.appendChild(rat);
            }

            if (Array.isArray(rec.missing_warnings) && rec.missing_warnings.length > 0) {
                const uTitle = document.createElement("strong");
                uTitle.textContent = "TDS 缺漏未公開項目（可追溯不推估）：";
                card.appendChild(uTitle);

                const uUl = document.createElement("ul");
                uUl.className = "ai-criteria-list";
                rec.missing_warnings.forEach(w => {
                    const li = document.createElement("li");
                    li.textContent = w;
                    uUl.appendChild(li);
                });
                card.appendChild(uUl);
            }

            const detailLink = document.createElement("a");
            detailLink.className = "cell-action-link";
            detailLink.href = `material.html?id=${encodeURIComponent(rec.material_id)}`;
            detailLink.textContent = "檢視原廠 TDS 完整規格與法規溯源 →";
            card.appendChild(detailLink);

            grid.appendChild(card);
        });
        container.appendChild(grid);
    }

    container.appendChild(createAiFeedbackWidget(typeof queryText === "string" ? queryText : "", data));
    aiReportResult.replaceChildren(container);
    // 同步將風險評估情境對齊查詢語意
    applyRecommendedMaterialsToWorkbench(safeRecIds, queryText);
}

function hydrateHomepageAiApplyPayload() {
    const params = new URLSearchParams(window.location.search);
    const shouldApply = params.get("apply") === "1";
    const urlQuery = (params.get("q") || "").trim();
    const urlMats = (params.get("materials") || "").split(",").map(s => s.trim()).filter(Boolean);

    let stored = null;
    try {
        const raw = localStorage.getItem("mi_ai_apply_payload");
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && (!parsed.ts || Date.now() - parsed.ts < 600000)) {
                stored = parsed;
            }
        }
    } catch (e) {}

    if (!shouldApply && !stored) return;

    let attempts = 0;
    const timer = setInterval(() => {
        attempts += 1;
        if (Array.isArray(materials) && materials.length > 0) {
            clearInterval(timer);
            const q = (stored && stored.query) || urlQuery;
            if (q && aiQueryInput) aiQueryInput.value = q;
            const riskInp = document.getElementById("mi-v4-risk-query");
            if (q && riskInp) riskInp.value = q;

            if (stored && stored.data && Array.isArray(stored.data.recommendations)) {
                renderAiReportResult(stored.data, q);
                try { localStorage.removeItem("mi_ai_apply_payload"); } catch (e) {}
            } else if (urlMats.length > 0) {
                applyRecommendedMaterialsToWorkbench(urlMats, q);
                if (q) runAiRecommendation(q);
            }

            const targetEl = params.get("focus") === "risk"
                ? document.getElementById("aiReportResult")
                : document.getElementById("propertyChartResult");
            if (targetEl) {
                setTimeout(() => targetEl.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
            }
        } else if (attempts > 40) {
            clearInterval(timer);
        }
    }, 150);
}

window.addEventListener("mi-apply-ai-payload", (e) => {
    const detail = e && e.detail;
    if (!detail || !detail.data) return;
    if (detail.query && aiQueryInput) aiQueryInput.value = detail.query;
    renderAiReportResult(detail.data, detail.query || "");
});

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrateHomepageAiApplyPayload);
} else {
    hydrateHomepageAiApplyPayload();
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

if (chartMetricTabs) {
    chartMetricTabs.querySelectorAll(".chart-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            chartMetricTabs.querySelectorAll(".chart-tab").forEach(t => t.classList.remove("active"));
            tab.classList.add("active");
            activeChartMetric = tab.getAttribute("data-metric") || "all";
            renderPropertyComparisonChart(getSelectedMultiMaterialIds(), activeChartMetric);
        });
    });
}

/**
 * Initialize application.
 */
loadMaterials();


;(() => {
  function escapeHtml(unsafe) {
    if (unsafe === null || unsafe === undefined) return "";
    return String(unsafe)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function injectPrintV4Styles() {
    if (document.getElementById("mi-print-v4-style")) return;
    const style = document.createElement("style");
    style.id = "mi-print-v4-style";
    style.textContent = `
      .mi-print-only { display: none; }
      @media print {
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        body { background: #ffffff !important; color: #0f172a !important; font-size: 10pt; line-height: 1.45; }
        header, nav, .demo-role-switcher, .no-print, button, .btn, footer,
        input[type="text"], input[type="search"], select, .filter-bar, .preset-bar {
          display: none !important;
        }
        .mi-print-only { display: block !important; }
        .mi-print-section {
          margin-bottom: 14px !important;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .card, section, .chart-container, .ai-report-box, .ai-disclaimer-banner {
          box-shadow: none !important;
          border: 1px solid #cbd5e1 !important;
          break-inside: avoid;
          page-break-inside: avoid;
          margin-bottom: 12px !important;
        }
        table { width: 100% !important; border-collapse: collapse !important; font-size: 8.8pt; }
        th, td { border: 1px solid #94a3b8 !important; padding: 5px 7px !important; }
        tr { break-inside: avoid; page-break-inside: avoid; }
      }
    `;
    document.head.appendChild(style);
  }

  function getActiveLang() {
    return (window.MI_I18N && window.MI_I18N.getLang()) || localStorage.getItem("mi_lang") || "zh";
  }

  function analyzeCurrentComparison(mainEl, appScenario, lang) {
    const rawText = mainEl.innerText || "";
    const tables = Array.from(mainEl.querySelectorAll("table"));
    let missingCount = 0;
    let verifiedCount = 0;

    tables.forEach((tbl) => {
      Array.from(tbl.querySelectorAll("td")).forEach((td) => {
        const txt = (td.textContent || "").trim();
        if (!txt) return;
        if (/MISSING|未公開|缺漏/i.test(txt)) {
          missingCount += 1;
        } else if (/\d+(?:\.\d+)?\s*(?:MPa|GPa|°C|℃|%|g\/cm|kJ\/m|J\/m|g\/10|dl\/g)/i.test(txt)) {
          verifiedCount += 1;
        }
      });
    });

    const hasRpp = /\brPP\b|Borcycle/i.test(rawText);
    const hasPet = /\bPET\b|Tairilin|Arnite|RAMAPET/i.test(rawText);
    const hasRpet = /\brPET\b|TopGreen/i.test(rawText);
    const hasPa = /\bPA6\b|\bPA66\b|Ultramid/i.test(rawText);
    const hasPla = /\bPLA\b|Ingeo/i.test(rawText);

    const complianceAlerts = [];
    if (appScenario === "food") {
      if (hasRpp) {
        complianceAlerts.push({
          level: "FAIL",
          text: lang === "en"
            ? "[COMPLIANCE HARD GATE FAIL] Borealis Borcycle™ rPP: Official TDS explicitly prohibits food, beverage, potable water, and medical contact. Strictly disqualified."
            : "【法規紅燈攔截】Borealis Borcycle™ rPP：原廠 TDS 明確禁止用於食品、飲料、飲用水接觸及醫療應用，本專案嚴禁選用。"
        });
      }
      if (hasPet) {
        complianceAlerts.push({
          level: "PASS",
          text: lang === "en"
            ? "[COMPLIANCE PASS] Virgin PET grades (e.g., Tairilin® 3842 / Arnite® A04 900) comply with FDA 21 CFR 177.1630 & EU food-contact regulations."
            : "【法規合規通過】原生 PET 牌號（如南亞 Tairilin® 3842 / Envalior Arnite® A04 900）符合 FDA 21 CFR 177.1630 與歐盟食品接觸規範。"
        });
      }
      if (hasRpet) {
        complianceAlerts.push({
          level: "WARN",
          text: lang === "en"
            ? "[CONDITIONAL PASS] Food-grade rPET (e.g., TopGreen® rPET) requires batch-specific FDA LNO / EFSA compliance certificates."
            : "【合規條件審查】食品級 rPET（如遠東新 TopGreen® rPET）須逐批檢附 FDA LNO / EFSA 認證與 COA 方可接觸食品。"
        });
      }
      if (hasPla) {
        complianceAlerts.push({
          level: "WARN",
          text: lang === "en"
            ? "[THERMAL LIMITATION] Bio-based PLA (Ingeo™ 4043D) is approved for cold food/drink only (HDT ~55°C); unsuitable for hot liquids."
            : "【耐熱邊界警示】生質 PLA（Ingeo™ 4043D）僅適用於冷飲與冷食接觸（HDT 約 55°C），嚴禁盛裝熱飲。"
        });
      }
    } else if (appScenario === "heat") {
      complianceAlerts.push({
        level: "WARN",
        text: lang === "en"
          ? "[THERMAL AUDIT] Prioritize HDT (1.80 MPa) and Tm comparisons; verify ISO 75 / ISO 11357 vs. ASTM test conditions before sign-off."
          : "【高溫工況檢核】請優先比對熱變形溫度 (HDT 1.80 MPa) 與熔點 (Tm)，並確認測試標準（ISO 75 / ISO 11357 vs. ASTM）是否一致。"
      });
    } else {
      complianceAlerts.push({
        level: "PASS",
        text: lang === "en"
          ? "[STANDARD AUDIT] No regulatory disqualification triggered for general industrial enclosures; optimize stiffness-to-impact trade-off."
          : "【一般結構件檢核】目前比對材料無特定法規禁令，建議依剛性模數、耐衝擊性與再生料比例進行權衡。"
      });
    }

    const validationActions = [];
    if (missingCount > 0) {
      validationActions.push(
        lang === "en"
          ? `[LAB TESTING REQUIRED] ${missingCount} property cells are marked MISSING (not reported in TDS; zero AI fabrication). Schedule third-party lab testing prior to tooling release.`
          : `【缺值補測任務】目前比對表含 ${missingCount} 項 MISSING（原廠未公開實測值，系統嚴格不推估），開模前須委外第三方實驗室補測確認。`
      );
    }
    if (hasPet || hasRpet) {
      validationActions.push(
        lang === "en"
          ? "[PET DRYING CONTROL] Maintain desiccant dryer dew point at -40°C (160–170°C for 4–6 hrs) to prevent hydrolytic degradation and acetaldehyde (AA) spike."
          : "【PET / rPET 乾燥管控】成型前須確保除濕乾燥機露點達 -40°C（160–170°C 乾燥 4–6 小時），防止水解脆化與乙醛 (AA) 超標。"
      );
    }
    if (hasPa) {
      validationActions.push(
        lang === "en"
          ? "[POLYAMIDE MOISTURE CONDITIONING] PA6/PA66 stiffness drops significantly from Dry-as-Molded (DAM) to 50% RH conditioned state; verify FEA safety factors using conditioned modulus."
          : "【尼龍吸濕折減核算】PA6 / PA66 由射出乾態 (DAM) 達 50% RH 吸濕平衡後模數顯著下降，結構安全係數須採調濕態數據核算。"
      );
    }
    if (hasRpp) {
      validationActions.push(
        lang === "en"
          ? "[PCR BATCH CONSISTENCY] Post-consumer rPP exhibits lot-to-lot MFR, color, and odor variance; enforce incoming COA inspection and T1 shrinkage checks."
          : "【rPP 批次穩定性管控】消費後再生聚丙烯批次間可能存在色差、氣味與 MFR 波動，須執行進料 COA 檢驗與首件尺寸收縮率抽檢。"
      );
    }
    if (validationActions.length === 0) {
      validationActions.push(
        lang === "en"
          ? "[T1 MOLDING TRIAL] Conduct T1 injection molding trials within manufacturer melt/mold temperature windows and archive batch COA."
          : "【標準試模驗證】依據原廠 TDS 建議熔溫與模溫視窗進行首件試模（T1），並留存出廠檢驗報告 (COA)。"
      );
    }

    const sources = lang === "en"
      ? [
          "Nan Ya Plastics Tairilin® PET 3842 Official TDS — Bottle Grade Copolyester (IV 0.840 dl/g, JIS K-5101 / ASTM D3418)",
          "Envalior Arnite® A04 900 Official TDS — Injection Grade Crystalline PET (ISO 1183 / ISO 527-1,-2)",
          "Borealis Borcycle™ XPF1011SY-90 / GD3600SY Official TDS — PCR PP (ISO 1183-1 / ISO 527-2 / EN 15343)",
          "CHIMEI POLYLAC® PA-757 / PA-765A & Covestro Makrolon® 2407 / BASF Ultramid® B3S / Victrex® PEEK 450G Official TDS"
        ]
      : [
          "南亞塑膠 Tairilin® PET 3842 官方技術規格書 (TDS) — 瓶級共聚酯 (IV 0.840 dl/g, JIS K-5101 / ASTM D3418)",
          "Envalior Arnite® A04 900 官方技術規格書 (TDS) — 射出級結晶 PET (ISO 1183 / ISO 527-1,-2)",
          "Borealis Borcycle™ XPF1011SY-90 / GD3600SY 官方技術規格書 (TDS) — 消費後再生 PP (ISO 1183-1 / ISO 527-2 / EN 15343)",
          "奇美 POLYLAC® PA-757 / PA-765A、Covestro Makrolon® 2407、BASF Ultramid® B3S、Victrex® PEEK 450G 官方 TDS"
        ];

    return { verifiedCount, missingCount, complianceAlerts, validationActions, sources };
  }

  function initEngineeringPdfReportV4() {
    const main = document.querySelector("main") || document.body;
    if (!main || document.getElementById("mi-export-v4-bar")) return;

    injectPrintV4Styles();

    const bar = document.createElement("div");
    bar.id = "mi-export-v4-bar";
    bar.className = "no-print";
    bar.style.cssText = "display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin:12px 0 16px 0;padding:12px 14px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;";

    bar.innerHTML = `
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:10px;">
        <label id="mi-v4-proj-lbl" for="mi-v4-proj" style="font-size:0.85rem;font-weight:700;color:#1e293b;">報告專案案號：</label>
        <input id="mi-v4-proj" type="text" value="PRJ-2026-01 食品級冷飲杯再生料替代評估" style="min-width:250px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:0.85rem;background:#fff;" />
        <label for="mi-v4-risk-query" style="font-size:0.85rem;font-weight:700;color:#1e293b;">工況風險描述：</label>
        <input id="mi-v4-risk-query" type="text" placeholder="輸入風險條件由 AI 推薦材料（如：耐高溫水洗、食品接觸）..." style="min-width:260px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:0.85rem;background:#fff;" />
        <button id="mi-v4-risk-btn" type="button" style="background:#2563eb;color:#ffffff;border:none;border-radius:6px;padding:6px 12px;font-weight:600;font-size:0.83rem;cursor:pointer;">AI 風險推薦</button>
        <label id="mi-v4-scen-lbl" for="mi-v4-scenario" style="font-size:0.85rem;font-weight:700;color:#1e293b;">法規檢核情境：</label>
        <select id="mi-v4-scenario" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:0.85rem;background:#fff;">
          <option value="food">食品／飲料直接接觸 (FDA / EU 紅燈攔截)</option>
          <option value="general">一般工業／機構外殼 (標準工程選材)</option>
          <option value="heat">高溫耐熱結構件 (Tm / HDT 重點檢核)</option>
        </select>
      </div>
      <button id="mi-v4-export-btn" type="button" style="background:#0f172a;color:#ffffff;border:none;border-radius:8px;padding:8px 16px;font-weight:600;font-size:0.88rem;cursor:pointer;box-shadow:0 2px 6px rgba(15,23,42,0.16);">
        匯出 8 章節正式工程報告 (PDF)
      </button>
    `;

    const topPrintBlock = document.createElement("div");
    topPrintBlock.id = "mi-v4-print-top";
    topPrintBlock.className = "mi-print-only";

    const bottomPrintBlock = document.createElement("div");
    bottomPrintBlock.id = "mi-v4-print-bottom";
    bottomPrintBlock.className = "mi-print-only";

    main.insertBefore(topPrintBlock, main.firstChild);
    main.insertBefore(bar, topPrintBlock.nextSibling);
    main.appendChild(bottomPrintBlock);

    function syncControlBarLang(lang) {
      const projInput = document.getElementById("mi-v4-proj");
      const scenSel = document.getElementById("mi-v4-scenario");
      const btn = document.getElementById("mi-v4-export-btn");
      const projLbl = document.getElementById("mi-v4-proj-lbl");
      const scenLbl = document.getElementById("mi-v4-scen-lbl");

      if (lang === "en") {
        if (projLbl) projLbl.textContent = "Project ID / Part:";
        if (scenLbl) scenLbl.textContent = "Compliance Gate:";
        if (projInput && projInput.value === "PRJ-2026-01 食品級冷飲杯再生料替代評估") {
          projInput.value = "PRJ-2026-01 Food-Grade Cold Cup PCR Material Evaluation";
        }
        if (scenSel) {
          scenSel.options[0].text = "Direct Food / Beverage Contact (FDA / EU Hard Gate)";
          scenSel.options[1].text = "General Industrial / Enclosure (Standard Engineering)";
          scenSel.options[2].text = "High-Temperature Structural Part (Tm / HDT Focus)";
        }
        if (btn) btn.textContent = "Export 8-Chapter Engineering Report (PDF)";
      } else {
        if (projLbl) projLbl.textContent = "報告專案案號：";
        if (scenLbl) scenLbl.textContent = "法規檢核情境：";
        if (projInput && projInput.value === "PRJ-2026-01 Food-Grade Cold Cup PCR Material Evaluation") {
          projInput.value = "PRJ-2026-01 食品級冷飲杯再生料替代評估";
        }
        if (scenSel) {
          scenSel.options[0].text = "食品／飲料直接接觸 (FDA / EU 紅燈攔截)";
          scenSel.options[1].text = "一般工業／機構外殼 (標準工程選材)";
          scenSel.options[2].text = "高溫耐熱結構件 (Tm / HDT 重點檢核)";
        }
        if (btn) btn.textContent = "匯出 8 章節正式工程報告 (PDF)";
      }
    }

    syncControlBarLang(getActiveLang());
    window.addEventListener("mi-lang-change", (e) => syncControlBarLang(e.detail.lang));

    const riskBtn = document.getElementById("mi-v4-risk-btn");
    const riskInp = document.getElementById("mi-v4-risk-query");
    if (riskBtn && riskInp) {
      const triggerRiskAi = () => {
        const q = riskInp.value.trim();
        if (!q) return;
        runAiRecommendation(q);
        document.getElementById("aiReportResult")?.scrollIntoView({ behavior: "smooth", block: "start" });
      };
      riskBtn.addEventListener("click", triggerRiskAi);
      riskInp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); triggerRiskAi(); } });
    }

    document.getElementById("mi-v4-export-btn").addEventListener("click", () => {
      const lang = getActiveLang();
      const now = new Date();
      const ymd = now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, "0") +
        String(now.getDate()).padStart(2, "0");
      const hm = String(now.getHours()).padStart(2, "0") + String(now.getMinutes()).padStart(2, "0");
      const docId = `MAT-EVAL-${ymd}-${hm}`;
      const dateStr = now.toLocaleString(lang === "en" ? "en-US" : "zh-TW");

      const projName = (document.getElementById("mi-v4-proj").value || "").trim() ||
        (lang === "en" ? "Untitled Engineering Evaluation" : "未命名工程選材專案");
      const scenarioEl = document.getElementById("mi-v4-scenario");
      const scenarioVal = scenarioEl.value;
      const scenarioLabel = scenarioEl.options[scenarioEl.selectedIndex].text;

      const audit = analyzeCurrentComparison(main, scenarioVal, lang);
      const hasFail = audit.complianceAlerts.some((a) => a.level === "FAIL");

      if (lang === "en") {
        topPrintBlock.innerHTML = `
          <div class="mi-print-section" style="border-bottom:2px solid #0f172a;padding-bottom:10px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
              <div>
                <div style="font-size:8.5pt;font-weight:700;color:#2563eb;letter-spacing:0.5px;">CHAPTER 1 · DOCUMENT CONTROL HEADER</div>
                <strong style="font-size:15pt;color:#0f172a;">Material Intelligence Engineering Selection Report</strong>
                <div style="font-size:9.5pt;color:#1e293b;margin-top:5px;">
                  <strong>Project &amp; Component:</strong> ${escapeHtml(projName)}
                </div>
              </div>
              <div style="text-align:right;font-size:8.5pt;color:#334155;line-height:1.5;">
                <div><strong>Document ID:</strong> ${escapeHtml(docId)}</div>
                <div><strong>Export Date:</strong> ${escapeHtml(dateStr)}</div>
                <div><strong>Governance:</strong> TDS-Grounded (MISSING Unestimated)</div>
              </div>
            </div>
          </div>
          <div class="mi-print-section" style="border:1px solid #94a3b8;border-radius:6px;padding:9px 12px;background:#f8fafc;">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:5px;">
              Chapter 2: Executive Decision &amp; Regulatory Compliance Hard Gate
            </div>
            <ul style="margin:0 0 0 18px;padding:0;font-size:8.8pt;line-height:1.5;">
              ${audit.complianceAlerts.map((a) => `<li style="color:${a.level === "FAIL" ? "#b91c1c" : a.level === "PASS" ? "#15803d" : "#92400e"};">${escapeHtml(a.text)}</li>`).join("")}
            </ul>
          </div>
          <div class="mi-print-section">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:5px;">
              Chapter 3: Design Requirements &amp; Engineering Governance Matrix
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:8.5pt;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="text-align:left;width:24%;">Evaluation Dimension</th>
                  <th style="text-align:left;width:44%;">Engineering Threshold &amp; Baseline</th>
                  <th style="text-align:left;width:32%;">System Audit Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Regulatory &amp; Contact Safety</strong></td>
                  <td>${escapeHtml(scenarioLabel)}</td>
                  <td>${hasFail ? "HARD GATE TRIGGERED (See Ch. 2)" : "Meets Baseline Scenario Gate"}</td>
                </tr>
                <tr>
                  <td><strong>Test Standard Traceability</strong></td>
                  <td>Explicit ISO / ASTM / JIS tagging; no blind 1:1 cross-standard conversion</td>
                  <td>Standard Traceability Active</td>
                </tr>
                <tr>
                  <td><strong>Data Integrity Governance</strong></td>
                  <td>Strict isolation between verified TDS values and MISSING fields</td>
                  <td>Verified: ${audit.verifiedCount} | MISSING: ${audit.missingCount}</td>
                </tr>
              </tbody>
            </table>
          </div>
        `;

        bottomPrintBlock.innerHTML = `
          <div class="mi-print-section" style="border:1px solid #94a3b8;border-radius:6px;padding:9px 12px;background:#fffbeb;margin-top:14px;">
            <div style="font-size:9pt;font-weight:700;color:#92400e;margin-bottom:5px;">
              Chapter 6: Engineering Risk Assessment &amp; T1 Validation Action Plan
            </div>
            <ol style="margin:0 0 0 18px;padding:0;font-size:8.8pt;color:#1e293b;line-height:1.5;">
              ${audit.validationActions.map((act) => `<li>${escapeHtml(act)}</li>`).join("")}
            </ol>
          </div>
          <div class="mi-print-section" style="border:1px solid #cbd5e1;border-radius:6px;padding:9px 12px;">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:4px;">
              Chapter 7: Official TDS Traceability &amp; TDS-Grounded Audit Trail
            </div>
            <ol style="margin:0 0 6px 18px;padding:0;font-size:8.3pt;color:#334155;line-height:1.45;">
              ${audit.sources.map((src) => `<li>${escapeHtml(src)}</li>`).join("")}
            </ol>
            <div style="font-size:8pt;color:#475569;border-top:1px dashed #cbd5e1;padding-top:5px;">
              <strong>Engineering Disclaimer:</strong> Reported properties represent manufacturer TDS typical values. Mass production release requires lot-specific Certificate of Analysis (COA) verification and T1 molding validation.
            </div>
          </div>
          <div class="mi-print-section">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:5px;">
              Chapter 8: Cross-Functional Engineering Sign-off (ISO 9001 / IATF 16949)
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:8.5pt;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="width:33.3%;text-align:left;">R&amp;D Mechanical Engineer</th>
                  <th style="width:33.3%;text-align:left;">Material / QA Lab Reviewer</th>
                  <th style="width:33.3%;text-align:left;">Project Manager Approval</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="height:44px;vertical-align:bottom;color:#64748b;">Signature / Date:</td>
                  <td style="height:44px;vertical-align:bottom;color:#64748b;">Signature / Date:</td>
                  <td style="height:44px;vertical-align:bottom;color:#64748b;">Signature / Date:</td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      } else {
        topPrintBlock.innerHTML = `
          <div class="mi-print-section" style="border-bottom:2px solid #0f172a;padding-bottom:10px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
              <div>
                <div style="font-size:8.5pt;font-weight:700;color:#2563eb;letter-spacing:0.5px;">CHAPTER 1 · DOCUMENT CONTROL HEADER</div>
                <strong style="font-size:15pt;color:#0f172a;">Material Intelligence 工程選材評估報告</strong>
                <div style="font-size:9.5pt;color:#1e293b;margin-top:5px;">
                  <strong>專案名稱與應用零件：</strong>${escapeHtml(projName)}
                </div>
              </div>
              <div style="text-align:right;font-size:8.5pt;color:#334155;line-height:1.5;">
                <div><strong>文件編號：</strong>${escapeHtml(docId)}</div>
                <div><strong>匯出日期：</strong>${escapeHtml(dateStr)}</div>
                <div><strong>資料治理原則：</strong>可追溯標記（MISSING 不推估）</div>
              </div>
            </div>
          </div>
          <div class="mi-print-section" style="border:1px solid #94a3b8;border-radius:6px;padding:9px 12px;background:#f8fafc;">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:5px;">
              第二章：決策摘要與法規紅燈攔截（Executive Decision &amp; Compliance Hard Gate）
            </div>
            <ul style="margin:0 0 0 18px;padding:0;font-size:8.8pt;line-height:1.5;">
              ${audit.complianceAlerts.map((a) => `<li style="color:${a.level === "FAIL" ? "#b91c1c" : a.level === "PASS" ? "#15803d" : "#92400e"};">${escapeHtml(a.text)}</li>`).join("")}
            </ul>
          </div>
          <div class="mi-print-section">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:5px;">
              第三章：設計需求門檻與工程檢核矩陣（Design Requirements &amp; Governance Matrix）
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:8.5pt;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="text-align:left;width:24%;">評估維度</th>
                  <th style="text-align:left;width:44%;">工程門檻與比對基準</th>
                  <th style="text-align:left;width:32%;">系統稽核狀態</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>法規與接觸安全</strong></td>
                  <td>${escapeHtml(scenarioLabel)}</td>
                  <td>${hasFail ? "已觸發不合規紅燈攔截（詳見第二章）" : "符合所選應用情境基本門檻"}</td>
                </tr>
                <tr>
                  <td><strong>測試標準一致性</strong></td>
                  <td>強制標示 ISO / ASTM / JIS 標準，跨標準數值不直接 1:1 換算</td>
                  <td>已啟用測試標準溯源標記</td>
                </tr>
                <tr>
                  <td><strong>資料完整度治理</strong></td>
                  <td>原廠 TDS 實測值與 MISSING 缺漏欄位嚴格隔離，禁止 AI 推估補值</td>
                  <td>實測確認 ${audit.verifiedCount} 項｜MISSING 缺漏 ${audit.missingCount} 項</td>
                </tr>
              </tbody>
            </table>
          </div>
        `;

        bottomPrintBlock.innerHTML = `
          <div class="mi-print-section" style="border:1px solid #94a3b8;border-radius:6px;padding:9px 12px;background:#fffbeb;margin-top:14px;">
            <div style="font-size:9pt;font-weight:700;color:#92400e;margin-bottom:5px;">
              第六章：工程風險與試模驗證行動清單（Risk Assessment &amp; Validation Plan）
            </div>
            <ol style="margin:0 0 0 18px;padding:0;font-size:8.8pt;color:#1e293b;line-height:1.5;">
              ${audit.validationActions.map((act) => `<li>${escapeHtml(act)}</li>`).join("")}
            </ol>
          </div>
          <div class="mi-print-section" style="border:1px solid #cbd5e1;border-radius:6px;padding:9px 12px;">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:4px;">
              第七章：資料溯源與可追溯稽核附錄（Traceability &amp; Audit Trail）
            </div>
            <ol style="margin:0 0 6px 18px;padding:0;font-size:8.3pt;color:#334155;line-height:1.45;">
              ${audit.sources.map((src) => `<li>${escapeHtml(src)}</li>`).join("")}
            </ol>
            <div style="font-size:8pt;color:#475569;border-top:1px dashed #cbd5e1;padding-top:5px;">
              <strong>工程免責聲明：</strong>本報告數值源自原廠公開技術規格書之典型值（Typical Values），正式量產前仍須以供應商逐批出廠檢驗報告（COA）與實際試模結果為準。
            </div>
          </div>
          <div class="mi-print-section">
            <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:5px;">
              第八章：跨部門工程品質簽核確認（ISO 9001 / IATF 16949 Engineering Sign-off）
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:8.5pt;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="width:33.3%;text-align:left;">擬案研發工程師 (R&amp;D Engineer)</th>
                  <th style="width:33.3%;text-align:left;">材料實驗室覆核 (Material / QA Lab)</th>
                  <th style="width:33.3%;text-align:left;">專案負責人核准 (Project Manager)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="height:44px;vertical-align:bottom;color:#64748b;">簽章／日期：</td>
                  <td style="height:44px;vertical-align:bottom;color:#64748b;">簽章／日期：</td>
                  <td style="height:44px;vertical-align:bottom;color:#64748b;">簽章／日期：</td>
                </tr>
              </tbody>
            </table>
          </div>
        `;
      }

      window.print();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initEngineeringPdfReportV4);
  } else {
    initEngineeringPdfReportV4();
  }
})();
