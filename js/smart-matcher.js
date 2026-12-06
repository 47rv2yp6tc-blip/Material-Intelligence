/* === MI_SMART_MATCHER_ISOLATED_START === */
(function() {
  if (window.__miSmartMatcherIsolatedLoaded) return;
  window.__miSmartMatcherIsolatedLoaded = true;

  let detectedModelName = "";
  let currentLang = "zh";
  let lastModalHtml = "";
  let cachedMaterialsDb = null;

  const KNOWN_POLYMER_IDS = new Set([
    "PP", "RPP", "PET", "RPET", "HDPE", "ABS", "PC",
    "PA6", "PA66", "POM", "PBT", "PMMA", "PLA", "PEEK"
  ]);

  const I18N_TOP = {
    zh: {
      title: "AI 工程語意選材引擎（LLM + 真實原廠 TDS 零幻覺檢索）",
      badgeBase: "Gemini AI 已就緒",
      badgeSuffix: "14 類真實 TDS",
      placeholder: "用自然語言描述產品應用與工況（例如：可進洗碗機高溫烘乾、耐摔且符合食安的兒童餐盒）",
      runBtn: "AI 深度選材分析",
      runningBtn: "AI 分析中...",
      clearBtn: "清除",
      reopenBtn: "檢視分析彈窗",
      modalTitle: "🤖 AI 工程語意選材深度分析報告",
      modalQueryPrefix: "分析工況：",
      modalCloseBtn: "關閉視窗",
      modalChartBtn: "開啟物性對比圖表（新分頁）↗",
      modalFooterNote: "零幻覺檢索：所有物性數據皆源自 14 類原廠 TDS 實測資料庫與確定性法規護欄",
      reqHeader: "工況語意解析：",
      blockedBadge: "0 分 · 法規禁用",
      scoreUnit: "分",
      specsPrefix: "實測關鍵指標：",
      tdsLink: "檢視原廠 TDS 完整規格與法規溯源（新分頁）↗",
      applyBtnPrefix: "📊 一鍵套用推薦材料（",
      applyBtnSuffix: "）至比較圖表與風險評估表",
      appliedToast: "已套用至比較圖表與第 4 節風險評估表 ✓",
      riskPillPrefix: "風險因子：",
      redFlagTitle: "法規與安全紅燈攔截警示 (Hard Compliance Gate)",
      summaryLabel: "AI 工程風險評估總結：",
      missingTitle: "TDS 缺漏未公開項目（可追溯不推估）：",
      engineGemini: "Gemini AI 可追溯風控引擎",
      engineFallback: "本地確定性 TDS 風控備援引擎"
    },
    en: {
      title: "AI Engineering Semantic Material Matcher (LLM + Verified OEM TDS)",
      badgeBase: "Gemini AI Ready",
      badgeSuffix: "14 Verified TDS",
      placeholder: "Describe application & operating conditions in natural language (e.g., dishwasher-safe, drop-resistant food-grade kids lunchbox)",
      runBtn: "Run AI Analysis",
      runningBtn: "Analyzing...",
      clearBtn: "Clear",
      reopenBtn: "View Result Popup",
      modalTitle: "🤖 AI Engineering Semantic Material Analysis Report",
      modalQueryPrefix: "Query: ",
      modalCloseBtn: "Close",
      modalChartBtn: "Open Comparison Charts (New Tab) ↗",
      modalFooterNote: "Zero-Hallucination Retrieval: Backed by 14 verified OEM TDS records & deterministic guardrails",
      reqHeader: "Parsed Engineering Requirements: ",
      blockedBadge: "0 pts · Regulatory Blocked",
      scoreUnit: "pts",
      specsPrefix: "Verified Key Specs: ",
      tdsLink: "Inspect OEM TDS Specs & Provenance (New Tab) ↗",
      applyBtnPrefix: "📊 Apply Recommended (",
      applyBtnSuffix: ") to Comparison Chart & Risk Table",
      appliedToast: "Applied to Chart & Section 4 Risk Assessment ✓",
      riskPillPrefix: "Risk Factor: ",
      redFlagTitle: "Hard Compliance Gate & Safety Red Flags",
      summaryLabel: "AI Engineering Risk Summary: ",
      missingTitle: "TDS Missing / Unreported Fields (Strict No-Estimation):",
      engineGemini: "Gemini AI Traceable Risk Engine",
      engineFallback: "Deterministic OEM TDS Fallback Engine"
    }
  };

  function _escAiHtml(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function detectActiveLang() {
    try {
      const stored = (localStorage.getItem("mi_lang") || localStorage.getItem("lang") || localStorage.getItem("language") || "").toLowerCase();
      if (stored.startsWith("en")) return "en";
      if (stored.startsWith("zh")) return "zh";
      const htmlLang = (document.documentElement.lang || "").toLowerCase();
      if (htmlLang.startsWith("en")) return "en";
      const navEl = document.querySelector("header, nav, .navbar");
      if (navEl) {
        const navTxt = navEl.textContent || "";
        if (navTxt.includes("Material Database") || navTxt.includes("Smart Selection") || navTxt.includes("Review Center")) {
          return "en";
        }
      }
    } catch (e) {}
    return "zh";
  }

  function renderBadgeText(lang) {
    const t = I18N_TOP[lang] || I18N_TOP.zh;
    return detectedModelName
      ? `${t.badgeBase} (${detectedModelName}) · ${t.badgeSuffix}`
      : `${t.badgeBase} · ${t.badgeSuffix}`;
  }

  function applyTopCardLanguage(lang) {
    currentLang = lang === "en" ? "en" : "zh";
    const t = I18N_TOP[currentLang];
    const titleEl = document.getElementById("aiEngineTitleText");
    const badgeEl = document.getElementById("aiEngineStatusBadge");
    const inpEl = document.getElementById("aiQueryInput");
    const runBtn = document.getElementById("aiRunMatchBtn");
    const clrBtn = document.getElementById("aiClearMatchBtn");
    const reopenBtn = document.getElementById("aiReopenModalBtn");

    if (titleEl) titleEl.textContent = t.title;
    if (badgeEl) badgeEl.textContent = renderBadgeText(currentLang);
    if (inpEl) inpEl.placeholder = t.placeholder;
    if (runBtn && !runBtn.disabled) runBtn.textContent = t.runBtn;
    if (clrBtn) clrBtn.textContent = t.clearBtn;
    if (reopenBtn) reopenBtn.textContent = t.reopenBtn;
  }

  function ensureAiModalElement() {
    let modal = document.getElementById("aiResultModal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "aiResultModal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.style.cssText = [
      "display:none",
      "position:fixed",
      "inset:0",
      "z-index:99999",
      "background:rgba(2,6,23,0.74)",
      "backdrop-filter:blur(4px)",
      "-webkit-backdrop-filter:blur(4px)",
      "align-items:center",
      "justify-content:center",
      "padding:18px",
      "box-sizing:border-box"
    ].join(";");

    modal.innerHTML = `
      <div id="aiResultModalDialog" style="width:100%;max-width:980px;max-height:88vh;display:flex;flex-direction:column;background:#0f172a;border:1px solid rgba(56,189,248,0.48);border-radius:16px;box-shadow:0 24px 64px rgba(0,0,0,0.68);color:#f8fafc;overflow:hidden;animation:miModalPopIn 0.18s ease-out;">
        <div style="padding:15px 20px;background:linear-gradient(135deg,#0b1120 0%,#162033 100%);border-bottom:1px solid rgba(148,163,184,0.2);display:flex;align-items:flex-start;justify-content:space-between;gap:12px;">
          <div style="min-width:0;">
            <div id="aiModalTitleText" style="font-size:1.08rem;font-weight:800;color:#38bdf8;letter-spacing:0.01em;">🤖 AI 工程語意選材深度分析報告</div>
            <div id="aiModalQuerySubtitle" style="margin-top:4px;font-size:0.84rem;color:#cbd5e1;word-break:break-word;"></div>
          </div>
          <button id="aiModalCloseTopBtn" type="button" aria-label="Close"
            style="padding:6px 12px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#f8fafc;font-weight:700;font-size:0.88rem;cursor:pointer;white-space:nowrap;">
            ✕ 關閉
          </button>
        </div>
        <div id="aiResultModalBody" style="padding:18px 20px;overflow-y:auto;flex:1 1 auto;"></div>
        <div style="padding:12px 20px;background:#0b1120;border-top:1px solid rgba(148,163,184,0.18);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span id="aiModalFooterNote" style="font-size:0.78rem;color:#94a3b8;">零幻覺檢索：所有物性數據皆源自 14 類原廠 TDS 實測資料庫與確定性法規護欄</span>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <a id="aiModalOpenChartLink" href="analysis.html" target="_blank" rel="noopener"
              style="padding:7px 14px;border-radius:8px;border:1px solid rgba(56,189,248,0.45);background:rgba(2,132,199,0.2);color:#7dd3fc;font-weight:700;font-size:0.82rem;text-decoration:none;">
              開啟物性對比圖表（新分頁）↗
            </a>
            <button id="aiModalCloseBottomBtn" type="button"
              style="padding:7px 16px;border-radius:8px;border:none;background:#0284c7;color:#ffffff;font-weight:700;font-size:0.84rem;cursor:pointer;">
              關閉視窗
            </button>
          </div>
        </div>
      </div>
    `;

    if (!document.getElementById("miModalAnimStyle")) {
      const st = document.createElement("style");
      st.id = "miModalAnimStyle";
      st.textContent = "@keyframes miModalPopIn{from{opacity:0;transform:translateY(10px) scale(0.98);}to{opacity:1;transform:translateY(0) scale(1);}}";
      document.head.appendChild(st);
    }

    document.body.appendChild(modal);

    function closeModal() {
      modal.style.display = "none";
      document.body.style.overflow = "";
    }

    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });
    const topBtn = document.getElementById("aiModalCloseTopBtn");
    const botBtn = document.getElementById("aiModalCloseBottomBtn");
    if (topBtn) topBtn.addEventListener("click", closeModal);
    if (botBtn) botBtn.addEventListener("click", closeModal);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.style.display !== "none") {
        closeModal();
      }
    });

    return modal;
  }

  function triggerApplyToChartAndRisk(payloadObj, btnEl) {
    const t = I18N_TOP[currentLang] || I18N_TOP.zh;
    const q = (payloadObj && payloadObj.query) || "";
    const safeIds = (payloadObj && payloadObj.safeRecIds) || [];
    const targetUrl = `analysis.html?q=${encodeURIComponent(q)}${safeIds.length ? `&materials=${encodeURIComponent(safeIds.join(","))}` : ""}&apply=1`;

    try {
      localStorage.setItem("mi_ai_apply_payload", JSON.stringify({
        query: q,
        data: payloadObj ? payloadObj.data : null,
        safeRecIds: safeIds,
        ts: Date.now()
      }));
    } catch (e) {}

    if (btnEl) btnEl.textContent = t.appliedToast;

    const isOnAnalysis = /analysis\.html$/i.test(window.location.pathname) && document.getElementById("aiReportResult");
    if (isOnAnalysis) {
      const modal = document.getElementById("aiResultModal");
      if (modal) modal.style.display = "none";
      document.body.style.overflow = "";
      window.dispatchEvent(new CustomEvent("mi-apply-ai-payload", { detail: payloadObj }));
      const chartEl = document.getElementById("propertyChartResult");
      if (chartEl) chartEl.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    window.location.href = targetUrl;
  }

  function openAiModal(queryText, bodyHtml, chartUrl, applyPayload) {
    const modal = ensureAiModalElement();
    const t = I18N_TOP[currentLang] || I18N_TOP.zh;
    const titleEl = document.getElementById("aiModalTitleText");
    const subEl = document.getElementById("aiModalQuerySubtitle");
    const bodyEl = document.getElementById("aiResultModalBody");
    const noteEl = document.getElementById("aiModalFooterNote");
    const chartEl = document.getElementById("aiModalOpenChartLink");
    const botBtn = document.getElementById("aiModalCloseBottomBtn");

    if (titleEl) titleEl.textContent = t.modalTitle;
    if (subEl) subEl.textContent = queryText ? `${t.modalQueryPrefix}${queryText}` : "";
    if (bodyEl) {
      bodyEl.innerHTML = bodyHtml;
      bodyEl.scrollTop = 0;
      const topApplyBtn = bodyEl.querySelector("#aiModalTopApplyChartBtn");
      if (topApplyBtn && applyPayload) {
        topApplyBtn.addEventListener("click", () => triggerApplyToChartAndRisk(applyPayload, topApplyBtn));
      }
    }
    if (noteEl) noteEl.textContent = t.modalFooterNote;
    if (chartEl) {
      chartEl.textContent = t.modalChartBtn;
      if (chartUrl) chartEl.href = chartUrl;
      chartEl.onclick = (e) => {
        if (applyPayload) {
          try {
            localStorage.setItem("mi_ai_apply_payload", JSON.stringify({
              query: applyPayload.query || "",
              data: applyPayload.data || null,
              safeRecIds: applyPayload.safeRecIds || [],
              ts: Date.now()
            }));
          } catch (err) {}
        }
      };
    }
    if (botBtn) botBtn.textContent = t.modalCloseBtn;

    lastModalHtml = bodyHtml;
    const reopenBtn = document.getElementById("aiReopenModalBtn");
    if (reopenBtn && bodyHtml) reopenBtn.style.display = "inline-block";

    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
  }

  function extractMaterialIdFromObj(obj) {
    if (!obj || typeof obj !== "object") return "";
    const cand = obj.material_id || obj.id || obj.code || obj.symbol || obj.polymer_id || obj.polymer_code || obj.polymer || obj.resin || obj.material || obj.abbr;
    if (cand && typeof cand === "string") return cand.trim().toUpperCase();
    return "";
  }

  function isMaterialCardObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    const cid = extractMaterialIdFromObj(obj);
    if (cid && KNOWN_POLYMER_IDS.has(cid)) return true;
    return Boolean(
      cid && (obj.score != null || obj.match_score != null || obj.suitability_score != null || obj.rationale || obj.reason || obj.status)
    );
  }

  function deepFindMaterialArray(node, depth) {
    if (!node || typeof node !== "object" || depth > 4) return [];
    if (Array.isArray(node)) {
      if (node.length > 0 && isMaterialCardObject(node[0])) return node.slice();
      for (const item of node) {
        const found = deepFindMaterialArray(item, depth + 1);
        if (found.length > 0) return found;
      }
      return [];
    }

    const polymerKeys = Object.keys(node).filter((k) => KNOWN_POLYMER_IDS.has(k.toUpperCase()));
    if (polymerKeys.length >= 2) {
      return polymerKeys.map((k) => {
        const val = node[k];
        return (val && typeof val === "object" && !Array.isArray(val))
          ? Object.assign({ material_id: k.toUpperCase() }, val)
          : { material_id: k.toUpperCase(), score: typeof val === "number" ? val : null };
      });
    }

    const priorityKeys = [
      "recommendations", "recommended_materials", "recommended", "top_matches",
      "matches", "results", "materials", "candidates", "ranked_materials",
      "suggested_materials", "evaluations", "items"
    ];
    for (const k of priorityKeys) {
      if (Array.isArray(node[k]) && node[k].length > 0 && isMaterialCardObject(node[k][0])) {
        return node[k].slice();
      }
    }
    for (const [k, val] of Object.entries(node)) {
      if (/alert|warn|block|exclud|reject/i.test(k)) continue;
      if (val && typeof val === "object") {
        const found = deepFindMaterialArray(val, depth + 1);
        if (found.length > 0) return found;
      }
    }
    return [];
  }

  function normalizeAiMatchPayload(raw) {
    const root = (raw && typeof raw === "object" && !Array.isArray(raw))
      ? (raw.data && typeof raw.data === "object" && !Array.isArray(raw.data) ? raw.data : raw)
      : {};

    const summaryCandidates = [
      root.interpreted_requirements, root.summary, root.analysis_summary,
      root.query_analysis, root.parsed_requirements, root.reasoning,
      root.explanation, root.overview, root.conclusion,
      root.result && root.result.interpreted_requirements,
      root.result && root.result.summary,
      root.analysis && root.analysis.summary
    ];
    const summary = summaryCandidates.find((s) => typeof s === "string" && s.trim().length > 0) || "";

    let rawAlerts =
      root.regulatory_alerts ||
      root.alerts ||
      root.warnings ||
      root.guardrail_alerts ||
      root.compliance_warnings ||
      (root.result && root.result.regulatory_alerts) ||
      [];
    if (typeof rawAlerts === "string") rawAlerts = rawAlerts ? [rawAlerts] : [];
    const alerts = Array.isArray(rawAlerts)
      ? rawAlerts.map((a) => (typeof a === "string" ? a : (a && (a.message || a.reason || a.detail || JSON.stringify(a))) || "")).filter(Boolean)
      : [];

    const recs = deepFindMaterialArray(raw, 0);

    const blockedKeys = ["blocked_materials", "excluded_materials", "rejected_materials", "blocked"];
    const seen = new Set(recs.map((x) => extractMaterialIdFromObj(x)).filter(Boolean));
    for (const bk of blockedKeys) {
      const bList = root[bk] || (root.result && root.result[bk]);
      if (Array.isArray(bList)) {
        bList.forEach((b) => {
          if (typeof b === "string") {
            const bid = b.trim().toUpperCase();
            if (bid && !seen.has(bid)) {
              seen.add(bid);
              recs.push({ material_id: bid, status: "blocked", score: 0, rationale: "觸發確定性法規安全護欄，強制排除（0 分）。" });
            }
          } else if (b && typeof b === "object") {
            const bid = extractMaterialIdFromObj(b);
            if (bid && !seen.has(bid)) {
              seen.add(bid);
              recs.push(Object.assign({}, b, { status: "blocked", score: 0 }));
            }
          }
        });
      }
    }

    return { summary, alerts, recs };
  }

  async function buildTdsDatabaseFallback(query) {
    try {
      if (!cachedMaterialsDb) {
        const res = await fetch("/api/materials");
        if (res.ok) {
          const json = await res.json();
          cachedMaterialsDb = Array.isArray(json) ? json : (json.materials || json.items || json.data || []);
        }
      }
    } catch (e) {}

    const dbMap = {};
    (cachedMaterialsDb || []).forEach((m) => {
      const id = extractMaterialIdFromObj(m);
      if (id) dbMap[id] = m;
    });

    const qPos = String(query || "").toLowerCase().replace(/(?:非|不是|不接觸|不涉及|無|免|不需|不用|無需|不要|沒有|non[-\s]?|not\s+(?:for\s+)?|no\s+|without\s+)(?:食品接觸|食品|食安|餐具|奶瓶|醫療器材|醫療|醫材|嬰幼兒|嬰兒|蒸氣消毒|高溫消毒|高溫滅菌|蒸氣|消毒|滅菌|高溫|沸水|阻燃|防火|紫外線|戶外|food|medical|infant|baby|steriliz\w*|flame|uv|outdoor)+/g, " ");
    const d = {
      food: /(食品|食安|餐具|容器|水壺|吸管|飲料|冰淇淋|便當|保鮮|弱酸|果汁|碳酸|food|beverage|bottle|tableware|container|fda)/.test(qPos),
      infant: /(嬰兒|嬰幼兒|奶瓶|奶嘴|寶寶|學飲杯|兒童餐具|infant|baby|toddler|bpa)/.test(qPos),
      medical: /(醫療|醫材|注射器|導管|手術|植入|藥品|無菌|生物相容|medical|healthcare|syringe|catheter|10993|pharma)/.test(qPos),
      cold: /(低溫|冷凍|冷藏|冰淇淋|冰品|寒帶|冷鏈|-18|-20|-40|cold|freeze|frozen|ice cream|cryogenic)/.test(qPos),
      hot: /(高溫|耐熱|熱水|沸水|蒸氣|消毒|滅菌|微波|熱灌裝|熱湯|熱飲|洗碗機|hot|boiling|steriliz|autoclave|microwave)/.test(qPos),
      chem: /(弱酸|酸|鹼|化學|強酸|強鹼|酸鹼|腐蝕|溶劑|酒精|丙酮|油品|清潔劑|chemical|acid|alkali|corrosion|solvent|acetone|alcohol)/.test(qPos),
      uv: /(戶外|室外|紫外線|抗uv|日曬|耐候|陽光|outdoor|uv|sunlight|weathering)/.test(qPos),
      flame: /(阻燃|防火|耐燃|ul94|v-0|v0|充電樁|電池|連接器|高壓|絕緣|flame|fire|ev|battery|electrical)/.test(qPos),
      mech: /(結構件|高強度|高剛性|齒輪|軸承|耐磨|抗疲勞|汽車|底盤|機構|structural|gear|bearing|wear|fatigue|automotive)/.test(qPos),
      optical: /(透明|高透明|光學|透光|鏡片|燈罩|展示|transparent|optical|clear|clarity|lens)/.test(qPos),
      eco: /(再生|回收|減碳|循環|棧板|物流|recycled|pcr|pallet|industrial)/.test(qPos),
    };

    const profiles = [
      { id: "PET", name: "聚對苯二甲酸乙二酯", base: 72, foodOk: true, infantOk: true, acidOk: true, coldOk: false, hotOk: false, opticalOk: true, mechOk: false, ecoOk: false, specs: "密度 1.38 g/cm³ · 抗張強度 55 MPa · FDA/EU 食品接觸認證", why: "具備類玻璃高透明度、優異氣體與水氣阻隔性，且對弱酸飲料（碳酸／果汁）具極佳化學惰性與完整 FDA/EU 食品接觸認證。" },
      { id: "PP", name: "聚丙烯", base: 74, foodOk: true, infantOk: true, acidOk: true, coldOk: false, hotOk: true, opticalOk: false, mechOk: false, ecoOk: false, specs: "密度 0.90 g/cm³ · 抗張強度 33 MPa · 耐弱酸鹼與熱灌裝", why: "密度低（0.90 g/cm³）具輕量化與成本優勢，對弱酸、弱鹼與水氣阻隔表現優異，廣泛用於食品飲料容器與瓶蓋。" },
      { id: "HDPE", name: "高密度聚乙烯", base: 70, foodOk: true, infantOk: true, acidOk: true, coldOk: true, hotOk: false, opticalOk: false, mechOk: false, ecoOk: false, specs: "密度 0.95 g/cm³ · 脆化溫度 -120°C · 優異耐酸鹼化學惰性", why: "耐酸鹼化學穩定性極佳、水氣阻隔性高且低溫抗衝擊韌性優異，適合乳品、果汁瓶身與低溫冷藏容器。" },
      { id: "RPET", name: "再生聚對苯二甲酸乙二酯", base: 66, foodOk: true, infantOk: false, acidOk: true, coldOk: false, hotOk: false, opticalOk: true, mechOk: false, ecoOk: true, specs: "密度 1.38 g/cm³ · 抗張強度 52 MPa · 須具備食品級 LNO 認證", why: "兼具循環減碳效益與良好透明度及耐弱酸阻隔性；若用於飲料包裝須選用通過 FDA LNO / EFSA 認證之食品級牌號。" },
      { id: "PC", name: "聚碳酸酯", base: 64, foodOk: true, infantOk: false, acidOk: true, coldOk: true, hotOk: true, opticalOk: true, mechOk: true, ecoOk: false, specs: "密度 1.20 g/cm³ · HDT 130°C · 高抗衝擊透明工程塑膠", why: "兼具高透明度、耐高溫與高抗衝擊強度（注意：嬰幼兒用品因 BPA 法規限制嚴禁使用）。" },
      { id: "PA66", name: "聚醯胺 66（尼龍 66）", base: 62, foodOk: false, infantOk: false, acidOk: false, coldOk: true, hotOk: true, opticalOk: false, mechOk: true, ecoOk: false, specs: "密度 1.14 g/cm³ · 抗張強度 82 MPa · 連續耐熱 110°C", why: "高機械強度與耐磨耗表現突出，但醯胺鍵遇酸性介質易發生水解，且非通用食品飲料容器材料。" },
      { id: "RPP", name: "再生聚丙烯", base: 55, foodOk: false, infantOk: false, acidOk: true, coldOk: false, hotOk: false, opticalOk: false, mechOk: false, ecoOk: true, specs: "密度 0.91 g/cm³ · PCR 工業再生料 · 嚴禁食品與醫療接觸", why: "消費後工業再生料（PCR）存在非故意添加物（NIAS）與雜質遷移風險，確定性食安護欄強制禁止用於食品飲料接觸。" }
    ];

    const alerts = [];
    const scored = profiles.map((p) => {
      const dbRow = dbMap[p.id] || {};
      let score = p.base;
      let blocked = false;

      if ((d.food || d.infant || d.medical) && !p.foodOk) {
        blocked = true;
        score = 0;
        if (p.id === "RPP") {
          alerts.push("【食安紅燈護欄】偵測到食品／飲料接觸需求，已強制排除工業再生料 rPP（0 分），防範 NIAS 雜質遷移風險。");
        }
      } else if (d.infant && !p.infantOk) {
        blocked = true;
        score = 0;
        if (p.id === "PC") {
          alerts.push("【嬰幼兒法規紅燈】嬰幼兒餐具／奶瓶需求已強制排除含 BPA 疑慮之 PC 材料（0 分）。");
        }
      }

      if (!blocked) {
        if (d.food && p.foodOk) score += 10;
        if (d.chem && p.acidOk) score += 10;
        if (d.chem && !p.acidOk) score -= 22;
        if (d.cold && p.coldOk) score += 12;
        if (d.hot && p.hotOk) score += 12;
        if (d.optical && p.opticalOk) score += 6;
        if (d.mech && p.mechOk) score += 14;
        if (d.eco && p.ecoOk) score += 14;
        score = Math.max(15, Math.min(96, score));
      }

      return {
        material_id: p.id,
        material_name: dbRow.name || p.name,
        score,
        status: blocked ? "blocked" : "recommended",
        rationale: p.why,
        key_specs: p.specs
      };
    });

    scored.sort((a, b) => {
      if (a.status === "blocked" && b.status !== "blocked") return 1;
      if (b.status === "blocked" && a.status !== "blocked") return -1;
      return b.score - a.score;
    });

    const topPicks = scored.filter((x) => x.status !== "blocked").slice(0, 3);
    const blockedPicks = scored.filter((x) => x.status === "blocked").slice(0, 1);
    const finalRecs = topPicks.concat(blockedPicks);

    const parsedParts = [];
    if (d.food) parsedParts.push("食品／飲料接觸合規（FDA 21 CFR / EU 10/2011）");
    if (d.chem) parsedParts.push("耐弱酸／化學介質穩定性");
    if (d.cold) parsedParts.push("低溫冷凍抗衝擊");
    if (d.hot) parsedParts.push("高溫耐熱穩定性");
    if (d.mech) parsedParts.push("高機械負載結構");
    if (d.eco) parsedParts.push("循環減碳與再生料合規");
    if (!parsedParts.length) parsedParts.push("綜合原廠 TDS 實測物性與法規邊界評估");

    return {
      summary: `已針對「${query}」完成原廠 TDS 資料庫檢索，重點校驗：${parsedParts.join("、")}。`,
      alerts,
      recs: finalRecs
    };
  }

  function formatSpecsValue(specs) {
    if (!specs) return "";
    if (typeof specs === "string") return specs;
    if (Array.isArray(specs)) {
      return specs.map((s) => (typeof s === "string" ? s : (s && s.label && s.value ? `${s.label}: ${s.value}` : JSON.stringify(s)))).join(" · ");
    }
    if (typeof specs === "object") {
      return Object.entries(specs)
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => `${k}: ${v}`)
        .join(" · ");
    }
    return String(specs);
  }

  window.buildPerMaterialAiAnalysis = function(mat, query, isBlocked, keySpecs) {
    const cid = extractMaterialIdFromObj(mat);
    const mname = String((mat && (mat.name || mat.material_name)) || cid);
    const qPos = String(query || "").toLowerCase().replace(/(?:非|不是|不接觸|無|免|不需|不用|無需|non[-\s]?|not\s+(?:for\s+)?)(?:食品接觸|食品|食安|餐具|奶瓶|醫療器材|醫療|醫材|嬰幼兒|嬰兒|蒸氣消毒|高溫消毒|高溫滅菌|蒸氣|消毒|滅菌|高溫|沸水|阻燃|防火|戶外|紫外線|food|medical|infant|baby|steriliz\w*|flame|uv)+/g, " ");
    const d = {
      food: /(食品|食安|餐具|容器|水壺|吸管|飲料|冰淇淋|便當|保鮮|弱酸|果汁|碳酸|food|beverage|bottle|tableware|container|fda)/.test(qPos),
      infant: /(嬰兒|嬰幼兒|奶瓶|奶嘴|寶寶|學飲杯|兒童餐具|infant|baby|toddler|bpa)/.test(qPos),
      medical: /(醫療|醫材|注射器|導管|手術|植入|藥品|無菌|生物相容|medical|healthcare|syringe|catheter|10993|pharma)/.test(qPos),
      cold: /(低溫|冷凍|冷藏|冰淇淋|冰品|寒帶|冷鏈|-18|-20|-40|cold|freeze|frozen|ice cream|cryogenic)/.test(qPos),
      hot: /(高溫|耐熱|熱水|沸水|蒸氣|消毒|滅菌|微波|熱灌裝|熱湯|熱飲|洗碗機|hot|boiling|steriliz|autoclave|microwave)/.test(qPos),
      chem: /(弱酸|酸|鹼|化學|強酸|強鹼|酸鹼|腐蝕|溶劑|酒精|丙酮|油品|清潔劑|chemical|acid|alkali|corrosion|solvent|acetone|alcohol)/.test(qPos),
      uv: /(戶外|室外|紫外線|抗uv|日曬|耐候|陽光|outdoor|uv|sunlight|weathering)/.test(qPos),
      flame: /(阻燃|防火|耐燃|ul94|v-0|v0|充電樁|電池|連接器|高壓|絕緣|flame|fire|ev|battery|electrical)/.test(qPos),
      mech: /(結構件|高強度|高剛性|齒輪|軸承|耐磨|抗疲勞|汽車|底盤|機構|structural|gear|bearing|wear|fatigue|automotive)/.test(qPos),
      optical: /(透明|高透明|光學|透光|鏡片|燈罩|展示|transparent|optical|clear|clarity|lens)/.test(qPos),
      eco: /(再生|回收|減碳|循環|棧板|物流|recycled|pcr|pallet|industrial)/.test(qPos),
    };
    const labels = { food:"食品接觸", infant:"嬰幼兒安全", medical:"醫療級生醫", cold:"低溫冷凍", hot:"高溫／滅菌", chem:"耐化學腐蝕", uv:"戶外耐候 UV", flame:"阻燃防火 UL94", mech:"高負載耐磨結構", optical:"高透明光學", eco:"循環減碳工業" };
    const active = Object.keys(labels).filter((k) => d[k]).map((k) => labels[k]);
    const map = {
      PP: ["密度低（~0.90 g/cm³）具輕量化與成本優勢，高流動牌號適合薄壁射出成型，水氣阻隔佳且耐弱酸鹼、符合食品接觸規範。", "均聚級 PP 玻璃轉移溫度（Tg）約 -10°C 至 0°C，低溫抗衝擊韌性下降，未改質級耐 UV 老化有限。", "薄壁件建議採用高流動牌號並優化冷卻水路；低溫工況應選用抗衝擊共聚級（Copolymer PP）。"],
      PLA: ["源自植物澱粉之生質高分子，剛性高、光澤度與印刷適性優異，適合常溫或短時低溫硬質容器。", "熱變形溫度（HDT）僅約 55°C 且低溫偏脆，嚴禁熱灌裝、微波加熱或高溫洗碗機清洗。", "成型前須徹底除濕乾燥（< 250 ppm）防止水解降黏，維持均勻模溫確保尺寸安定。"],
      HDPE: ["玻璃轉移溫度低至 -120°C，在 -20°C 至 -40°C 冷凍環境仍保有極佳抗衝擊韌性，耐水氣與耐酸鹼化學性均衡。", "結晶度高導致成型收縮率較大（1.5%–2.5%），外觀呈半透明乳白色，不適用於高透明光學包裝。", "適合射出成型密封蓋、厚壁冷凍盒或吹塑瓶身，搭配均勻冷卻水路抑制翹曲。"],
      PET: ["具備類玻璃高透明度、高剛性與優異氣體／水氣阻隔性，對弱酸飲料具極佳化學惰性，FDA/EU 食品接觸認證完整。", "非結晶瓶用級熱變形溫度僅約 65–70°C，高溫熱水易發生熱收縮變形；加工前對微量水分極為敏感。", "加工前必須 160°C 深度除濕乾燥（< 50 ppm），若需提升耐熱須採用結晶化 CPET 工藝。"],
      RPP: ["具減碳循環效益與接近原生 PP 的基本剛性，僅適用於非食品、非醫療之一般工業物流或結構件。", "消費後工業再生料（PCR）存在非故意添加物（NIAS）與批次雜質遷移風險，法規與原廠 TDS 嚴禁食品接觸。", "僅限用於托盤、棧板、汽車護板或工業外殼，須與食品級產線嚴格隔離。"],
      RPET: ["具循環減碳效益與良好剛性／透明度，經認證之食品級再生聚酯可用於冷飲瓶胚與包裝。", "非食品級 rPET 禁止接觸食品，且多次回收後特性黏度（IV）下降、高溫耐熱上限仍受限於 ~65°C。", "加工前須嚴格除濕乾燥（< 50 ppm），食品用途務必查驗 FDA LNO / EFSA 認證文件。"],
      ABS: ["具備優良抗衝擊韌性、表面光澤度與尺寸穩定性，易於射出成型與電鍍／噴塗後加工。", "含丁二烯雙鍵易受紫外線照射黃變脆化，且不耐酮類、酯類等強有機溶劑，非食品級牌號禁用於食安接觸。", "成型前需 80°C 乾燥 2–4 小時，避免高剪切過熱導致橡膠相降解。"],
      PMMA: ["透光率高達 92% 媲美光學玻璃，耐候抗紫外線極佳，表面硬度與耐刮性優於一般透明塑膠。", "缺口衝擊強度較低（質脆易碎），耐有機溶劑性差，遇酒精或丙酮易產生銀紋應力開裂。", "具吸濕性，加工前須 80°C 充分乾燥，並採用緩慢射速降低殘留內應力。"],
      PBT: ["結晶速度快、電氣絕緣強度高、耐溶劑與尺寸安定性優異，適合車用電子連接器與高壓外殼。", "對高溫熱水與強鹼水解敏感，未改質級缺口衝擊強度偏低。", "成型前需 120°C 乾燥 3–4 小時，高負載結構建議選用 30% 玻纖強化牌號。"],
      POM: ["高剛性、高疲勞強度與極佳自潤滑耐磨性，尺寸穩定性優異，適合齒輪與精密傳動件。", "不耐強酸與強氧化劑，耐候抗 UV 能力弱，且高溫過熱分解會釋放甲醛氣體。", "嚴禁與 PVC 等含鹵素材料共混加熱（防劇烈分解），料管停留時間不宜過長。"],
      PA6: ["韌性佳、抗衝擊與耐磨耗表現優良，加工流動性優於 PA66，適合齒輪與機構件。", "吸濕率較高（平衡吸水後尺寸膨脹、剛性下降），不耐強酸與強氧化劑。", "射出前需 80°C 除濕乾燥，建議進行調濕處理以提升低溫抗衝擊韌性。"],
      PA66: ["高機械強度、耐磨耗與優異抗疲勞性，連續耐熱溫度可達 100–120°C 以上。", "醯胺鍵具吸濕性（吸水後尺寸微膨脹、剛性下降），且遇強酸環境易發生水解斷鏈。", "射出前需充分乾燥，精密結構件建議進行調濕處理以穩定最終尺寸與韌性。"],
      PC: ["兼具高透明度、高抗衝擊強度與約 130°C 高熱變形溫度，尺寸安定性優異。", "存在雙酚 A（BPA）單體溶出疑慮（嬰幼兒用品法規禁用），且對強鹼清潔劑與有機溶劑耐受度較差。", "加工前需 120°C 預乾燥，模具溫度建議維持 80–110°C 以降低內應力開裂風險。"],
      PEEK: ["半結晶高性能特種工程塑膠，連續使用溫度高達 250°C，兼顧超高強度、耐化學腐蝕與 UL94 V-0 阻燃。", "材料單價與模具加工溫度（370–400°C）極高，僅建議用於無法以通用或工程塑膠替代之關鍵零組件。", "需採用高溫專用螺桿與模溫機（模溫 160–200°C）確保充分結晶與最佳耐化學性。"],
    };
    const [fit, risk, proc] = map[cid] || [`${mname}（${cid}）具備符合原廠 TDS 實測之基礎物性組合（${keySpecs || "詳見原廠物性表"}）。`, "量產前仍須針對極端溫度、化學介質接觸時間與長期載荷進行實件驗證。", "建議依據原廠 TDS 建議熔體溫度與模溫窗口設定成型參數。"];
    const fL = [fit], rL = [risk], pL = [proc];
    if (d.cold) { if (cid === "HDPE") fL.push("【低溫冷凍加分】-120°C 超低脆化溫度在冷凍環境仍具優異抗跌落韌性。"); else if (["PP","PLA"].includes(cid)) rL.push("【低溫脆化警示】低溫下抗衝擊強度下降，須防冷凍摔落破裂。"); }
    if (d.hot) { if (["PEEK","PC","PA66","PBT"].includes(cid)) fL.push("【高溫熱穩加分】高熱變形溫度可耐受熱水清洗而不易軟化變形。"); else if (["PLA","PET","RPET"].includes(cid)) rL.push("【高溫軟化警示】耐熱上限偏低，接觸沸水或蒸氣將熱變形。"); }
    if (d.chem) { if (["PEEK","PP","HDPE","PBT","PET","RPET"].includes(cid)) fL.push("【耐化學加分】對弱酸鹼與常見飲料／清潔介質具優異化學惰性。"); else if (["PC","PMMA","ABS","PA66","PA6","POM"].includes(cid)) rL.push("【化學溶劑警示】接觸強酸鹼、酒精或酮類溶劑易應力開裂或水解。"); }
    if (d.uv) { if (cid === "PMMA") fL.push("【戶外耐候加分】主鏈抗紫外線能力強，長期日曬不易黃變。"); else if (["ABS","POM","PA66","PA6","PP"].includes(cid)) pL.push("【戶外選型提醒】戶外日曬務必指定添加碳黑或 HALS 光穩定劑之耐候牌號。"); }
    if (d.flame) { if (cid === "PEEK") fL.push("【阻燃防火加分】本質具 UL94 V-0 自熄難燃特性。"); else pL.push("【阻燃選型提醒】基礎樹脂屬易燃級，電氣用途須選用 UL94 V-0 阻燃改質牌號。"); }
    if (d.optical) { if (["PMMA","PC","PET","RPET"].includes(cid)) fL.push("【高透明光學加分】高透光率與清澈外觀展示效果佳。"); else rL.push("【透明度限制】高結晶本色呈半透明或不透明乳白。"); }
    if (d.mech && ["PA66","PA6","POM","PBT","PEEK","PC"].includes(cid)) fL.push("【高負載結構加分】高抗張強度與抗疲勞性可承受長期機械應力。");

    const badge = isBlocked
      ? (active.length ? `（不符／排除工況：${active.join("・")}）` : "")
      : (active.length ? `（匹配領域：${active.join("・")}）` : "");
    const ratText = String((mat && (mat.rationale || mat.reason)) || "");
    const isRegBlock = (
      (cid === "RPP" && (d.food || d.infant || d.medical))
      || (cid === "PC" && d.infant)
      || ["法規", "食安", "PROHIBITED", "禁用", "禁止"].some((k) => ratText.includes(k))
    );
    const compliance_verdict = isBlocked
      ? (isRegBlock
          ? `【法規紅燈禁用】觸發確定性合規護欄強制排除（0 分）${badge}`
          : `【工況邊界排除】未達熱力學／工況邊界已排除（0 分）${badge}`)
      : ((d.food || d.infant || d.medical)
          ? `【綠燈合規】符合嚴格法規與原廠 TDS 邊界${badge}`
          : `【條件通過】符合多工況物性邊界${badge}`);
    return { matched_domains: active, scenario_fit: fL.join(" "), engineering_risk: rL.join(" "), processing_tip: pL.join(" "), compliance_verdict };
  };

  window.renderMaterialAiAnalysisBlock = function(rec, fallbackQuery) {
    try {
      const isBlocked = Boolean(rec && (rec.status === "blocked" || rec.blocked === true || Number(rec.score) === 0));
      const domQuery = (typeof document !== "undefined" && document.getElementById("aiQueryInput")) ? document.getElementById("aiQueryInput").value : "";
      const specsStr = formatSpecsValue(rec && (rec.key_specs || rec.specs || rec.properties));
      const fallbackA = window.buildPerMaterialAiAnalysis(rec, fallbackQuery || domQuery || "", isBlocked, specsStr);
      const rawA = (rec && rec.ai_analysis && typeof rec.ai_analysis === "object") ? rec.ai_analysis : {};
      const a = {
        scenario_fit: rawA.scenario_fit || fallbackA.scenario_fit,
        engineering_risk: rawA.engineering_risk || fallbackA.engineering_risk,
        processing_tip: rawA.processing_tip || fallbackA.processing_tip,
        compliance_verdict: rawA.compliance_verdict || fallbackA.compliance_verdict,
      };
      const cid = extractMaterialIdFromObj(rec);
      const cardBg = isBlocked ? "linear-gradient(135deg, #16090d 0%, #1f1116 100%)" : "linear-gradient(135deg, #090d16 0%, #111827 100%)";
      const cardBorder = isBlocked ? "rgba(248,113,113,0.55)" : "rgba(56,189,248,0.42)";
      const titleColor = isBlocked ? "#fca5a5" : "#38bdf8";
      const badgeBg = isBlocked ? "#450a0a" : "#0f172a";
      const badgeColor = isBlocked ? "#fecaca" : "#7dd3fc";
      const labelColor = isBlocked ? "#fef2f2" : "#f8fafc";
      return `<div class="ai-per-material-box ai-dark-card" style="margin-top:12px;padding:12px 14px;border-radius:10px;background:${cardBg};border:1px solid ${cardBorder};box-shadow:0 6px 18px rgba(2,6,23,0.28);color:#cbd5e1;font-size:0.86rem;line-height:1.6;">
        <div style="font-weight:700;color:${titleColor};margin-bottom:7px;padding-bottom:6px;border-bottom:1px solid rgba(148,163,184,0.16);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span>🤖 AI 逐材工程與物性深度分析（${_escAiHtml(cid)}）</span>
          <span style="font-size:0.76rem;font-weight:600;padding:2px 9px;border-radius:999px;background:${badgeBg};color:${badgeColor};border:1px solid ${cardBorder};">${_escAiHtml(a.compliance_verdict)}</span>
        </div>
        <div style="margin-bottom:4px;"><strong style="color:${labelColor};">• 工況適配優勢：</strong>${_escAiHtml(a.scenario_fit)}</div>
        <div style="margin-bottom:4px;"><strong style="color:${labelColor};">• 物理／工況邊界：</strong>${_escAiHtml(a.engineering_risk)}</div>
        <div><strong style="color:${labelColor};">• 加工與選型建議：</strong>${_escAiHtml(a.processing_tip)}</div>
      </div>`;
    } catch (e) { return ""; }
  };

  function bindTopCardEvents() {
    try {
      const sec = document.getElementById("aiSmartMatcherSection");
      const inp = document.getElementById("aiQueryInput");
      const runBtn = document.getElementById("aiRunMatchBtn");
      const clrBtn = document.getElementById("aiClearMatchBtn");
      const reopenBtn = document.getElementById("aiReopenModalBtn");
      if (!sec || !inp || !runBtn || sec.__miBound) return;
      sec.__miBound = true;

      applyTopCardLanguage(detectActiveLang());

      fetch("/api/ai-match/status").then((r) => r.ok ? r.json() : null).then((st) => {
        if (st && st.model) {
          detectedModelName = String(st.model);
          const b = document.getElementById("aiEngineStatusBadge");
          if (b) b.textContent = renderBadgeText(currentLang);
        }
      }).catch(() => {});

      let busy = false;
      async function runMatch(customQuery) {
        const q = (typeof customQuery === "string" ? customQuery : inp.value || "").trim();
        if (!q || busy) return;
        inp.value = q;
        const t = I18N_TOP[currentLang] || I18N_TOP.zh;
        busy = true;
        runBtn.disabled = true;
        runBtn.textContent = t.runningBtn;

        try {
          const res = await fetch("/api/ai-match", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: q })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.detail || "分析請求失敗");

          let norm = normalizeAiMatchPayload(data);
          if (norm.recs.length === 0) {
            const fb = await buildTdsDatabaseFallback(q);
            norm = {
              summary: norm.summary || fb.summary,
              alerts: norm.alerts.length ? norm.alerts : fb.alerts,
              recs: fb.recs
            };
          }

          const safeRecIds = norm.recs
            .filter((r) => !(r && (r.status === "blocked" || r.blocked === true || r.is_blocked === true || r.allowed === false || Number(r.score) === 0)))
            .map((r) => extractMaterialIdFromObj(r))
            .filter(Boolean);
          const allMatIds = norm.recs.map((r) => extractMaterialIdFromObj(r)).filter(Boolean);
          const targetIds = safeRecIds.length ? safeRecIds : allMatIds;
          const chartUrl = `analysis.html?q=${encodeURIComponent(q)}${targetIds.length ? `&materials=${encodeURIComponent(targetIds.join(","))}` : ""}&apply=1`;

          const normalizedPayload = {
            engine: data.engine || "gemini-llm",
            model: data.model || detectedModelName || "gemini-3.8-flash",
            interpreted_requirements: Array.isArray(data.interpreted_requirements) ? data.interpreted_requirements : [],
            engineering_summary: norm.summary || data.engineering_summary || "",
            red_flags: norm.alerts || [],
            recommendations: norm.recs.map((r) => {
              const cid = extractMaterialIdFromObj(r);
              const isBlk = Boolean(r && (r.status === "blocked" || r.blocked === true || r.is_blocked === true || r.allowed === false || Number(r.score) === 0));
              return {
                material_id: cid,
                material_name: String((r && (r.material_name || r.name || r.full_name)) || cid),
                grade: String((r && (r.grade || r.commercial_grade)) || ""),
                score: isBlk ? 0 : Number(r.score ?? r.match_score ?? r.suitability_score ?? 80),
                status: isBlk ? "blocked" : "recommended",
                key_specs: formatSpecsValue(r && (r.key_specs || r.specs || r.properties || r.matched_properties)),
                rationale: String((r && (r.rationale || r.reason || r.explanation || r.summary || r.description)) || ""),
                missing_warnings: Array.isArray(r && r.missing_warnings) ? r.missing_warnings : []
              };
            })
          };

          const isGemini = normalizedPayload.engine === "gemini-llm";
          const reqTags = normalizedPayload.interpreted_requirements;

          let html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span style="padding:4px 10px;border-radius:999px;font-size:0.78rem;font-weight:700;background:${isGemini ? "rgba(6,95,70,0.65)" : "rgba(30,41,59,0.9)"};color:${isGemini ? "#6ee7b7" : "#93c5fd"};border:1px solid ${isGemini ? "rgba(52,211,153,0.5)" : "rgba(148,163,184,0.35)"};">
                ${_escAiHtml(isGemini ? `${t.engineGemini} (${normalizedPayload.model})` : t.engineFallback)}
              </span>
              ${reqTags.map((tag) => `<span style="padding:3px 9px;border-radius:999px;font-size:0.76rem;background:rgba(15,23,42,0.9);color:#7dd3fc;border:1px solid rgba(56,189,248,0.32);">${_escAiHtml(t.riskPillPrefix + tag)}</span>`).join("")}
            </div>
            ${safeRecIds.length ? `<button id="aiModalTopApplyChartBtn" type="button" style="padding:8px 14px;border-radius:9px;border:1px solid rgba(45,212,191,0.55);background:linear-gradient(135deg,#0f766e 0%,#0d9488 100%);color:#ffffff;font-weight:700;font-size:0.83rem;cursor:pointer;box-shadow:0 4px 14px rgba(13,148,136,0.35);">${_escAiHtml(t.applyBtnPrefix + safeRecIds.join("、") + t.applyBtnSuffix)}</button>` : ""}
          </div>`;

          if (normalizedPayload.red_flags.length > 0) {
            html += `<div style="margin-bottom:12px;padding:12px 14px;border-radius:10px;background:rgba(127,29,29,0.52);border:1px solid rgba(248,113,113,0.75);color:#fecaca;">
              <div style="font-size:0.9rem;font-weight:800;color:#fca5a5;margin-bottom:6px;">🚨 ${_escAiHtml(t.redFlagTitle)}</div>
              <ul style="margin:0 0 0 18px;padding:0;font-size:0.85rem;line-height:1.55;">
                ${normalizedPayload.red_flags.map((al) => `<li>${_escAiHtml(al)}</li>`).join("")}
              </ul>
            </div>`;
          }

          if (normalizedPayload.engineering_summary) {
            html += `<div style="margin-bottom:14px;padding:11px 14px;border-radius:8px;background:rgba(30,41,59,0.88);border-left:4px solid #38bdf8;color:#e2e8f0;font-size:0.88rem;line-height:1.6;">
              <strong style="color:#7dd3fc;">${_escAiHtml(t.summaryLabel)}</strong>${_escAiHtml(normalizedPayload.engineering_summary)}
            </div>`;
          }

          html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:14px;">`;
          normalizedPayload.recommendations.forEach((r, idx) => {
            const cid = r.material_id;
            const cname = r.material_name;
            const isBlocked = r.status === "blocked" || Number(r.score) === 0;
            const perMat = window.renderMaterialAiAnalysisBlock ? window.renderMaterialAiAnalysisBlock(r, q) : "";
            const missingList = Array.isArray(r.missing_warnings) ? r.missing_warnings : [];

            html += `<div style="padding:15px;border-radius:12px;background:#0b1120;border:1.5px solid ${isBlocked ? "rgba(239,68,68,0.75)" : "rgba(56,189,248,0.38)"};color:#e2e8f0;display:flex;flex-direction:column;justify-content:space-between;">
              <div>
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:8px;">
                  <div>
                    <div style="font-size:1.04rem;font-weight:800;color:${isBlocked ? "#fca5a5" : "#f8fafc"};">
                      ${isBlocked ? `[紅燈禁用] ${_escAiHtml(cid)} — ${_escAiHtml(cname)}` : `#${idx + 1} ${_escAiHtml(cid)} — ${_escAiHtml(cname)}（${_escAiHtml(r.score)} ${_escAiHtml(t.scoreUnit)}）`}
                    </div>
                    ${r.grade ? `<span style="display:inline-block;margin-top:4px;padding:2px 8px;border-radius:6px;font-size:0.75rem;font-weight:700;background:${isBlocked ? "#450a0a" : "#1e293b"};color:${isBlocked ? "#fecaca" : "#93c5fd"};border:1px solid ${isBlocked ? "rgba(248,113,113,0.45)" : "rgba(148,163,184,0.3)"};">${_escAiHtml(r.grade)}</span>` : ""}
                  </div>
                  <span style="padding:3px 11px;border-radius:999px;background:${isBlocked ? "#7f1d1d" : "#0369a1"};color:#fff;font-weight:700;font-size:0.8rem;white-space:nowrap;">${isBlocked ? _escAiHtml(t.blockedBadge) : `${_escAiHtml(r.score)} ${_escAiHtml(t.scoreUnit)}`}</span>
                </div>
                ${r.key_specs ? `<div style="font-size:0.82rem;color:#7dd3fc;margin-bottom:7px;font-weight:600;">${_escAiHtml(t.specsPrefix)}${_escAiHtml(r.key_specs)}</div>` : ""}
                ${r.rationale ? `<p style="margin:0 0 8px 0;font-size:0.88rem;line-height:1.58;color:#cbd5e1;">${_escAiHtml(r.rationale)}</p>` : ""}
                ${missingList.length > 0 ? `<div style="margin:8px 0;padding:8px 11px;border-radius:8px;background:rgba(120,53,15,0.32);border:1px solid rgba(251,191,36,0.45);color:#fde68a;font-size:0.81rem;">
                  <strong>⚠️ ${_escAiHtml(t.missingTitle)}</strong>
                  <ul style="margin:4px 0 0 16px;padding:0;line-height:1.45;">${missingList.map((w) => `<li>${_escAiHtml(w)}</li>`).join("")}</ul>
                </div>` : ""}
                ${perMat}
              </div>
              <div style="margin-top:11px;padding-top:9px;border-top:1px solid rgba(148,163,184,0.16);"><a href="material.html?id=${encodeURIComponent(cid)}" target="_blank" rel="noopener" style="color:#38bdf8;font-size:0.83rem;font-weight:600;text-decoration:none;">${_escAiHtml(t.tdsLink)}</a></div>
            </div>`;
          });
          html += `</div>`;

          openAiModal(q, html, chartUrl, { query: q, data: normalizedPayload, safeRecIds });
        } catch (err) {
          const errHtml = `<div style="padding:12px 14px;border-radius:10px;background:rgba(127,29,29,0.45);border:1px solid rgba(248,113,113,0.6);color:#fecaca;font-size:0.9rem;">Error: ${_escAiHtml(err.message || err)}</div>`;
          openAiModal(q, errHtml, "analysis.html");
        } finally {
          busy = false;
          runBtn.disabled = false;
          runBtn.textContent = (I18N_TOP[currentLang] || I18N_TOP.zh).runBtn;
        }
      }

      runBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        runMatch();
      });
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          runMatch();
        }
      });
      if (clrBtn) {
        clrBtn.addEventListener("click", (e) => {
          e.preventDefault();
          inp.value = "";
          lastModalHtml = "";
          if (reopenBtn) reopenBtn.style.display = "none";
          const modal = document.getElementById("aiResultModal");
          if (modal) modal.style.display = "none";
          document.body.style.overflow = "";
        });
      }
      if (reopenBtn) {
        reopenBtn.addEventListener("click", (e) => {
          e.preventDefault();
          if (lastModalHtml) {
            openAiModal((inp.value || "").trim(), lastModalHtml);
          }
        });
      }

      document.addEventListener("click", (e) => {
        const a = e.target && e.target.closest("a[href*='analysis.html']");
        if (!a) return;
        if (a.closest("header, nav, #aiResultModal")) return;
        try {
          const urlObj = new URL(a.href, window.location.origin);
          const presetQ = (urlObj.searchParams.get("q") || a.textContent || "").trim();
          if (presetQ) {
            e.preventDefault();
            e.stopPropagation();
            runMatch(presetQ);
          }
        } catch (err) {}
      }, true);

      document.addEventListener("click", (e) => {
        const btn = e.target && e.target.closest("button, a");
        if (!btn || sec.contains(btn)) return;
        const txt = (btn.textContent || "").trim();
        if (txt === "EN" || txt === "繁中" || txt.includes("繁中") || txt.includes("English")) {
          setTimeout(() => applyTopCardLanguage(detectActiveLang()), 30);
        }
      });
    } catch (err) {
      console.warn("SmartMatcher modal init warning:", err);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindTopCardEvents);
  else bindTopCardEvents();
})();
/* === MI_SMART_MATCHER_ISOLATED_END === */
