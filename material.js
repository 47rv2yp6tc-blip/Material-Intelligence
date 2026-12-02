const propertyCategories = [
    {
        id: "mechanical",
        title: "機械性質 (Mechanical)",
        subtitle: "抗拉強度、斷裂伸長率與剛性表現"
    },
    {
        id: "thermal",
        title: "熱性質 (Thermal)",
        subtitle: "熔點、熱變形溫度與耐熱評估"
    },
    {
        id: "physical",
        title: "物理性質 (Physical)",
        subtitle: "密度、灰分、含水率與殘留物質"
    },
    {
        id: "processing",
        title: "加工性質 (Processing)",
        subtitle: "黏度指標與加工流動特性"
    },
    {
        id: "sustainability",
        title: "環境與永續性質 (Sustainability)",
        subtitle: "消費後再生比例 (PCR) 與循環認證標準"
    }
];

const CORE_EXPECTED_BY_CATEGORY = {
    mechanical: ["tensile_strength", "elongation_at_break"],
    thermal: ["melting_temperature", "heat_deflection_temperature"],
    physical: ["density"],
    processing: [],
    sustainability: ["pcr_content"]
};

const DEFAULT_UNIT_BY_KEY = {
    melting_temperature: "°C",
    heat_deflection_temperature: "°C",
    tensile_strength: "MPa",
    elongation_at_break: "%",
    density: "g/cm3",
    bulk_density: "g/cm3",
    pcr_content: "%"
};

let currentMaterial = null;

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
                "找不到指定的材料資料，請返回材料資料庫重新選擇。";
            return;
        }

        currentMaterial = material;

        const displayId = material.id || "Unknown";
        const displayType = material.type || "Unknown";
        const isRecycled = displayType.toLowerCase() === "recycled";

        document.title = `${displayId} 材料詳情 | Material Intelligence`;

        document.getElementById("materialType").textContent =
            isRecycled ? "再生材料（Recycled）" : "原生材料（Virgin）";

        document.getElementById("materialId").textContent =
            displayId;

        document.getElementById("materialName").textContent =
            material.name || "未命名材料";

        document.getElementById("materialDescription").textContent =
            material.description || "尚無材料描述。";

        document.getElementById("infoId").textContent =
            displayId;

        document.getElementById("infoType").textContent =
            isRecycled ? "再生材料 (Recycled)" : "原生材料 (Virgin)";

        document.getElementById("infoCategory").textContent =
            material.category || "未指定";

        document.getElementById("infoProcess").textContent =
            material.recycling_process || (isRecycled ? "待確認 (To be verified)" : "不適用 (原生材料)");

        const typicalSection = document.getElementById("typicalSection");
        const hasTypicalData = Boolean(
            material.typical_data &&
            Object.values(material.typical_data).some(cat => cat && typeof cat === "object" && Object.keys(cat).length > 0)
        );
        if (typicalSection) {
            typicalSection.classList.toggle("hidden", !hasTypicalData);
        }
        if (hasTypicalData) {
            displayProperties(material.typical_data || {}, "typicalContainer", { showMissingAudit: false });
        }

        displayProperties(material.properties || {}, "propertyContainer", { showMissingAudit: true });

        displayGradeCards(Array.isArray(material.grade_records) ? material.grade_records : []);

        document.getElementById("dataStatus").textContent =
            material.data_status || "尚未評估資料品質";

    } catch (error) {

        container.textContent =
            "無法載入材料詳情，請確認後端伺服器狀態。";

        console.error(error);
    }
}


function needsSupplementalData(propValue) {
    if (!propValue || typeof propValue !== "object") {
        return true;
    }
    const ver = String(propValue.verification_status || "").trim();
    const ds = String(propValue.data_status || "").trim().toLowerCase();
    if (ver === "Missing" || ver === "Unverified" || ver === "AI Estimated" || ds.includes("missing")) {
        return true;
    }
    return formatValue(propValue) === "Data unavailable";
}

function createSupplementButton({ materialId, grade, gradeRecordId, category, propertyKey }) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "supplement-btn";
    btn.textContent = "補充實測資料";
    btn.addEventListener("click", () => {
        openSupplementModal({
            materialId: materialId || currentMaterial?.id || "",
            grade: grade || "",
            gradeRecordId: gradeRecordId ?? null,
            category: category || "mechanical",
            propertyKey: propertyKey || ""
        });
    });
    return btn;
}

function displayProperties(properties, containerId, options = {}) {
    const { showMissingAudit = false } = options;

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

        const recordedKeys = new Set(categoryEntries.map(([k]) => k));
        const expectedKeys = showMissingAudit ? (CORE_EXPECTED_BY_CATEGORY[category.id] || []) : [];

        if (categoryEntries.length === 0 && expectedKeys.length === 0) {

            content.textContent =
                "目前尚無已驗證之實測資料。";

        } else {

            categoryEntries.forEach(([key, value]) => {

                const rowDiv = document.createElement("div");
                rowDiv.className = "prop-item-row";

                const textSpan = document.createElement("span");
                const verStatus = value && typeof value === "object" ? value.verification_status : "";
                const labelText = `${formatLabel(key)}: ${formatValue(value)}`;
                textSpan.textContent = verStatus === "AI Estimated"
                    ? `${labelText}（AI 預估・待複核）`
                    : (verStatus === "Unverified" ? `${labelText}（待複核）` : labelText);
                rowDiv.appendChild(textSpan);

                if (needsSupplementalData(value)) {
                    rowDiv.appendChild(createSupplementButton({
                        materialId: currentMaterial?.id,
                        grade: "",
                        gradeRecordId: null,
                        category: category.id,
                        propertyKey: key
                    }));
                }

                content.appendChild(rowDiv);

            });

            expectedKeys.forEach(expectedKey => {
                if (recordedKeys.has(expectedKey)) {
                    return;
                }
                if (expectedKey === "pcr_content" && (recordedKeys.has("post_consumer_recycled_content") || String(currentMaterial?.type || "").toLowerCase() !== "recycled")) {
                    return;
                }

                const rowDiv = document.createElement("div");
                rowDiv.className = "prop-item-row";

                const leftWrap = document.createElement("span");
                leftWrap.textContent = `${formatLabel(expectedKey)}: `;
                const missBadge = document.createElement("span");
                missBadge.className = "missing-badge";
                missBadge.textContent = "MISSING";
                leftWrap.appendChild(missBadge);

                rowDiv.appendChild(leftWrap);
                rowDiv.appendChild(createSupplementButton({
                    materialId: currentMaterial?.id,
                    grade: "",
                    gradeRecordId: null,
                    category: category.id,
                    propertyKey: expectedKey
                }));

                content.appendChild(rowDiv);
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
            "目前尚無商用牌號技術資料（TDS），請於下方「工程物性總覽與缺漏稽核」點選補充實測資料。";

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
        manufacturer.textContent = record.manufacturer || "未標註製造商";

        const grade = document.createElement("h3");
        grade.textContent = record.grade || "未命名牌號";

        const application = document.createElement("p");
        application.textContent = record.application || "未標註應用領域";

        const level = normalizeConfidenceLevel(record.source_reliability?.confidence_level);

        const confidence = document.createElement("span");
        confidence.className =
            "confidence-badge confidence-" + level.toLowerCase();

        confidence.textContent =
            "可信度等級：" + level;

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


function createSpecTable(entries, emptyMessage, gradeContext = null) {
    const table = document.createElement("table");
    table.className = "data-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    [
        "物性項目",
        "實測數值",
        "測試標準",
        "可信度",
        "驗證狀態",
        "操作"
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
        cell.colSpan = 6;
        cell.textContent = emptyMessage;
        row.appendChild(cell);
        tbody.appendChild(row);
    } else {
        entries.forEach(entry => {
            const key = entry.key ?? entry[0];
            const value = entry.value ?? entry[1];
            const cat = entry.category || "mechanical";
            const safeVal = value && typeof value === "object" ? value : {};
            const row = document.createElement("tr");

            const propertyCell = document.createElement("td");
            propertyCell.textContent = formatLabel(key);

            const valueCell = document.createElement("td");
            const formatted = formatValue(value);
            if (formatted === "Data unavailable") {
                const miss = document.createElement("span");
                miss.className = "missing-badge";
                miss.textContent = "MISSING";
                valueCell.appendChild(miss);
            } else {
                valueCell.textContent = formatted;
            }

            const methodCell = document.createElement("td");
            methodCell.textContent = safeVal.test_method || "未標註";

            const confidenceCell = document.createElement("td");
            const level = normalizeConfidenceLevel(safeVal.confidence_level);

            const badge = document.createElement("span");
            badge.className = "confidence-badge confidence-" + level.toLowerCase();
            badge.textContent = level;
            confidenceCell.appendChild(badge);

            const verificationCell = document.createElement("td");
            const verStatus = safeVal.verification_status || "Missing";
            if (verStatus === "AI Estimated") {
                const aiBadge = document.createElement("span");
                aiBadge.className = "ai-estimated-badge";
                aiBadge.textContent = "待複核 (AI Estimated)";
                verificationCell.appendChild(aiBadge);
            } else if (verStatus === "Unverified") {
                const uvBadge = document.createElement("span");
                uvBadge.className = "unverified-badge";
                uvBadge.textContent = "待複核 (Unverified)";
                verificationCell.appendChild(uvBadge);
            } else if (verStatus === "Missing") {
                const missBadge = document.createElement("span");
                missBadge.className = "missing-badge";
                missBadge.textContent = "MISSING";
                verificationCell.appendChild(missBadge);
            } else {
                verificationCell.textContent = verStatus;
            }

            const actionCell = document.createElement("td");
            if (needsSupplementalData(safeVal)) {
                actionCell.appendChild(createSupplementButton({
                    materialId: currentMaterial?.id,
                    grade: gradeContext?.grade || "",
                    gradeRecordId: gradeContext?.id ?? null,
                    category: cat,
                    propertyKey: key
                }));
            } else {
                actionCell.textContent = "—";
            }

            row.appendChild(propertyCell);
            row.appendChild(valueCell);
            row.appendChild(methodCell);
            row.appendChild(confidenceCell);
            row.appendChild(verificationCell);
            row.appendChild(actionCell);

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
    heading.textContent = `${record.grade || "牌號"} 詳細規格`;

    const manufacturer = document.createElement("p");
    manufacturer.textContent =
        "製造商：" + (record.manufacturer || "未標註");

    const reliabilityLevel = normalizeConfidenceLevel(record.source_reliability?.confidence_level);
    const reliability = document.createElement("p");

    reliability.textContent =
        "來源可信度：" +
        reliabilityLevel +
        " — " +
        (record.source_reliability?.classification || "尚未分類");

    const status = document.createElement("p");

    status.textContent =
        "驗證狀態：" +
        (record.verification_status || "尚未驗證");

    const { measured, recommended } = splitMeasuredAndProcessing(
        record.properties || {},
        record.recommended_processing_conditions
    );

    const measuredEntries = [];
    const seenKeys = new Set();
    propertyCategories.forEach(category => {
        const categoryData = measured[category.id] || {};
        Object.entries(categoryData).forEach(([key, value]) => {
            seenKeys.add(key);
            measuredEntries.push({ key, value, category: category.id });
        });
        (CORE_EXPECTED_BY_CATEGORY[category.id] || []).forEach(expectedKey => {
            if (expectedKey === "pcr_content" && (seenKeys.has("post_consumer_recycled_content") || String(currentMaterial?.type || "").toLowerCase() !== "recycled")) {
                return;
            }
            if (!seenKeys.has(expectedKey)) {
                measuredEntries.push({
                    key: expectedKey,
                    value: { verification_status: "Missing", confidence_level: "D" },
                    category: category.id
                });
            }
        });
    });

    const measuredTitle = document.createElement("h4");
    measuredTitle.textContent = "實測工程物性與缺漏檢核";
    const measuredTable = createSpecTable(
        measuredEntries,
        "尚無實測工程物性紀錄。",
        record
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
        recTitle.textContent = "建議加工條件（僅供製程參考，非實測物性）";

        const recNotice = document.createElement("p");
        recNotice.className = "processing-notice";
        recNotice.textContent =
            "原廠建議之加工溫度與乾燥條件已與實測材料物性區隔呈現。";

        const recTable = createSpecTable(
            recommendedEntries.map(([key, value]) => ({ key, value, category: "recommended_processing" })),
            "尚無建議加工條件紀錄。",
            record
        );

        container.appendChild(recTitle);
        container.appendChild(recNotice);
        container.appendChild(recTable);
    }

    const sourceTitle = document.createElement("h4");
    sourceTitle.textContent = "原廠技術資料來源 (TDS)";

    const sourceInfo = document.createElement("p");

    sourceInfo.textContent =
        (record.source?.title || "未標註來源文件標題") +
        " | 修訂日期：" +
        (record.source?.revision_date || "未標註");

    container.appendChild(sourceTitle);
    container.appendChild(sourceInfo);

    if (isSafeHttpUrl(record.source?.url)) {
        const sourceLink = document.createElement("a");
        sourceLink.href = record.source.url;
        sourceLink.textContent = "開啟原廠技術資料表 (TDS) ↗";
        sourceLink.target = "_blank";
        sourceLink.rel = "noopener noreferrer";
        container.appendChild(sourceLink);
    } else {
        const missingUrl = document.createElement("p");
        missingUrl.textContent = "尚未登錄原廠文件網址。";
        container.appendChild(missingUrl);
    }

    const limitation = document.createElement("p");
    limitation.className = "data-limitation";
    limitation.textContent =
        "資料使用限制：" + (record.data_limitation || "無特別註記。");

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

// ── Supplemental Review Submission Modal ────────────────────────────────────

function openSupplementModal({ materialId, grade, gradeRecordId, category, propertyKey }) {
    const modal = document.getElementById("supplementModal");
    if (!modal) {
        return;
    }

    document.getElementById("supMaterialId").value = materialId || "";
    document.getElementById("supGradeName").value = grade || "";
    document.getElementById("supGradeRecordId").value = gradeRecordId != null ? String(gradeRecordId) : "";
    document.getElementById("supCategory").value = category || "mechanical";
    document.getElementById("supPropertyKey").value = propertyKey || "";
    document.getElementById("supValue").value = "";
    document.getElementById("supUnit").value = DEFAULT_UNIT_BY_KEY[propertyKey] || "";
    document.getElementById("supTestMethod").value = "";
    document.getElementById("supTestConditions").value = "";
    document.getElementById("supSourceUrl").value = "";
    document.getElementById("supSourceTitle").value = "";
    document.getElementById("supConfidence").value = "A";

    const roleToken = window.MaterialDemoRole ? window.MaterialDemoRole.getToken() : "";
    const savedToken = roleToken || sessionStorage.getItem("mi_api_bearer_token") || "";
    document.getElementById("supApiToken").value = savedToken;

    document.getElementById("supError").classList.add("hidden");
    document.getElementById("supSuccess").classList.add("hidden");

    modal.classList.remove("hidden");
}

window.addEventListener("mi-role-changed", event => {
    const tokenInput = document.getElementById("supApiToken");
    if (tokenInput && event.detail) {
        tokenInput.value = event.detail.token || "";
    }
});

function closeSupplementModal() {
    const modal = document.getElementById("supplementModal");
    if (modal) {
        modal.classList.add("hidden");
    }
}

function initSupplementModal() {
    const closeBtn = document.getElementById("closeSupplementModal");
    const cancelBtn = document.getElementById("cancelSupplementBtn");
    const modal = document.getElementById("supplementModal");
    const form = document.getElementById("supplementForm");

    if (closeBtn) {
        closeBtn.addEventListener("click", closeSupplementModal);
    }
    if (cancelBtn) {
        cancelBtn.addEventListener("click", closeSupplementModal);
    }
    if (modal) {
        modal.addEventListener("click", event => {
            if (event.target === modal) {
                closeSupplementModal();
            }
        });
    }

    if (!form) {
        return;
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();
        const errBox = document.getElementById("supError");
        const okBox = document.getElementById("supSuccess");
        const submitBtn = document.getElementById("submitSupplementBtn");

        errBox.classList.add("hidden");
        okBox.classList.add("hidden");

        const materialId = document.getElementById("supMaterialId").value.trim();
        const gradeName = document.getElementById("supGradeName").value.trim();
        const gradeIdRaw = document.getElementById("supGradeRecordId").value.trim();
        const gradeRecordId = gradeIdRaw ? Number(gradeIdRaw) : null;
        const category = document.getElementById("supCategory").value;
        const propertyKey = document.getElementById("supPropertyKey").value.trim();
        const rawValue = document.getElementById("supValue").value.trim();
        const numericValue = Number(rawValue);
        const unit = document.getElementById("supUnit").value.trim();
        const testMethod = document.getElementById("supTestMethod").value.trim();
        const testConditions = document.getElementById("supTestConditions").value.trim();
        const sourceUrl = document.getElementById("supSourceUrl").value.trim();
        const sourceTitle = document.getElementById("supSourceTitle").value.trim();
        const confidenceLevel = document.getElementById("supConfidence").value;
        const token = document.getElementById("supApiToken").value.trim();

        if (!Number.isFinite(numericValue)) {
            errBox.textContent = "請輸入有效的實測數值。";
            errBox.classList.remove("hidden");
            return;
        }
        if (!isSafeHttpUrl(sourceUrl)) {
            errBox.textContent = "原廠來源網址必須為有效的 http:// 或 https:// 網址。";
            errBox.classList.remove("hidden");
            return;
        }

        if (token) {
            sessionStorage.setItem("mi_api_bearer_token", token);
        }

        const payload = {
            submission_type: "property_record",
            target_material_id: materialId,
            target_grade_record_id: gradeRecordId,
            proposed_payload: {
                material_id: materialId,
                grade_record_id: gradeRecordId,
                record_kind: category === "recommended_processing"
                    ? "recommended_processing_condition"
                    : "measured_property",
                category,
                property_key: propertyKey,
                value: numericValue,
                unit,
                test_method: testMethod || null,
                test_conditions: testConditions || null,
                confidence_level: confidenceLevel,
                verification_status: "Source Confirmed",
                source_ref: sourceUrl,
                note: gradeName ? `Grade: ${gradeName}` : null
            },
            source_info: {
                title: sourceTitle || `${materialId} ${propertyKey} Supplemental TDS`,
                url: sourceUrl,
                notes: gradeName ? `Grade: ${gradeName}` : null
            },
            submitted_by: "engineer_ui",
            is_ai_generated: false,
            confidence_level: confidenceLevel,
            verification_status: "Source Confirmed"
        };

        submitBtn.disabled = true;
        submitBtn.textContent = "送出中…";

        try {
            const headers = { "Content-Type": "application/json" };
            if (token) {
                headers["Authorization"] = `Bearer ${token}`;
            }

            const res = await fetch("/api/review-queue", {
                method: "POST",
                headers,
                body: JSON.stringify(payload)
            });
            const data = await res.json().catch(() => ({}));

            if (res.status === 401 || res.status === 403) {
                throw new Error(
                    "權限驗證未通過（401/403）。請於右上角切換展示身分為「工程師」或「審核員」，或手動填入有效金鑰後再送出。"
                );
            }
            if (!res.ok) {
                throw new Error(data.detail || `HTTP ${res.status}`);
            }

            okBox.replaceChildren();
            okBox.appendChild(
                document.createTextNode(
                    `✓ 已成功送交審核提案 #${data.id}（${materialId} · ${propertyKey} = ${numericValue} ${unit}），目前狀態：${data.status}。`
                )
            );
            okBox.appendChild(document.createElement("br"));
            const reviewLink = document.createElement("a");
            reviewLink.href = "review.html";
            reviewLink.textContent = "前往審核中心進行人工核准 →";
            okBox.appendChild(reviewLink);
            okBox.classList.remove("hidden");
        } catch (err) {
            errBox.textContent = `送出失敗：${err.message}`;
            errBox.classList.remove("hidden");
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "送出審核提案";
        }
    });
}

initSupplementModal();
loadMaterialDetails();