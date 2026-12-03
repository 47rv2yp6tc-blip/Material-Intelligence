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


let allMaterials = [];

function safeLowerText(value) {
    if (value === undefined || value === null) {
        return "";
    }

    return String(value).toLowerCase();
}

async function fetchMaterialsData() {
    try {
        const apiResponse = await fetch("/api/materials?include_details=true");
        const contentType = apiResponse.headers.get("content-type") || "";
        if (apiResponse.ok && contentType.includes("application/json")) {
            return await apiResponse.json();
        }
    } catch {
        // Fallback to static JSON when running without backend server.
    }

    const response = await fetch("data/materials.json");
    if (!response.ok) {
        throw new Error("Failed to load materials");
    }
    return await response.json();
}

async function fetchHealthSummary() {
    try {
        const res = await fetch("/api/health");
        const contentType = res.headers.get("content-type") || "";
        if (res.ok && contentType.includes("application/json")) {
            return await res.json();
        }
    } catch {
        // Ignore when running purely static.
    }
    return null;
}

function collectPropertyItems(propMap) {
    const items = [];
    if (!propMap || typeof propMap !== "object") {
        return items;
    }
    Object.values(propMap).forEach(group => {
        if (!group || typeof group !== "object") {
            return;
        }
        Object.entries(group).forEach(([key, val]) => {
            if (val && typeof val === "object" && ("unit" in val || "verification_status" in val || "value" in val)) {
                items.push({ key, ...val });
            }
        });
    });
    return items;
}

function updateDashboardStats(materials, health) {
    const statMaterials = document.getElementById("statMaterials");
    const statGrades = document.getElementById("statGrades");
    const statConfirmed = document.getElementById("statConfirmed");
    const statPendingMissing = document.getElementById("statPendingMissing");

    if (!statMaterials || !statGrades || !statConfirmed || !statPendingMissing) {
        return;
    }

    const coreAuditKeys = ["melting_temperature", "tensile_strength", "elongation_at_break"];
    let gradesCount = 0;
    let confirmedCount = 0;
    let gapCount = 0;

    materials.forEach(mat => {
        const grades = Array.isArray(mat.grade_records) ? mat.grade_records : [];
        gradesCount += grades.length;

        const allProps = [
            ...collectPropertyItems(mat.properties),
            ...collectPropertyItems(mat.typical_data)
        ];

        grades.forEach(grade => {
            allProps.push(...collectPropertyItems(grade.properties));
            if (grade.recommended_processing_conditions && typeof grade.recommended_processing_conditions === "object") {
                Object.entries(grade.recommended_processing_conditions).forEach(([key, val]) => {
                    if (val && typeof val === "object") {
                        allProps.push({ key, ...val });
                    }
                });
            }
        });

        const confirmedKeys = new Set();
        allProps.forEach(prop => {
            const status = String(prop.verification_status || "");
            if (status === "Source Confirmed") {
                confirmedCount += 1;
                confirmedKeys.add(prop.key);
            } else if (status === "Cross-checked" || status === "Experimentally Verified") {
                confirmedKeys.add(prop.key);
            } else {
                gapCount += 1;
            }
        });

        coreAuditKeys.forEach(coreKey => {
            if (!confirmedKeys.has(coreKey)) {
                gapCount += 1;
            }
        });

        if (grades.length === 0) {
            gapCount += 1;
        }
    });

    const pendingReviews = health && typeof health.pending_reviews === "number" ? health.pending_reviews : 0;

    statMaterials.textContent = String(materials.length);
    statGrades.textContent = String(gradesCount);
    statConfirmed.textContent = String(confirmedCount);
    statPendingMissing.textContent = pendingReviews > 0
        ? `${pendingReviews} 待審 / ${gapCount} 缺漏`
        : `${gapCount} 項待補 / 未確認`;
}

async function loadMaterials() {
    const grid = document.getElementById("materialGrid");

    if (!grid) {
        return;
    }

    try {
        const [data, health] = await Promise.all([
            fetchMaterialsData(),
            fetchHealthSummary()
        ]);

        allMaterials = Array.isArray(data?.materials) ? data.materials : [];

        updateDashboardStats(allMaterials, health);
        displayMaterials(allMaterials);

    } catch (error) {
        grid.textContent = "無法載入材料資料庫。";
        console.error(error);
    }
}

function displayMaterials(materials) {
    const grid = document.getElementById("materialGrid");

    if (!grid) {
        return;
    }

    grid.innerHTML = "";

    if (!Array.isArray(materials) || materials.length === 0) {
        grid.textContent = "找不到符合條件的材料。";
        return;
    }

    materials.forEach(material => {
        if (!material || typeof material !== "object") {
            return;
        }

        const materialId = material.id || "Unknown";
        const card = document.createElement("a");

        card.className = "material-card";
        card.href = material.id
            ? `material.html?id=${encodeURIComponent(material.id)}`
            : "#";

        const title = document.createElement("h3");
        title.textContent = materialId;

        const name = document.createElement("p");
        name.textContent = material.name || "未命名材料";

        const type = document.createElement("p");
        const isRecycled = safeLowerText(material.type) === "recycled";
        type.textContent = material.type
            ? (isRecycled ? "再生材料（Recycled）" : "原生材料（Virgin）")
            : "未指定類型";

        card.appendChild(title);
        card.appendChild(name);
        card.appendChild(type);

        grid.appendChild(card);
    });
}

function searchMaterials() {
    const input = document.getElementById("materialSearch");

    if (!input) {
        return;
    }

    const keyword = safeLowerText(input.value).trim();

    if (!keyword) {
        displayMaterials(allMaterials);
        return;
    }

    const filteredMaterials = allMaterials.filter(material => {
        if (!material || typeof material !== "object") {
            return false;
        }

        return (
            safeLowerText(material.id).includes(keyword) ||
            safeLowerText(material.name).includes(keyword) ||
            safeLowerText(material.type).includes(keyword) ||
            safeLowerText(material.category).includes(keyword) ||
            safeLowerText(material.description).includes(keyword)
        );
    });

    displayMaterials(filteredMaterials);
}

loadMaterials();
