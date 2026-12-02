const propertyCategories = [
    {
        id: "mechanical",
        title: "Mechanical Properties",
        subtitle: "機械性質"
    },
    {
        id: "thermal",
        title: "Thermal Properties",
        subtitle: "熱性質"
    },
    {
        id: "physical",
        title: "Physical Properties",
        subtitle: "物理性質"
    },
    {
        id: "processing",
        title: "Processing Properties",
        subtitle: "加工性質"
    },
    {
        id: "sustainability",
        title: "Environmental & Sustainability",
        subtitle: "環境與永續性質"
    }
];

function isRecommendedCondition(item) {
    if (!item || typeof item !== "object") {
        return false;
    }

    return (
        String(item.data_status || "").trim().toLowerCase() ===
            "recommended processing condition" ||
        String(item.record_category || "").trim().toLowerCase() ===
            "recommended_processing_condition"
    );
}

function normalizeConfidenceLevel(level) {
    const normalized = String(level || "").trim().toUpperCase();
    return ["A", "B", "C", "D"].includes(normalized) ? normalized : "D";
}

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

function splitMeasuredAndProcessing(properties, explicitProcessing) {
    const measured = {};
    const recommended = { ...(explicitProcessing && typeof explicitProcessing === "object" ? explicitProcessing : {}) };

    if (properties && typeof properties === "object") {
        Object.entries(properties).forEach(([category, categoryItems]) => {
            if (!categoryItems || typeof categoryItems !== "object") {
                return;
            }

            const measuredCategory = {};

            Object.entries(categoryItems).forEach(([key, value]) => {
                if (isRecommendedCondition(value)) {
                    if (!(key in recommended)) {
                        recommended[key] = value;
                    }
                } else {
                    measuredCategory[key] = value;
                }
            });

            measured[category] = measuredCategory;
        });
    }

    return { measured, recommended };
}

async function fetchSingleMaterial(materialId) {
    if (materialId) {
        try {
            const apiResponse = await fetch(
                `/api/materials/${encodeURIComponent(materialId)}`
            );
            const contentType = apiResponse.headers.get("content-type") || "";
            if (contentType.includes("application/json")) {
                if (apiResponse.ok) {
                    return await apiResponse.json();
                }
                if (apiResponse.status === 404) {
                    return null;
                }
            }
        } catch {
            // Fallback to static JSON when running without backend server.
        }
    }

    const response = await fetch("data/materials.json");
    if (!response.ok) {
        throw new Error("Failed to load material database");
    }

    const data = await response.json();
    const materialsList = Array.isArray(data?.materials) ? data.materials : [];

    return materialsList.find(item => {
        return String(item?.id || "").toLowerCase() ===
            (materialId || "").toLowerCase();
    }) || null;
}

async function loadMaterialDetails() {

    const params = new URLSearchParams(window.location.search);
    const materialId = params.get("id");
    const container = document.querySelector(".container");

    if (!container) {
        return;
    }

    try {

        const material = await fetchSingleMaterial(materialId);

        if (!material) {
            container.textContent =
                "Material not found. Please return to the homepage.";
            return;
        }

        const displayId = material.id || "Unknown";
        const displayType = material.type || "Unknown";

        document.title = displayId + " | Material Intelligence";

        document.getElementById("materialType").textContent =
            displayType + " Material";

        document.getElementById("materialId").textContent =
            displayId;

        document.getElementById("materialName").textContent =
            material.name || "Unnamed Material";

        document.getElementById("materialDescription").textContent =
            material.description || "No description available.";

        document.getElementById("infoId").textContent =
            displayId;

        document.getElementById("infoType").textContent =
            displayType;

        document.getElementById("infoCategory").textContent =
            material.category || "Not specified";

        document.getElementById("infoProcess").textContent =
            material.recycling_process || "Not applicable";

        displayProperties(material.typical_data || {}, "typicalContainer");

        displayProperties(material.properties || {}, "propertyContainer");

        displayGradeCards(Array.isArray(material.grade_records) ? material.grade_records : []);

        document.getElementById("dataStatus").textContent =
            material.data_status || "Data quality not evaluated";

    } catch (error) {

        container.textContent =
            "Unable to load material details.";

        console.error(error);
    }
}


function displayProperties(properties, containerId) {

    const container = document.getElementById(containerId);

    if (!container) {
        return;
    }

    container.innerHTML = "";

    const safeProperties = properties && typeof properties === "object" ? properties : {};

    propertyCategories.forEach(category => {

        const card = document.createElement("div");
        card.className = "property-category";

        const title = document.createElement("h3");
        title.textContent = category.title;

        const subtitle = document.createElement("p");
        subtitle.className = "category-subtitle";
        subtitle.textContent = category.subtitle;

        const content = document.createElement("div");
        content.className = "category-content";

        const rawCategoryData = safeProperties[category.id];
        const categoryEntries = rawCategoryData && typeof rawCategoryData === "object"
            ? Object.entries(rawCategoryData).filter(([, value]) => !isRecommendedCondition(value))
            : [];

        if (categoryEntries.length === 0) {

            content.textContent =
                "No verified data available yet.";

        } else {

            categoryEntries.forEach(([key, value]) => {

                const item = document.createElement("p");
                const isAi = value && typeof value === "object" && value.verification_status === "AI Estimated";
                const labelText = `${formatLabel(key)}: ${formatValue(value)}`;

                item.textContent = isAi ? `${labelText} [AI Estimated]` : labelText;

                content.appendChild(item);

            });

        }

        card.appendChild(title);
        card.appendChild(subtitle);
        card.appendChild(content);

        container.appendChild(card);

    });
}


function displayGradeCards(records) {

    const container = document.getElementById("gradeContainer");
    const details = document.getElementById("gradeDetails");

    if (!container || !details) {
        return;
    }

    container.innerHTML = "";
    details.innerHTML = "";

    if (!Array.isArray(records) || records.length === 0) {

        container.textContent =
            "No grade-specific records available yet.";

        return;
    }

    records.forEach((record, index) => {

        if (!record || typeof record !== "object") {
            return;
        }

        const card = document.createElement("button");

        card.className = "grade-card";
        card.type = "button";

        const manufacturer = document.createElement("span");
        manufacturer.textContent = record.manufacturer || "Manufacturer not specified";

        const grade = document.createElement("h3");
        grade.textContent = record.grade || "Unnamed Grade";

        const application = document.createElement("p");
        application.textContent = record.application || "Application not specified";

        const level = normalizeConfidenceLevel(record.source_reliability?.confidence_level);

        const confidence = document.createElement("span");
        confidence.className =
            "confidence-badge confidence-" + level.toLowerCase();

        confidence.textContent =
            "Confidence: " + level;

        card.appendChild(manufacturer);
        card.appendChild(grade);
        card.appendChild(application);
        card.appendChild(confidence);

        card.addEventListener("click", () => {

            document.querySelectorAll(".grade-card").forEach(item => {
                item.classList.remove("active");
            });

            card.classList.add("active");

            displayGradeDetails(record);

        });

        container.appendChild(card);

        if (index === 0) {
            card.click();
        }

    });
}


function createSpecTable(entries, emptyMessage) {
    const table = document.createElement("table");
    table.className = "data-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    [
        "Property",
        "Value",
        "Test Method",
        "Confidence",
        "Verification"
    ].forEach(text => {
        const th = document.createElement("th");
        th.textContent = text;
        headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);

    const tbody = document.createElement("tbody");

    if (entries.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.textContent = emptyMessage;
        row.appendChild(cell);
        tbody.appendChild(row);
    } else {
        entries.forEach(([key, value]) => {
            const safeVal = value && typeof value === "object" ? value : {};
            const row = document.createElement("tr");

            const propertyCell = document.createElement("td");
            propertyCell.textContent = formatLabel(key);

            const valueCell = document.createElement("td");
            valueCell.textContent = formatValue(value);

            const methodCell = document.createElement("td");
            methodCell.textContent = safeVal.test_method || "Not specified";

            const confidenceCell = document.createElement("td");
            const level = normalizeConfidenceLevel(safeVal.confidence_level);

            const badge = document.createElement("span");
            badge.className = "confidence-badge confidence-" + level.toLowerCase();
            badge.textContent = level;
            confidenceCell.appendChild(badge);

            const verificationCell = document.createElement("td");
            const verStatus = safeVal.verification_status || "Not verified";
            if (verStatus === "AI Estimated") {
                const aiBadge = document.createElement("span");
                aiBadge.className = "ai-estimated-badge";
                aiBadge.textContent = "AI Estimated (Not Measured)";
                verificationCell.appendChild(aiBadge);
            } else {
                verificationCell.textContent = verStatus;
            }

            row.appendChild(propertyCell);
            row.appendChild(valueCell);
            row.appendChild(methodCell);
            row.appendChild(confidenceCell);
            row.appendChild(verificationCell);

            tbody.appendChild(row);
        });
    }

    table.appendChild(thead);
    table.appendChild(tbody);
    return table;
}


function displayGradeDetails(record) {

    const container = document.getElementById("gradeDetails");

    if (!container || !record || typeof record !== "object") {
        return;
    }

    container.innerHTML = "";

    const heading = document.createElement("h3");
    heading.textContent = (record.grade || "Grade") + " Specifications";

    const manufacturer = document.createElement("p");
    manufacturer.textContent =
        "Manufacturer: " + (record.manufacturer || "Not specified");

    const reliabilityLevel = normalizeConfidenceLevel(record.source_reliability?.confidence_level);
    const reliability = document.createElement("p");

    reliability.textContent =
        "Source Reliability: " +
        reliabilityLevel +
        " — " +
        (record.source_reliability?.classification || "Not classified");

    const status = document.createElement("p");

    status.textContent =
        "Verification: " +
        (record.verification_status || "Not verified");

    const { measured, recommended } = splitMeasuredAndProcessing(
        record.properties || {},
        record.recommended_processing_conditions
    );

    const measuredEntries = [];
    propertyCategories.forEach(category => {
        const categoryData = measured[category.id] || {};
        Object.entries(categoryData).forEach(([key, value]) => {
            measuredEntries.push([key, value]);
        });
    });

    const measuredTitle = document.createElement("h4");
    measuredTitle.textContent = "Measured Engineering Properties";
    const measuredTable = createSpecTable(
        measuredEntries,
        "No measured engineering property records available yet."
    );

    container.appendChild(heading);
    container.appendChild(manufacturer);
    container.appendChild(reliability);
    container.appendChild(status);
    container.appendChild(measuredTitle);
    container.appendChild(measuredTable);

    const recommendedEntries = Object.entries(recommended);
    if (recommendedEntries.length > 0) {
        const recTitle = document.createElement("h4");
        recTitle.textContent = "Recommended Processing Conditions (Reference Only)";

        const recNotice = document.createElement("p");
        recNotice.className = "processing-notice";
        recNotice.textContent =
            "Manufacturer-recommended processing guidelines are separated from measured material properties.";

        const recTable = createSpecTable(
            recommendedEntries,
            "No recommended processing conditions recorded."
        );

        container.appendChild(recTitle);
        container.appendChild(recNotice);
        container.appendChild(recTable);
    }

    const sourceTitle = document.createElement("h4");
    sourceTitle.textContent = "Original Data Source";

    const sourceInfo = document.createElement("p");

    sourceInfo.textContent =
        (record.source?.title || "Source title not specified") +
        " | Revision: " +
        (record.source?.revision_date || "Not specified");

    container.appendChild(sourceTitle);
    container.appendChild(sourceInfo);

    if (isSafeHttpUrl(record.source?.url)) {
        const sourceLink = document.createElement("a");
        sourceLink.href = record.source.url;
        sourceLink.textContent = "View Original Technical Data Sheet";
        sourceLink.target = "_blank";
        sourceLink.rel = "noopener noreferrer";
        container.appendChild(sourceLink);
    } else {
        const missingUrl = document.createElement("p");
        missingUrl.textContent = "Original document URL not available.";
        container.appendChild(missingUrl);
    }

    const limitation = document.createElement("p");
    limitation.className = "data-limitation";
    limitation.textContent =
        "Data limitation: " + (record.data_limitation || "Not specified.");

    container.appendChild(limitation);

}


function formatLabel(key) {

    return String(key || "")
        .replaceAll("_", " ")
        .replace(/\b\w/g, letter => letter.toUpperCase());

}


function formatValue(data) {

    if (data === undefined || data === null || data === "") {
        return "Data unavailable";
    }

    if (typeof data !== "object") {
        return String(data);
    }

    const unit = data.unit || "";

    if (typeof data.min === "number" && typeof data.max === "number") {
        return `${data.min}–${data.max} ${unit}`.trim();
    }

    if (typeof data.min === "number") {
        return `Min. ${data.min} ${unit}`.trim();
    }

    if (typeof data.max === "number") {
        return `Max. ${data.max} ${unit}`.trim();
    }

    if (data.limit !== undefined && data.limit !== null) {
        return `${data.limit} ${unit}`.trim();
    }

    if (typeof data.value === "number") {

        let result = String(data.value);

        if (data.tolerance !== undefined && data.tolerance !== null) {
            result += ` ± ${data.tolerance}`;
        }

        if (data.operator) {
            result = `${data.operator} ${result}`;
        }

        if (unit) {
            result += ` ${unit}`;
        }

        return result;

    }

    if (data.value !== undefined && data.value !== null) {
        return `${data.operator ? data.operator + " " : ""}${data.value} ${unit}`.trim();
    }

    return "Data unavailable";

}


loadMaterialDetails();