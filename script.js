
let allMaterials = [];

function safeLowerText(value) {
    if (value === undefined || value === null) {
        return "";
    }

    return String(value).toLowerCase();
}

async function fetchMaterialsData() {
    try {
        const apiResponse = await fetch("/api/materials");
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

async function loadMaterials() {
    const grid = document.getElementById("materialGrid");

    if (!grid) {
        return;
    }

    try {
        const data = await fetchMaterialsData();

        allMaterials = Array.isArray(data?.materials) ? data.materials : [];

        displayMaterials(allMaterials);

    } catch (error) {
        grid.textContent = "Unable to load materials.";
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
        grid.textContent = "No matching materials found.";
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
        name.textContent = material.name || "Unnamed Material";

        const type = document.createElement("p");
        type.textContent = material.type
            ? `${material.type} Material`
            : "Type not specified";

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
