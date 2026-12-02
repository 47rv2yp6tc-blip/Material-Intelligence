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

  function findNestedMetric(mat, keyAliases) {
    const containers = [mat.properties, mat.typical_data];
    if (Array.isArray(mat.grade_records)) {
      mat.grade_records.forEach((gr) => {
        if (gr && typeof gr === "object") containers.push(gr.properties, gr.typical_data);
      });
    }
    let sawMissing = false;
    for (const root of containers) {
      if (!root || typeof root !== "object") continue;
      for (const k of keyAliases) {
        if (root[k] && typeof root[k] === "object") {
          const parsed = extractNumeric(root[k]);
          if (parsed.val !== null) return parsed;
          if (parsed.missing) sawMissing = true;
        }
      }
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

  function localFallbackEvaluate(materials, rawText) {
    const lower = (rawText || "").trim().toLowerCase();
    let minTemp = null;
    const tempMatch = lower.match(/(\d{2,3})\s*(?:°c|℃|度|c\b)/);
    if (tempMatch) minTemp = parseInt(tempMatch[1], 10);
    else if (/高溫|耐熱|洗碗機|熱水|high\s*temp|thermal/.test(lower)) minTemp = 100;

    const req = {
      minTemp,
      requireFood: /食品|食安|餐具|餐盒|水壺|包裝|飲料|food|fda|eu\s*10\/2011|contact/.test(lower),
      requireV0: /阻燃|防火|難燃|v-0|v0|ul94|flame/.test(lower),
      wantHighStrength: /高強度|抗拉|剛性|結構|承重|tensile|strong|strength|stiff/.test(lower),
      wantImpact: /耐衝擊|抗衝擊|耐摔|摔不破|韌性|impact|tough/.test(lower),
      wantLightweight: /輕量|低密度|lightweight|light|density/.test(lower),
      wantSustainable: /永續|減碳|環保|低碳|回收|再生|生物基|sustain|carbon|recycl|bio|green|eco/.test(lower)
    };

    const interpreted = [];
    if (req.minTemp !== null) interpreted.push(`耐熱門檻 HDT ≥ ${req.minTemp}°C`);
    if (req.requireFood) interpreted.push("硬性法規：食品接觸認證 (FDA / EU 10/2011)");
    if (req.requireV0) interpreted.push("阻燃要求：UL94 V-0");
    if (req.wantSustainable) interpreted.push("永續減碳優先");
    if (req.wantHighStrength) interpreted.push("高機械強度");
    if (req.wantImpact) interpreted.push("高耐衝擊韌性");
    if (req.wantLightweight) interpreted.push("輕量化低密度");
    if (!interpreted.length) interpreted.push("全庫 14 類高分子綜合工程檢核");

    const redFlags = [];
    const recs = materials.map((m) => {
      const id = String(m.id || "");
      const name = String(m.name || id);
      const records = Array.isArray(m.grade_records) ? m.grade_records : [];
      const gradeNames = records.map((r) => r.grade || r.name).filter(Boolean).join(" / ") || "無商用牌號 (Missing)";
      const hdt = findNestedMetric(m, ["hdt_1_8mpa", "heat_deflection_temp_1_8mpa", "hdt", "heat_deflection_temperature", "vicat_softening_temp"]);
      const tensile = findNestedMetric(m, ["tensile_strength", "tensile_stress_at_yield", "tensile_stress_at_break"]);
      const density = findNestedMetric(m, ["density", "specific_gravity"]);
      const impact = findNestedMetric(m, ["charpy_notched_impact", "notched_izod_impact", "impact_strength"]);
      const blob = JSON.stringify(m);

      const blockers = [];
      const reasons = [];
      let score = 60;

      const isFoodBanned = /^rpp$/i.test(id) || /禁止用於食品|not intended for food|prohibited.*food|non-food/i.test(blob);
      const isFoodApproved = !isFoodBanned && /fda|eu\s*10\/2011|food\s*contact|食品接觸/i.test(blob);

      if (req.requireFood) {
        if (isFoodBanned) {
          blockers.push("法規紅燈攔截：原廠 TDS 明確禁止用於食品／飲料接觸");
          redFlags.push(`法規紅燈攔截（${id}）：工業再生料嚴禁直接食品接觸。`);
        } else if (!isFoodApproved) {
          blockers.push("法規未確認 (MISSING)：缺乏 FDA / EU 10/2011 食品認證紀錄");
        } else {
          score += 14;
          reasons.push("具 FDA / EU 食品接觸認證紀錄");
        }
      }
      if (req.requireV0) {
        if (!/ul\s*94\s*v-?0|\bv-?0\b/i.test(blob)) blockers.push("未具 UL94 V-0 阻燃認證");
        else { score += 15; reasons.push("符合 UL94 V-0 阻燃等級"); }
      }
      if (req.minTemp !== null) {
        if (hdt.val === null) blockers.push("HDT 為 MISSING，依零幻覺原則不予推估");
        else if (hdt.val < req.minTemp) blockers.push(`實測 HDT ${hdt.val}°C 低於需求 ${req.minTemp}°C`);
        else { score += 18; reasons.push(`實測 HDT 達 ${hdt.val}°C`); }
      }
      if (req.wantSustainable && /rpet|rpp|pla|recycl|bio/i.test(id + " " + name)) { score += 18; reasons.push("再生或生物基低碳優勢"); }
      if (req.wantHighStrength && tensile.val !== null && tensile.val >= 65) { score += 14; reasons.push(`高抗拉強度 ${tensile.val} MPa`); }
      if (req.wantImpact && impact.val !== null && impact.val >= 10) { score += 14; reasons.push(`高缺口衝擊 ${impact.val} kJ/m²`); }
      if (req.wantLightweight && density.val !== null && density.val <= 1.05) { score += 12; reasons.push(`低密度輕量化 ${density.val} g/cm³`); }

      const keySpecs = [
        `HDT: ${hdt.val !== null ? hdt.val + "°C" : "MISSING"}`,
        `抗拉: ${tensile.val !== null ? tensile.val + " MPa" : "MISSING"}`,
        `密度: ${density.val !== null ? density.val + " g/cm³" : "MISSING"}`
      ].join(" | ");

      return {
        material_id: id,
        material_name: name,
        grade: gradeNames,
        score: blockers.length ? 0 : Math.max(20, Math.min(99, score)),
        status: blockers.length ? "blocked" : "recommended",
        key_specs: keySpecs,
        rationale: blockers.length ? blockers.join("；") : (reasons.join("；") || `收錄 ${records.length} 筆原廠 TDS`),
        missing_warnings: []
      };
    }).sort((a, b) => {
      if ((a.status === "blocked") !== (b.status === "blocked")) return a.status === "blocked" ? 1 : -1;
      return b.score - a.score;
    });

    const passed = recs.filter((r) => r.status !== "blocked").slice(0, 4);
    const blocked = recs.filter((r) => r.status === "blocked").slice(0, 3);
    return {
      interpreted_requirements: interpreted,
      engineering_summary: "目前以本地真實 TDS 確定性引擎完成檢核（於 Vercel 環境變數設定 GEMINI_API_KEY 後將自動啟用大型語言模型語意推論）。",
      red_flags: redFlags,
      recommendations: [...passed, ...blocked]
    };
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

    const panel = document.createElement("section");
    panel.id = "ai-smart-requirement-panel";
    panel.style.cssText = "margin:20px auto;max-width:1200px;padding:22px 24px;border-radius:14px;background:linear-gradient(135deg,rgba(15,23,42,0.95),rgba(30,41,59,0.95));border:1px solid rgba(56,189,248,0.4);box-shadow:0 12px 32px rgba(0,0,0,0.25);color:#f8fafc;";

    const header = document.createElement("div");
    header.style.cssText = "display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;";

    const title = document.createElement("h2");
    title.textContent = "AI 工程語意選材引擎（LLM + 真實原廠 TDS 零幻覺檢索）";
    title.style.cssText = "margin:0;font-size:1.12rem;font-weight:700;color:#38bdf8;";

    const badge = document.createElement("span");
    badge.textContent = "正在偵測 AI 模型連線狀態...";
    badge.style.cssText = "font-size:0.75rem;padding:4px 10px;border-radius:999px;background:rgba(56,189,248,0.15);color:#7dd3fc;border:1px solid rgba(56,189,248,0.3);";

    header.appendChild(title);
    header.appendChild(badge);

    // 偵測後端是否已設定 GEMINI_API_KEY
    fetch("/api/ai-match/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((st) => {
        if (st && st.llm_configured) {
          badge.textContent = `Gemini AI 已就緒 (${st.default_model}) · ${st.materials_count} 類真實 TDS`;
          badge.style.background = "rgba(16,185,129,0.18)";
          badge.style.color = "#6ee7b7";
          badge.style.borderColor = "rgba(16,185,129,0.45)";
        } else {
          badge.textContent = `本地 TDS 備援模式（待設定 GEMINI_API_KEY）· ${materials.length} 類高分子`;
        }
      })
      .catch(() => {
        badge.textContent = `本地 TDS 模式 · ${materials.length} 類高分子`;
      });

    const inputRow = document.createElement("div");
    inputRow.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;";

    const input = document.createElement("input");
    input.type = "text";
    input.id = "ai-req-input";
    input.placeholder = "用自然語言描述產品應用與工況（例如：可進洗碗機高溫烘乾、耐摔且符合食安的兒童餐盒）...";
    input.style.cssText = "flex:1 1 320px;padding:12px 16px;border-radius:10px;border:1px solid rgba(148,163,184,0.4);background:rgba(15,23,42,0.85);color:#f8fafc;font-size:0.95rem;outline:none;";

    const runBtn = document.createElement("button");
    runBtn.type = "button";
    runBtn.textContent = "AI 深度選材分析";
    runBtn.style.cssText = "padding:12px 20px;border-radius:10px;border:none;background:#0284c7;color:#fff;font-weight:600;cursor:pointer;font-size:0.95rem;";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.textContent = "清除";
    clearBtn.style.cssText = "padding:12px 16px;border-radius:10px;border:1px solid rgba(148,163,184,0.35);background:transparent;color:#cbd5e1;cursor:pointer;font-size:0.9rem;";

    inputRow.appendChild(input);
    inputRow.appendChild(runBtn);
    inputRow.appendChild(clearBtn);

    const statusLine = document.createElement("div");
    statusLine.style.cssText = "margin-top:10px;font-size:0.84rem;color:#94a3b8;display:none;";

    const resultBox = document.createElement("div");
    resultBox.id = "ai-req-results";
    resultBox.style.cssText = "margin-top:16px;display:none;";

    function renderPayload(data, engineLabel) {
      while (resultBox.firstChild) resultBox.removeChild(resultBox.firstChild);

      // 1. AI 解析出的隱含工程條件
      if (Array.isArray(data.interpreted_requirements) && data.interpreted_requirements.length) {
        const tagWrap = document.createElement("div");
        tagWrap.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;";
        const lbl = document.createElement("span");
        lbl.textContent = `${engineLabel} 推論條件：`;
        lbl.style.cssText = "font-size:0.82rem;color:#94a3b8;font-weight:600;";
        tagWrap.appendChild(lbl);

        data.interpreted_requirements.forEach((reqText) => {
          const chip = document.createElement("span");
          chip.textContent = reqText;
          chip.style.cssText = "font-size:0.78rem;padding:3px 10px;border-radius:6px;background:rgba(14,165,233,0.18);color:#bae6fd;border:1px solid rgba(14,165,233,0.35);";
          tagWrap.appendChild(chip);
        });
        resultBox.appendChild(tagWrap);
      }

      // 2. AI 工程師推論摘要
      if (data.engineering_summary) {
        const summaryBox = document.createElement("div");
        summaryBox.style.cssText = "padding:12px 14px;border-radius:10px;background:rgba(30,41,59,0.85);border-left:4px solid #38bdf8;margin-bottom:12px;font-size:0.88rem;line-height:1.55;color:#e2e8f0;";
        summaryBox.textContent = data.engineering_summary;
        resultBox.appendChild(summaryBox);
      }

      // 3. 紅燈法規與安全警示
      if (Array.isArray(data.red_flags) && data.red_flags.length) {
        const flagBox = document.createElement("div");
        flagBox.style.cssText = "padding:10px 14px;border-radius:10px;background:rgba(127,29,29,0.35);border:1px solid rgba(248,113,113,0.55);margin-bottom:12px;font-size:0.84rem;color:#fecaca;";
        flagBox.textContent = "法規與零幻覺風險警示：" + data.red_flags.join(" ｜ ");
        resultBox.appendChild(flagBox);
      }

      // 4. 推薦與攔截材料卡片
      const grid = document.createElement("div");
      grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:12px;";

      (data.recommendations || []).forEach((item) => {
        const isBlocked = item.status === "blocked";
        const card = document.createElement("div");
        card.style.cssText = isBlocked
          ? "padding:14px;border-radius:10px;background:rgba(127,29,29,0.28);border:1px solid rgba(248,113,113,0.5);"
          : "padding:14px;border-radius:10px;background:rgba(15,23,42,0.82);border:1px solid rgba(52,211,153,0.45);";

        const top = document.createElement("div");
        top.style.cssText = "display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px;";

        const nameEl = document.createElement("div");
        nameEl.textContent = `[${item.material_id}] ${item.material_name}${item.grade ? " · " + item.grade : ""}`;
        nameEl.style.cssText = "font-weight:700;font-size:0.9rem;color:#f1f5f9;";

        const scoreEl = document.createElement("span");
        scoreEl.textContent = isBlocked ? "紅燈攔截" : `${item.score}% 契合`;
        scoreEl.style.cssText = isBlocked
          ? "font-size:0.76rem;font-weight:700;padding:2px 8px;border-radius:6px;white-space:nowrap;background:#dc2626;color:#fff;"
          : "font-size:0.76rem;font-weight:700;padding:2px 8px;border-radius:6px;white-space:nowrap;background:#059669;color:#fff;";

        top.appendChild(nameEl);
        top.appendChild(scoreEl);
        card.appendChild(top);

        if (item.key_specs) {
          const specsEl = document.createElement("div");
          specsEl.textContent = item.key_specs;
          specsEl.style.cssText = "font-size:0.77rem;color:#94a3b8;margin-bottom:6px;";
          card.appendChild(specsEl);
        }

        const detailEl = document.createElement("div");
        detailEl.textContent = item.rationale || "";
        detailEl.style.cssText = isBlocked ? "font-size:0.82rem;color:#fca5a5;line-height:1.45;" : "font-size:0.82rem;color:#a7f3d0;line-height:1.45;";
        card.appendChild(detailEl);

        if (Array.isArray(item.missing_warnings) && item.missing_warnings.length) {
          const missEl = document.createElement("div");
          missEl.textContent = "MISSING 提醒：" + item.missing_warnings.join("；");
          missEl.style.cssText = "margin-top:6px;font-size:0.76rem;color:#fde68a;";
          card.appendChild(missEl);
        }

        grid.appendChild(card);
      });

      resultBox.appendChild(grid);
      resultBox.style.display = "block";
    }

    let isSubmitting = false;

    async function runSearch() {
      if (isSubmitting) {
        return;
      }
      const q = input.value.trim();
      if (!q) {
        resultBox.style.display = "none";
        statusLine.style.display = "none";
        return;
      }

      isSubmitting = true;
      runBtn.disabled = true;
      runBtn.textContent = "AI 深度分析中...";
      statusLine.style.display = "block";
      statusLine.textContent = "正在呼叫 Gemini AI 語意引擎解析工況並核對原廠 TDS 資料庫...";

      try {
        const res = await fetch("/api/ai-match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: q })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.engine === "gemini-llm") {
            statusLine.textContent = `已完成真實 AI 語意分析（模型：${data.model}｜已通過零幻覺與法規紅燈雙重校驗）`;
            badge.textContent = `Gemini AI 運作中 (${data.model}) · Zero-Hallucination`;
            badge.style.background = "rgba(16,185,129,0.18)";
            badge.style.color = "#6ee7b7";
            renderPayload(data, "Gemini AI");
            return;
          }
          statusLine.textContent = data.reason || "已自動切換本地真實 TDS 引擎。";
        } else {
          statusLine.textContent = "後端 AI 介面未回應，已自動切換本地真實 TDS 引擎。";
        }
      } catch (_) {
        statusLine.textContent = "無法連線至 /api/ai-match，已自動切換本地真實 TDS 引擎。";
      } finally {
        isSubmitting = false;
        runBtn.disabled = false;
        runBtn.textContent = "AI 深度選材分析";
      }

      const fallback = localFallbackEvaluate(materials, q);
      renderPayload(fallback, "本地 TDS 引擎");
    }

    runBtn.addEventListener("click", runSearch);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") runSearch(); });
    clearBtn.addEventListener("click", () => {
      input.value = "";
      resultBox.style.display = "none";
      statusLine.style.display = "none";
    });

    panel.appendChild(header);
    panel.appendChild(inputRow);
    panel.appendChild(statusLine);
    panel.appendChild(resultBox);

    const target = document.querySelector("main") || document.querySelector(".container") || document.body;
    target.insertBefore(panel, target.firstChild);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountSmartBox);
  else mountSmartBox();
})();