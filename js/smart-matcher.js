(function () {
  "use strict";

  function extractNumeric(propObj) {
    if (!propObj || typeof propObj !== "object") return { val: null, missing: true };
    const status = String(propObj.data_status || propObj.verification_status || "").toLowerCase();
    if (status === "missing") return { val: null, missing: true };
    if (typeof propObj.value === "number" && Number.isFinite(propObj.value)) return { val: propObj.value, missing: false };
    if (typeof propObj.min === "number" && typeof propObj.max === "number") return { val: (propObj.min + propObj.max) / 2, missing: false };
    if (typeof propObj.min === "number") return { val: propObj.min, missing: false };
    if (typeof propObj.max === "number") return { val: propObj.max, missing: false };
    return { val: null, missing: true };
  }

  // 遞迴搜尋 polymer 與 grade_records 內各分類 (mechanical / thermal / physical) 的物性
  function findNestedMetric(mat, keyAliases) {
    const containers = [mat.properties, mat.typical_data];
    if (Array.isArray(mat.grade_records)) {
      mat.grade_records.forEach((gr) => {
        if (gr && typeof gr === "object") {
          containers.push(gr.properties, gr.typical_data);
        }
      });
    }

    let sawMissing = false;
    for (const root of containers) {
      if (!root || typeof root !== "object") continue;
      // 直接在第一層找
      for (const k of keyAliases) {
        if (root[k] && typeof root[k] === "object") {
          const parsed = extractNumeric(root[k]);
          if (parsed.val !== null) return parsed;
          if (parsed.missing) sawMissing = true;
        }
      }
      // 在 mechanical / thermal / physical 子分類找
      for (const subVal of Object.values(root)) {
        if (!subVal || typeof subVal !== "object") continue;
        for (const k of keyAliases) {
          if (subVal[k] && typeof subVal[k] === "object") {
            const parsed = extractNumeric(subVal[k]);
            if (parsed.val !== null) return parsed;
            if (parsed.missing) sawMissing = true;
          }
        }
      }
    }
    return { val: null, missing: sawMissing || true };
  }

  async function loadRealMaterials() {
    for (const url of ["data/materials.json", "/api/materials"]) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) continue;
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data.materials || Object.values(data));
        if (Array.isArray(list) && list.length > 0) return list;
      } catch (_) {}
    }
    return [];
  }

  function parseRequirements(rawText) {
    const lower = (rawText || "").trim().toLowerCase();
    let minTemp = null;
    const tempMatch = lower.match(/(\d{2,3})\s*(?:°c|℃|度|c\b)/);
    if (tempMatch) minTemp = parseInt(tempMatch[1], 10);
    else if (/高溫|耐熱|high\s*temp|thermal/.test(lower)) minTemp = 120;

    return {
      minTemp,
      requireFood: /食品|食安|餐具|水壺|包裝|飲料|food|fda|eu\s*10\/2011|contact/.test(lower),
      requireV0: /阻燃|防火|難燃|v-0|v0|ul94|flame/.test(lower),
      wantHighStrength: /高強度|抗拉|剛性|結構|承重|tensile|strong|strength|stiff/.test(lower),
      wantImpact: /耐衝擊|抗衝擊|耐摔|韌性|impact|tough/.test(lower),
      wantLightweight: /輕量|低密度|lightweight|light|density/.test(lower),
      wantSustainable: /永續|減碳|環保|低碳|回收|再生|生物基|sustain|carbon|recycl|bio|green|eco/.test(lower)
    };
  }

  function evaluateMaterials(materials, req) {
    return materials.map((m) => {
      const id = String(m.id || "");
      const name = String(m.name || id);
      const records = Array.isArray(m.grade_records) ? m.grade_records : [];
      const gradeNames = records.map((r) => r.grade || r.name).filter(Boolean);
      const gradeLabel = gradeNames.length ? gradeNames.join(" / ") : "無商用牌號 (Missing)";

      const hdt = findNestedMetric(m, ["hdt_1_8mpa", "heat_deflection_temp_1_8mpa", "hdt", "heat_deflection_temperature", "vicat_softening_temp"]);
      const tensile = findNestedMetric(m, ["tensile_strength", "tensile_stress_at_yield", "tensile_stress_at_break"]);
      const impact = findNestedMetric(m, ["charpy_notched_impact", "notched_izod_impact", "impact_strength"]);
      const density = findNestedMetric(m, ["density", "specific_gravity"]);

      const fullBlob = JSON.stringify(m);
      const blockers = [];
      const reasons = [];
      let score = 60;

      // 1. 食品接觸硬性法規攔截
      const isFoodBanned = /^rpp$/i.test(id) || /禁止用於食品|not intended for food|prohibited.*food|non-food/i.test(fullBlob);
      const isFoodApproved = !isFoodBanned && /fda|eu\s*10\/2011|food\s*contact|食品接觸/i.test(fullBlob);

      if (req.requireFood) {
        if (isFoodBanned) {
          blockers.push("法規紅燈攔截：原廠 TDS 明確禁止用於食品、飲料與飲用水接觸，嚴禁選用");
        } else if (!isFoodApproved) {
          blockers.push("法規未確認 (MISSING)：缺乏 FDA / EU 10/2011 食品接觸認證紀錄，依零幻覺原則不予核准");
        } else {
          score += 14;
          reasons.push("具 FDA / EU 食品接觸認證紀錄");
        }
      }

      // 2. UL94 V-0 阻燃檢核
      if (req.requireV0) {
        if (!/ul\s*94\s*v-?0|\bv-?0\b/i.test(fullBlob)) {
          blockers.push("阻燃未達標：需求 UL94 V-0，本牌號實測未達 V-0 或未公開 (MISSING)");
        } else {
          score += 15;
          reasons.push("符合 UL94 V-0 阻燃等級");
        }
      }

      // 3. 熱變形溫度 HDT 檢核
      if (req.minTemp !== null) {
        if (hdt.val === null) {
          blockers.push("數據缺漏 (MISSING)：原廠 TDS 未公開 HDT 實測值，依零幻覺原則不予推估");
        } else if (hdt.val < req.minTemp) {
          blockers.push(`耐熱不足：需求 ≥ ${req.minTemp}°C，原廠實測 HDT 為 ${hdt.val}°C`);
        } else {
          score += 18;
          reasons.push(`實測 HDT 達 ${hdt.val}°C（滿足 ≥ ${req.minTemp}°C）`);
        }
      }

      // 4. 永續、力學、衝擊與輕量化權重
      if (req.wantSustainable) {
        if (/rpet|rpp|pla|recycl|bio|再生|生物基/i.test(id + " " + name)) {
          score += 18;
          reasons.push("具再生循環或生物基減碳優勢");
        } else {
          score -= 10;
        }
      }

      if (req.wantHighStrength) {
        if (tensile.val !== null && tensile.val >= 90) { score += 16; reasons.push(`高抗拉強度 ${tensile.val} MPa`); }
        else if (tensile.val !== null && tensile.val >= 60) { score += 8; reasons.push(`抗拉強度 ${tensile.val} MPa`); }
      }

      if (req.wantImpact && impact.val !== null && impact.val >= 10) {
        score += 14;
        reasons.push(`高缺口衝擊強度 ${impact.val} kJ/m²`);
      }

      if (req.wantLightweight && density.val !== null && density.val <= 1.05) {
        score += 12;
        reasons.push(`輕量化低密度 ${density.val} g/cm³`);
      }

      const specLine = [
        `HDT: ${hdt.val !== null ? hdt.val + "°C" : "MISSING"}`,
        `抗拉: ${tensile.val !== null ? tensile.val + " MPa" : "MISSING"}`,
        `密度: ${density.val !== null ? density.val + " g/cm³" : "MISSING"}`
      ].join(" | ");

      if (blockers.length > 0) {
        return { id, name, gradeLabel, specLine, score: 0, blocked: true, blockers, reasons };
      }

      if (reasons.length === 0) {
        reasons.push(`已通過基本檢核（收錄 ${records.length} 筆原廠商用牌號 TDS）`);
      }

      return {
        id,
        name,
        gradeLabel,
        specLine,
        score: Math.max(20, Math.min(99, score)),
        blocked: false,
        blockers: [],
        reasons
      };
    }).sort((a, b) => {
      if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
      return b.score - a.score;
    });
  }

  function purgeSampleButtons() {
    document.querySelectorAll(".tds-sample-btn, .tds-sample-multi-btn, [data-sample]").forEach((el) => el.remove());
    document.querySelectorAll("button").forEach((btn) => {
      const txt = (btn.textContent || "").trim();
      if (/範例|Load.*Sample/i.test(txt)) btn.remove();
    });
  }

  async function mountSmartBox() {
    purgeSampleButtons();
    if (document.getElementById("ai-smart-requirement-panel")) return;

    const materials = await loadRealMaterials();
    if (!materials.length) return;

    const panel = document.createElement("section");
    panel.id = "ai-smart-requirement-panel";
    panel.style.cssText = "margin:20px auto;max-width:1200px;padding:20px 24px;border-radius:14px;background:linear-gradient(135deg,rgba(15,23,42,0.94),rgba(30,41,59,0.94));border:1px solid rgba(56,189,248,0.35);box-shadow:0 10px 30px rgba(0,0,0,0.22);color:#f8fafc;";

    const header = document.createElement("div");
    header.style.cssText = "display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;";

    const title = document.createElement("h2");
    title.textContent = "AI 工程需求智慧辨識與真實 TDS 篩選引擎";
    title.style.cssText = "margin:0;font-size:1.12rem;font-weight:700;color:#38bdf8;";

    const badge = document.createElement("span");
    badge.textContent = `已連線真實資料庫（${materials.length} 類高分子 · Zero-Hallucination）`;
    badge.style.cssText = "font-size:0.75rem;padding:4px 10px;border-radius:999px;background:rgba(56,189,248,0.15);color:#7dd3fc;border:1px solid rgba(56,189,248,0.3);";

    header.appendChild(title);
    header.appendChild(badge);

    const inputRow = document.createElement("div");
    inputRow.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;";

    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "輸入真實工程應用與物性條件（支援中英文，例如：耐熱 140°C 以上、食品接觸、高強度）...";
    input.style.cssText = "flex:1 1 320px;padding:12px 16px;border-radius:10px;border:1px solid rgba(148,163,184,0.4);background:rgba(15,23,42,0.85);color:#f8fafc;font-size:0.95rem;outline:none;";

    const runBtn = document.createElement("button");
    runBtn.type = "button";
    runBtn.textContent = "解析並比對真實 TDS";
    runBtn.style.cssText = "padding:12px 20px;border-radius:10px;border:none;background:#0284c7;color:#fff;font-weight:600;cursor:pointer;font-size:0.95rem;";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.textContent = "清除";
    clearBtn.style.cssText = "padding:12px 16px;border-radius:10px;border:1px solid rgba(148,163,184,0.35);background:transparent;color:#cbd5e1;cursor:pointer;font-size:0.9rem;";

    inputRow.appendChild(input);
    inputRow.appendChild(runBtn);
    inputRow.appendChild(clearBtn);

    const resultBox = document.createElement("div");
    resultBox.style.cssText = "margin-top:16px;display:none;";

    function render() {
      const q = input.value.trim();
      if (!q) { resultBox.style.display = "none"; return; }
      const req = parseRequirements(q);
      const ranked = evaluateMaterials(materials, req);

      while (resultBox.firstChild) resultBox.removeChild(resultBox.firstChild);

      const grid = document.createElement("div");
      grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:12px;";

      const passed = ranked.filter((x) => !x.blocked).slice(0, 4);
      const blocked = ranked.filter((x) => x.blocked).slice(0, 4);

      [...passed, ...blocked].forEach((item) => {
        const card = document.createElement("div");
        card.style.cssText = item.blocked
          ? "padding:14px;border-radius:10px;background:rgba(127,29,29,0.28);border:1px solid rgba(248,113,113,0.5);"
          : "padding:14px;border-radius:10px;background:rgba(15,23,42,0.78);border:1px solid rgba(52,211,153,0.4);";

        const top = document.createElement("div");
        top.style.cssText = "display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px;";

        const nameEl = document.createElement("div");
        nameEl.textContent = `${item.name} · ${item.gradeLabel}`;
        nameEl.style.cssText = "font-weight:700;font-size:0.92rem;color:#f1f5f9;";

        const scoreEl = document.createElement("span");
        scoreEl.textContent = item.blocked ? "攔截 / 不符" : `${item.score}% 契合`;
        scoreEl.style.cssText = item.blocked
          ? "font-size:0.78rem;font-weight:700;padding:2px 8px;border-radius:6px;white-space:nowrap;background:#dc2626;color:#fff;"
          : "font-size:0.78rem;font-weight:700;padding:2px 8px;border-radius:6px;white-space:nowrap;background:#059669;color:#fff;";

        top.appendChild(nameEl);
        top.appendChild(scoreEl);

        const specsEl = document.createElement("div");
        specsEl.textContent = item.specLine;
        specsEl.style.cssText = "font-size:0.78rem;color:#94a3b8;margin-bottom:6px;";

        const detailEl = document.createElement("div");
        detailEl.textContent = item.blocked ? item.blockers.join("；") : item.reasons.join("；");
        detailEl.style.cssText = item.blocked ? "font-size:0.82rem;color:#fca5a5;" : "font-size:0.82rem;color:#a7f3d0;";

        card.appendChild(top);
        card.appendChild(specsEl);
        card.appendChild(detailEl);
        grid.appendChild(card);
      });

      resultBox.appendChild(grid);
      resultBox.style.display = "block";
    }

    runBtn.addEventListener("click", render);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") render(); });
    clearBtn.addEventListener("click", () => { input.value = ""; resultBox.style.display = "none"; });

    panel.appendChild(header);
    panel.appendChild(inputRow);
    panel.appendChild(resultBox);

    const target = document.querySelector("main") || document.querySelector(".container") || document.body;
    target.insertBefore(panel, target.firstChild);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountSmartBox);
  else mountSmartBox();
})();