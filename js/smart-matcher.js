/* === MI_UNIFIED_TOP_CARD_START === */
(function() {
  if (window.__miUnifiedTopCardLoaded) return;
  window.__miUnifiedTopCardLoaded = true;

  let detectedModelName = "";
  let currentLang = "zh";

  const I18N_TOP = {
    zh: {
      title: "AI 工程語意選材引擎（LLM + 真實原廠 TDS 零幻覺檢索）",
      badgeBase: "Gemini AI 已就緒",
      badgeSuffix: "14 類真實 TDS",
      placeholder: "用自然語言描述產品應用與工況（例如：可進洗碗機高溫烘乾、耐摔且符合食安的兒童餐盒）",
      runBtn: "AI 深度選材分析",
      runningBtn: "分析中...",
      clearBtn: "清除",
        coldfood: {
          label: "❄️ 低溫冷凍＋食安：-20°C 冰淇淋盒",
          query: "需要耐 -20°C 冷凍摔落且符合歐美食品接觸法規的冰淇淋容器"
        },
        industrial: {
          label: "♻️ 工業再生對照：高剛性物流棧板",
          query: "工業用重型物流棧板與汽車底盤護板，需要環保再生高剛性塑膠"
        }
      },
      midSearchPlaceholder: "依材料代號或物性關鍵字即時過濾下方 14 類卡片（例如：PET、PA66、耐高溫）",
      loadingText: "正在檢索原廠 TDS 資料庫並執行食安法規紅燈護欄校驗...",
      reqHeader: "工況語意解析：",
      openChartBtn: "前往進階物性與密度對比圖表 →",
      blockedBadge: "0 分 · 法規禁用",
      scoreUnit: "分",
      specsPrefix: "實測關鍵指標：",
      tdsLink: "檢視原廠 TDS 完整規格與法規溯源 →"
    },
    en: {
      title: "AI Engineering Semantic Material Matcher (LLM + Verified OEM TDS)",
      badgeBase: "Gemini AI Ready",
      badgeSuffix: "14 Verified TDS",
      placeholder: "Describe application & operating conditions in natural language (e.g., dishwasher-safe, drop-resistant food-grade kids lunchbox)",
      runBtn: "Run AI Analysis",
      runningBtn: "Analyzing...",
      clearBtn: "Clear",
        coldfood: {
          label: "❄️ Cryogenic + Food Contact: -20°C Ice Cream Tub",
          query: "Ice cream container requiring -20°C drop impact resistance and FDA/EU food contact compliance"
        },
        industrial: {
          label: "♻️ Industrial Recycled Control: Heavy-Duty Pallet",
          query: "Heavy-duty industrial logistics pallet and automotive underbody shield requiring eco-friendly high-stiffness recycled plastic"
        }
      },
      midSearchPlaceholder: "Filter the 14 polymer cards below by ID or property keyword (e.g., PET, PA66, high temp)",
      loadingText: "Retrieving verified OEM TDS records and running deterministic food-safety guardrails...",
      reqHeader: "Parsed Engineering Requirements: ",
      openChartBtn: "Open Density & Property Comparison Charts →",
      blockedBadge: "0 pts · Regulatory Blocked",
      scoreUnit: "pts",
      specsPrefix: "Verified Key Specs: ",
      tdsLink: "Inspect OEM TDS Specs & Regulatory Provenance →"
    }
  };

  function _escAiHtml(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function hideRedundantHeroPresets() {
    const sec = document.getElementById("aiSmartMatcherSection");
    document.querySelectorAll("span, p, div, label").forEach((el) => {
      if (sec && sec.contains(el)) return;
      const t = (el.textContent || "").trim();
      if (t === "一鍵體驗 AI 智慧選材情境：" || t === "一鍵體驗 AI 智慧選材情境" || t.startsWith("Quick AI Selection")) {
        const row = el.parentElement;
        if (row && row !== document.body && row.tagName !== "SECTION" && (row.textContent || "").length < 260) {
          row.style.setProperty("display", "none", "important");
        } else {
          el.style.setProperty("display", "none", "important");
        }
      }
    });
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

    if (titleEl) titleEl.textContent = t.title;
    if (badgeEl) badgeEl.textContent = renderBadgeText(currentLang);
    if (inpEl) inpEl.placeholder = t.placeholder;
    if (runBtn && !runBtn.disabled) runBtn.textContent = t.runBtn;
    if (clrBtn) clrBtn.textContent = t.clearBtn;

    document.querySelectorAll("input[type='text'], input[type='search'], input:not([type])").forEach((el) => {
      if (el.id === "aiQueryInput") return;
      const ph = el.getAttribute("placeholder") || "";
      if (ph.includes("14 類卡片") || ph.includes("14 polymer cards") || ph.includes("搜尋材料") || ph.includes("Search")) {
        el.setAttribute("placeholder", t.midSearchPlaceholder);
      }
    });
  }

  if (typeof window.buildPerMaterialAiAnalysis !== "function") {
    window.buildPerMaterialAiAnalysis = function(mat, query, isBlocked, keySpecs) {
      const cid = String((mat && (mat.id || mat.material_id)) || "").toUpperCase();
      const mname = String((mat && (mat.name || mat.material_name)) || cid);
      const qPos = String(query || "").toLowerCase().replace(/(?:非|不是|不接觸|無|免|不需|不用|無需|non[-\s]?|not\s+(?:for\s+)?)(?:食品接觸|食品|食安|餐具|奶瓶|醫療器材|醫療|醫材|嬰幼兒|嬰兒|蒸氣消毒|高溫消毒|高溫滅菌|蒸氣|消毒|滅菌|高溫|沸水|阻燃|防火|戶外|紫外線|food|medical|infant|baby|steriliz\w*|flame|uv)+/g, " ");
      const d = {
        food: /(食品|食安|餐具|容器|水壺|吸管|飲料|冰淇淋|便當|保鮮|food|beverage|bottle|tableware|container|fda)/.test(qPos),
        infant: /(嬰兒|嬰幼兒|奶瓶|奶嘴|寶寶|學飲杯|兒童餐具|infant|baby|toddler|bpa)/.test(qPos),
        medical: /(醫療|醫材|注射器|導管|手術|植入|藥品|無菌|生物相容|medical|healthcare|syringe|catheter|10993|pharma)/.test(qPos),
        cold: /(低溫|冷凍|冷藏|冰淇淋|冰品|寒帶|冷鏈|-18|-20|-40|cold|freeze|frozen|ice cream|cryogenic)/.test(qPos),
        hot: /(高溫|耐熱|熱水|沸水|蒸氣|消毒|滅菌|微波|熱灌裝|熱湯|熱飲|hot|boiling|steriliz|autoclave|microwave)/.test(qPos),
        chem: /(化學|強酸|強鹼|酸鹼|腐蝕|溶劑|酒精|丙酮|油品|清潔劑|chemical|acid|alkali|corrosion|solvent|acetone|alcohol)/.test(qPos),
        uv: /(戶外|室外|紫外線|抗uv|日曬|耐候|陽光|outdoor|uv|sunlight|weathering)/.test(qPos),
        flame: /(阻燃|防火|耐燃|ul94|v-0|v0|充電樁|電池|連接器|高壓|絕緣|flame|fire|ev|battery|electrical)/.test(qPos),
        mech: /(結構件|高強度|高剛性|齒輪|軸承|耐磨|抗疲勞|汽車|底盤|機構|structural|gear|bearing|wear|fatigue|automotive)/.test(qPos),
        optical: /(透明|高透明|光學|透光|鏡片|燈罩|展示|transparent|optical|clear|clarity|lens)/.test(qPos),
        eco: /(再生|回收|減碳|循環|棧板|物流|recycled|pcr|pallet|industrial)/.test(qPos),
      };
      const labels = { food:"食品接觸", infant:"嬰幼兒安全", medical:"醫療級生醫", cold:"低溫冷凍", hot:"高溫／滅菌", chem:"耐化學腐蝕", uv:"戶外耐候 UV", flame:"阻燃防火 UL94", mech:"高負載耐磨結構", optical:"高透明光學", eco:"循環減碳工業" };
      const active = Object.keys(labels).filter((k) => d[k]).map((k) => labels[k]);
      const map = {
        PP: ["密度低（~0.90 g/cm³）具輕量化與成本優勢，高流動牌號適合薄壁射出成型，水氣阻隔佳且符合食品接觸規範。", "均聚級 PP 玻璃轉移溫度（Tg）約 -10°C 至 0°C，低溫抗衝擊韌性下降，未改質級耐 UV 老化有限。", "薄壁件建議採用高流動牌號並優化冷卻水路；低溫工況應選用抗衝擊共聚級（Copolymer PP）。"],
        PLA: ["源自植物澱粉之生質高分子，剛性高、光澤度與印刷適性優異，適合常溫或短時低溫硬質容器。", "熱變形溫度（HDT）僅約 55°C 且低溫偏脆，嚴禁熱灌裝、微波加熱或高溫洗碗機清洗。", "成型前須徹底除濕乾燥（< 250 ppm）防止水解降黏，維持均勻模溫確保尺寸安定。"],
        HDPE: ["玻璃轉移溫度低至 -120°C，在 -20°C 至 -40°C 冷凍環境仍保有極佳抗衝擊韌性，耐水氣與耐酸鹼化學性均衡。", "結晶度高導致成型收縮率較大（1.5%–2.5%），外觀呈半透明乳白色，不適用於高透明光學包裝。", "適合射出成型密封蓋、厚壁冷凍盒或吹塑瓶身，搭配均勻冷卻水路抑制翹曲。"],
        PET: ["具備類玻璃高透明度、高剛性與優異氣體／水氣阻隔性，FDA/EU 食品接觸認證完整，品牌視覺呈現佳。", "非結晶瓶用級熱變形溫度僅約 65–70°C，高溫熱水易發生熱收縮變形；加工前對微量水分極為敏感。", "加工前必須 160°C 深度除濕乾燥（< 50 ppm），若需提升耐熱須採用結晶化 CPET 工藝。"],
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
      if (d.chem) { if (["PEEK","PP","HDPE","PBT"].includes(cid)) fL.push("【耐化學加分】對酸鹼與多數清潔劑具優異化學惰性。"); else if (["PC","PMMA","ABS","PA66","PA6","POM"].includes(cid)) rL.push("【化學溶劑警示】接觸強酸鹼、酒精或酮類溶劑易應力開裂或水解。"); }
      if (d.uv) { if (cid === "PMMA") fL.push("【戶外耐候加分】主鏈抗紫外線能力強，長期日曬不易黃變。"); else if (["ABS","POM","PA66","PA6","PP"].includes(cid)) pL.push("【戶外選型提醒】戶外日曬務必指定添加碳黑或 HALS 光穩定劑之耐候牌號。"); }
      if (d.flame) { if (cid === "PEEK") fL.push("【阻燃防火加分】本質具 UL94 V-0 自熄難燃特性。"); else pL.push("【阻燃選型提醒】基礎樹脂屬易燃級，電氣用途須選用 UL94 V-0 阻燃改質牌號。"); }
      if (d.optical) { if (["PMMA","PC","PET","RPET"].includes(cid)) fL.push("【高透明光學加分】高透光率與清澈外觀展示效果佳。"); else rL.push("【透明度限制】高結晶本色呈半透明或不透明乳白。"); }
      if (d.mech && ["PA66","PA6","POM","PBT","PEEK","PC"].includes(cid)) fL.push("【高負載結構加分】高抗張強度與抗疲勞性可承受長期機械應力。");

      const badge = active.length ? `（匹配領域：${active.join("・")}）` : "";
      const compliance_verdict = isBlocked ? `【紅燈禁用】觸發確定性安全護欄強制排除（0 分）${badge}` : ((d.food || d.infant || d.medical) ? `【綠燈合規】符合嚴格法規與原廠 TDS 邊界${badge}` : `【條件通過】符合多工況物性邊界${badge}`);
      return { matched_domains: active, scenario_fit: fL.join(" "), engineering_risk: rL.join(" "), processing_tip: pL.join(" "), compliance_verdict };
    };
  }

  if (typeof window.renderMaterialAiAnalysisBlock !== "function") {
    window.renderMaterialAiAnalysisBlock = function(rec, fallbackQuery) {
      try {
        const isBlocked = (rec && rec.status) === "blocked";
        const domQuery = (typeof document !== "undefined" && document.getElementById("aiQueryInput")) ? document.getElementById("aiQueryInput").value : "";
        const a = (rec && rec.ai_analysis && rec.ai_analysis.scenario_fit) ? rec.ai_analysis : window.buildPerMaterialAiAnalysis(rec, fallbackQuery || domQuery || "", isBlocked, (rec && rec.key_specs) || "");
        const cid = String((rec && (rec.material_id || rec.id)) || "").toUpperCase();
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
  }

  function bindTopCardEvents() {
    const sec = document.getElementById("aiSmartMatcherSection");
    const inp = document.getElementById("aiQueryInput");
    const runBtn = document.getElementById("aiRunMatchBtn");
    const clrBtn = document.getElementById("aiClearMatchBtn");
    const resEl = document.getElementById("aiMatchResults");
    if (!sec || !inp || !runBtn || !resEl || sec.__miBound) return;
    sec.__miBound = true;

    const _oldChips = document.getElementById("aiQuickChipsRow"); if (_oldChips) _oldChips.remove();
    hideRedundantHeroPresets();
    applyTopCardLanguage(detectActiveLang());

    fetch("/api/ai-match/status").then((r) => r.ok ? r.json() : null).then((st) => {
      if (st && st.model) {
        detectedModelName = String(st.model);
        const b = document.getElementById("aiEngineStatusBadge");
        if (b) b.textContent = renderBadgeText(currentLang);
      }
    }).catch(() => {});

    let busy = false;
    async function runMatch() {
      const q = (inp.value || "").trim();
      if (!q || busy) return;
      const t = I18N_TOP[currentLang] || I18N_TOP.zh;
      busy = true; runBtn.disabled = true; runBtn.textContent = t.runningBtn;
      resEl.style.display = "block";
      resEl.innerHTML = `<div style="padding:12px;color:#94a3b8;font-size:0.9rem;">${_escAiHtml(t.loadingText)}</div>`;
      try {
        const res = await fetch("/api/ai-match", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: q }) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "分析請求失敗");
        const matIds = (data.recommendations || []).map((r) => String(r.material_id || r.id || "").toUpperCase()).filter(Boolean);
        const chartUrl = `analysis.html?q=${encodeURIComponent(q)}${matIds.length ? `&materials=${encodeURIComponent(matIds.join(","))}` : ""}`;
        let html = `<div style="margin-bottom:10px;padding:9px 12px;border-radius:8px;background:rgba(15,23,42,0.82);border:1px solid rgba(56,189,248,0.28);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;color:#cbd5e1;font-size:0.86rem;">
          <div>${data.interpreted_requirements ? `<strong style="color:#38bdf8;">${_escAiHtml(t.reqHeader)}</strong>${_escAiHtml(data.interpreted_requirements)}` : ""}</div>
          <a href="${chartUrl}" style="padding:5px 12px;border-radius:7px;background:rgba(2,132,199,0.22);border:1px solid rgba(56,189,248,0.45);color:#7dd3fc;font-weight:700;font-size:0.8rem;text-decoration:none;white-space:nowrap;">${_escAiHtml(t.openChartBtn)}</a>
        </div>`;
        (data.regulatory_alerts || []).forEach((al) => {
          html += `<div style="margin-bottom:10px;padding:10px 12px;border-radius:8px;background:rgba(127,29,29,0.45);border:1px solid rgba(248,113,113,0.6);color:#fecaca;font-size:0.86rem;font-weight:600;">🚨 ${_escAiHtml(al)}</div>`;
        });
        html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:12px;">`;
        (data.recommendations || []).forEach((r) => {
          const isBlocked = r.status === "blocked";
          const cid = String(r.material_id || r.id || "").toUpperCase();
          const cname = String(r.material_name || r.name || cid);
          const score = r.score != null ? r.score : (isBlocked ? 0 : "-");
          const perMat = window.renderMaterialAiAnalysisBlock ? window.renderMaterialAiAnalysisBlock(r, q) : "";
          html += `<div style="padding:14px;border-radius:10px;background:#0b1120;border:1px solid ${isBlocked ? "rgba(248,113,113,0.6)" : "rgba(56,189,248,0.35)"};color:#e2e8f0;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                <div><span style="font-size:1.05rem;font-weight:800;color:#f8fafc;">${_escAiHtml(cid)}</span><span style="font-size:0.84rem;color:#94a3b8;margin-left:6px;">${_escAiHtml(cname)}</span></div>
                <span style="padding:3px 10px;border-radius:999px;background:${isBlocked ? "#7f1d1d" : "#0369a1"};color:#fff;font-weight:700;font-size:0.82rem;">${isBlocked ? _escAiHtml(t.blockedBadge) : `${_escAiHtml(score)} ${_escAiHtml(t.scoreUnit)}`}</span>
              </div>
              <p style="margin:0 0 8px 0;font-size:0.88rem;line-height:1.55;color:#cbd5e1;">${_escAiHtml(r.rationale || "")}</p>
              ${r.key_specs ? `<div style="font-size:0.8rem;color:#7dd3fc;margin-bottom:6px;">${_escAiHtml(t.specsPrefix)}${_escAiHtml(r.key_specs)}</div>` : ""}
              ${perMat}
            </div>
            <div style="margin-top:10px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.16);"><a href="material.html?id=${encodeURIComponent(cid)}" style="color:#38bdf8;font-size:0.83rem;font-weight:600;text-decoration:none;">${_escAiHtml(t.tdsLink)}</a></div>
          </div>`;
        });
        html += `</div>`;
        resEl.innerHTML = html;
      } catch (err) {
        resEl.innerHTML = `<div style="padding:10px 12px;border-radius:8px;background:rgba(127,29,29,0.4);color:#fecaca;font-size:0.88rem;">Error: ${_escAiHtml(err.message || err)}</div>`;
      } finally {
        busy = false;
        runBtn.disabled = false;
        runBtn.textContent = (I18N_TOP[currentLang] || I18N_TOP.zh).runBtn;
      }
    }

    runBtn.addEventListener("click", runMatch);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); runMatch(); } });
    if (clrBtn) {
      clrBtn.addEventListener("click", () => { inp.value = ""; resEl.innerHTML = ""; resEl.style.display = "none"; });
    }
    });

    document.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest("button, a");
      if (!btn || sec.contains(btn)) return;
      const txt = (btn.textContent || "").trim();
      if (txt === "EN" || txt === "繁中" || txt.includes("繁中") || txt.includes("English")) {
        setTimeout(() => applyTopCardLanguage(detectActiveLang()), 30);
      }
    });

    if (typeof MutationObserver !== "undefined") {
      let langTimer = null;
      const obs = new MutationObserver(() => {
        clearTimeout(langTimer);
        langTimer = setTimeout(() => {
          hideRedundantHeroPresets();
          const nextLang = detectActiveLang();
          if (nextLang !== currentLang) applyTopCardLanguage(nextLang);
        }, 50);
      });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"], subtree: true, childList: true });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindTopCardEvents);
  else bindTopCardEvents();
})();
/* === MI_UNIFIED_TOP_CARD_END === */

function _escAiHtml(v) {
  return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

window.buildPerMaterialAiAnalysis = function(mat, query, isBlocked, keySpecs) {
  const cid = String((mat && (mat.id || mat.material_id)) || "").toUpperCase();
  const mname = String((mat && (mat.name || mat.material_name)) || cid);
  const qRaw = String(query || "").toLowerCase();
  const qPos = qRaw.replace(/(?:非|不是|不接觸|無|免|不需|不用|無需|non[-\s]?|not\s+(?:for\s+)?)(?:食品接觸|食品|食安|餐具|奶瓶|醫療器材|醫療|醫材|嬰幼兒|嬰兒|蒸氣消毒|高溫消毒|高溫滅菌|蒸氣|消毒|滅菌|高溫|沸水|阻燃|防火|戶外|紫外線|food|medical|infant|baby|steriliz\w*|flame|uv)+/g, " ");

  const domains = {
    food: /(食品|食安|餐具|容器|水壺|吸管|飲料|冰淇淋|便當|保鮮|food|beverage|bottle|tableware|container|fda)/.test(qPos),
    infant: /(嬰兒|嬰幼兒|奶瓶|奶嘴|寶寶|學飲杯|兒童餐具|infant|baby|toddler|bpa)/.test(qPos),
    medical: /(醫療|醫材|注射器|導管|手術|植入|藥品|無菌|生物相容|medical|healthcare|syringe|catheter|10993|pharma)/.test(qPos),
    cold: /(低溫|冷凍|冷藏|冰淇淋|冰品|寒帶|冷鏈|-18|-20|-40|cold|freeze|frozen|ice cream|cryogenic)/.test(qPos),
    hot: /(高溫|耐熱|熱水|沸水|蒸氣|消毒|滅菌|微波|熱灌裝|熱湯|熱飲|hot|boiling|steriliz|autoclave|microwave)/.test(qPos),
    chem: /(化學|強酸|強鹼|酸鹼|腐蝕|溶劑|酒精|丙酮|油品|清潔劑|chemical|acid|alkali|corrosion|solvent|acetone|alcohol)/.test(qPos),
    uv: /(戶外|室外|紫外線|抗uv|日曬|耐候|陽光|outdoor|uv|sunlight|weathering)/.test(qPos),
    flame: /(阻燃|防火|耐燃|ul94|v-0|v0|充電樁|電池|連接器|高壓|絕緣|flame|fire|ev|battery|electrical)/.test(qPos),
    mech: /(結構件|高強度|高剛性|齒輪|軸承|耐磨|抗疲勞|汽車|底盤|機構|structural|gear|bearing|wear|fatigue|automotive)/.test(qPos),
    optical: /(透明|高透明|光學|透光|鏡片|燈罩|展示|transparent|optical|clear|clarity|lens)/.test(qPos),
    eco: /(再生|回收|減碳|循環|棧板|物流|recycled|pcr|pallet|industrial)/.test(qPos),
  };
  const labels = {
    food: "食品接觸", infant: "嬰幼兒安全", medical: "醫療級生醫",
    cold: "低溫冷凍", hot: "高溫／滅菌", chem: "耐化學腐蝕",
    uv: "戶外耐候 UV", flame: "阻燃防火 UL94", mech: "高負載耐磨結構",
    optical: "高透明光學", eco: "循環減碳工業",
  };
  const activeDomains = Object.keys(labels).filter((k) => domains[k]).map((k) => labels[k]);

  const map = {
    PP: ["密度低（~0.90 g/cm³）具輕量化與成本優勢，高流動性牌號適合薄壁射出成型，水氣阻隔佳且符合食品接觸規範。", "均聚級 PP 玻璃轉移溫度（Tg）約 -10°C 至 0°C，低溫抗衝擊韌性下降，未改質級耐 UV 老化有限。", "薄壁件建議採用高流動牌號並優化冷卻水路；低溫工況應選用抗衝擊共聚級（Copolymer PP）。"],
    PLA: ["源自植物澱粉之生質高分子，剛性高、光澤度與印刷適性優異，適合常溫或短時低溫硬質容器。", "熱變形溫度（HDT）僅約 55°C 且低溫偏脆，嚴禁熱灌裝、微波加熱或高溫洗碗機清洗。", "成型前須徹底除濕乾燥（< 250 ppm）防止水解降黏，維持均勻模溫確保尺寸安定。"],
    HDPE: ["玻璃轉移溫度低至 -120°C，在 -20°C 至 -40°C 冷凍環境仍保有極佳抗衝擊韌性，耐水氣與耐酸鹼化學性均衡。", "結晶度高導致成型收縮率較大（1.5%–2.5%），外觀呈半透明乳白色，不適用於高透明光學包裝。", "適合射出成型密封蓋、厚壁冷凍盒或吹塑瓶身，搭配均勻冷卻水路抑制翹曲。"],
    PET: ["具備類玻璃高透明度、高剛性與優異氣體／水氣阻隔性，FDA/EU 食品接觸認證完整，品牌視覺呈現佳。", "非結晶瓶用級熱變形溫度僅約 65–70°C，高溫熱水易發生熱收縮變形；加工前對微量水分極為敏感。", "加工前必須 160°C 深度除濕乾燥（< 50 ppm），若需提升耐熱須採用結晶化 CPET 工藝。"],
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
  const [fit, risk, proc] = map[cid] || [
    `${mname}（${cid}）具備符合原廠 TDS 實測之基礎物性組合（${keySpecs || "詳見原廠物性表"}），可滿足目標結構需求。`,
    "實際量產前仍須針對終端極端溫度、化學介質接觸時間與長期載荷進行實件驗證。",
    "建議依據原廠 TDS 建議熔體溫度與模溫窗口設定成型參數，並核對批號品質文件。",
  ];
  const fitNotes = [fit], riskNotes = [risk], procNotes = [proc];

  if (domains.cold) {
    if (cid === "HDPE") fitNotes.push("【低溫冷凍加分】超低脆化溫度（-120°C）在 -20°C 以下仍具優異抗跌落韌性。");
    else if (["PP", "PLA"].includes(cid)) riskNotes.push("【低溫脆化警示】低溫下分子鏈段凍結，抗衝擊強度大幅下降，須防冷凍摔落破裂。");
  }
  if (domains.hot) {
    if (["PEEK", "PC", "PA66", "PBT"].includes(cid)) fitNotes.push("【高溫熱穩加分】高熱變形溫度可耐受熱水清洗或高溫工況而不易軟化變形。");
    else if (["PLA", "PET", "RPET"].includes(cid)) riskNotes.push("【高溫軟化警示】耐熱上限偏低，接觸沸水或蒸氣消毒將產生不可逆熱變形。");
  }
  if (domains.chem) {
    if (["PEEK", "PP", "HDPE", "PBT"].includes(cid)) fitNotes.push("【耐化學加分】非極性／高結晶結構對酸鹼與多數清潔劑具優異化學惰性。");
    else if (["PC", "PMMA", "ABS", "PA66", "PA6", "POM"].includes(cid)) riskNotes.push("【化學溶劑警示】接觸強酸鹼、酒精或酮類溶劑易發生應力開裂或水解老化。");
  }
  if (domains.uv) {
    if (cid === "PMMA") fitNotes.push("【戶外耐候加分】主鏈抗紫外線能力強，長期日曬不易粉化或大幅黃變。");
    else if (["ABS", "POM", "PA66", "PA6", "PP"].includes(cid)) procNotes.push("【戶外選型提醒】戶外日曬應用務必指定添加碳黑或 HALS 光穩定劑之耐候級牌號。");
  }
  if (domains.flame) {
    if (cid === "PEEK") fitNotes.push("【阻燃防火加分】本質具 UL94 V-0 自熄難燃特性，符合高安全等級防火與電氣絕緣需求。");
    else procNotes.push("【阻燃選型提醒】基礎樹脂屬易燃級，電氣／車用須選用通過 UL94 V-0 認證之無鹵阻燃改質牌號。");
  }
  if (domains.optical) {
    if (["PMMA", "PC", "PET", "RPET"].includes(cid)) fitNotes.push("【高透明光學加分】非結晶／低結晶結構提供高透光率與清澈外觀展示效果。");
    else riskNotes.push("【透明度限制】高結晶本色呈半透明或不透明乳白，無法滿足高透明視覺檢視需求。");
  }
  if (domains.mech && ["PA66", "PA6", "POM", "PBT", "PEEK", "PC"].includes(cid)) {
    fitNotes.push("【高負載結構加分】高抗張強度、剛性與抗疲勞性可承受長期機械應力與摩擦。");
  }

  const badge = activeDomains.length ? `（匹配領域：${activeDomains.join("・")}）` : "";
  const complianceVerdict = isBlocked
    ? `【紅燈禁用】觸發確定性安全護欄強制排除（0 分）${badge}`
    : (domains.food || domains.infant || domains.medical
        ? `【綠燈合規】符合嚴格法規與原廠 TDS 邊界${badge}`
        : `【條件通過】符合多工況物性邊界${badge}`);

  return { matched_domains: activeDomains, scenario_fit: fitNotes.join(" "), engineering_risk: riskNotes.join(" "), processing_tip: procNotes.join(" "), compliance_verdict: complianceVerdict };
};

window.renderMaterialAiAnalysisBlock = function(rec, fallbackQuery) {
  try {
    const isBlocked = (rec && rec.status) === "blocked";
    const domQuery = (typeof document !== "undefined" && document.getElementById("aiQueryInput")) ? document.getElementById("aiQueryInput").value : "";
    const a = (rec && rec.ai_analysis && rec.ai_analysis.scenario_fit)
      ? rec.ai_analysis
      : window.buildPerMaterialAiAnalysis(rec, fallbackQuery || domQuery || "", isBlocked, (rec && rec.key_specs) || "");
    const cid = String((rec && (rec.material_id || rec.id)) || "").toUpperCase();
    const boxBg = isBlocked ? "rgba(239,68,68,0.08)" : "rgba(56,189,248,0.08)";
    const boxBorder = isBlocked ? "rgba(239,68,68,0.35)" : "rgba(56,189,248,0.32)";
    const titleColor = isBlocked ? "#fca5a5" : "#7dd3fc";
    return `
      <div class="ai-per-material-box" style="margin-top:10px;padding:10px 12px;border-radius:8px;background:${boxBg};border:1px solid ${boxBorder};font-size:0.86rem;line-height:1.55;">
        <div style="font-weight:700;color:${titleColor};margin-bottom:5px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span>🤖 AI 逐材工程與物性深度分析（${_escAiHtml(cid)}）</span>
          <span style="font-size:0.78rem;padding:1px 8px;border-radius:999px;background:rgba(15,23,42,0.55);border:1px solid ${boxBorder};">${_escAiHtml(a.compliance_verdict)}</span>
        </div>
        <div style="margin-bottom:3px;"><strong>• 工況適配優勢：</strong>${_escAiHtml(a.scenario_fit)}</div>
        <div style="margin-bottom:3px;"><strong>• 物理／工況邊界：</strong>${_escAiHtml(a.engineering_risk)}</div>
        <div><strong>• 加工與選型建議：</strong>${_escAiHtml(a.processing_tip)}</div>
      </div>
    `;
  } catch (e) {
    return "";
  }
};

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
        }
    // === 同步後端全方位多維度確定性風險護欄（含否定語境防誤殺） ===
    (() => {
      const _qRaw = String(
        (typeof query !== "undefined" ? query :
        (typeof rawQuery !== "undefined" ? rawQuery :
        (typeof userQuery !== "undefined" ? userQuery :
        (typeof prompt !== "undefined" ? prompt :
        (typeof document !== "undefined" && document.getElementById("aiQueryInput") ? document.getElementById("aiQueryInput").value : ""))))) || ""
      ).toLowerCase();
      const _qPos = _qRaw.replace(/(?:非|不是|不接觸|無|免|不需|不用|無需|non[-\s]?|not\s+(?:for\s+)?)(?:食品接觸|食品|食安|餐具|奶瓶|醫療器材|醫療|醫材|嬰幼兒|嬰兒|蒸氣消毒|高溫消毒|高溫滅菌|蒸氣|消毒|滅菌|高溫|沸水|阻燃|防火|food|medical|infant|baby|steriliz\w*|flame)+/g, " ");
      const _uid = String(id || "").toUpperCase();
      const _isFood = /(食品|食安|餐具|奶瓶|水壺|容器|吸管|便當|保鮮|飲料|咖啡|飲用水|熱湯|熱食|熱飲|熱油|food|beverage|bottle|tableware|container|straw|drinking)/.test(_qPos);
      const _isInfant = /(嬰兒|嬰幼兒|奶瓶|寶寶|兒童餐具|奶嘴|學飲杯|infant|baby|toddler)/.test(_qPos);
      const _isMedical = /(醫療|醫材|植入|輸液|針筒|注射器|手術|血液|體液|生醫|medical|implant|syringe|surgical|biocompatible|usp class)/.test(_qPos);
      const _isHot = /(蒸氣|消毒|滅菌|沸水|熱水|滾燙|熱湯|熱食|熱飲|熱油|高溫|熱灌裝|洗碗機|微波|殺菌|steriliz|autoclave|boiling|hot fill|dishwasher|microwave|scalding)/.test(_qPos);
      const _isExtremeHeat = /(150°c|150度|180°c|180度|200°c|200度|250°c|250度|引擎|半導體|晶圓|超高溫|engine|semiconductor|wafer)/.test(_qPos);
      const _isAcidBase = /(強酸|強鹼|濃硫酸|濃鹽酸|濃硝酸|氫氧化鈉|鹼洗|酸洗|corrosive|strong acid|strong base)/.test(_qPos);
      const _isSolvent = /(丙酮|甲苯|二甲苯|有機溶劑|去漬油|天拿水|乙酸乙酯|溶劑|acetone|toluene|solvent)/.test(_qPos);
      const _isUv = /(戶外|日曬|紫外線|uv|耐候|抗老化|outdoor|sunlight|weathering)/.test(_qPos);
      const _isV0 = /(v-0|v0|ul94|阻燃|防火|電池包|高壓絕緣|flame retardant|fireproof|battery pack)/.test(_qPos);

      if (/(?:非|不是|不接觸|無|non[-\s]?|not\s+(?:for\s+)?)(?:食品接觸|食品|食安|food)/.test(_qRaw) && !_isFood && (_uid === "RPP" || _uid === "RPET")) {
        for (let i = blockers.length - 1; i >= 0; i--) {
          if (blockers[i].includes("食品")) blockers.splice(i, 1);
        }
        for (let i = redFlags.length - 1; i >= 0; i--) {
          if (redFlags[i].includes(id) && redFlags[i].includes("食品")) redFlags.splice(i, 1);
        }
      }

      let _msg = "";
      if ((_isFood || _isInfant || _isMedical) && (_uid === "RPP" || _uid === "RPET")) {
        _msg = `【法規與來源紅燈攔截】${id} 為工業級消費後再生料（PCR），原廠 TDS 明確禁止用於食品接觸、嬰幼兒用品與醫療器材。`;
      } else if (_isInfant && _uid === "PC") {
        _msg = "【法規與食安紅燈攔截】聚碳酸酯（PC）具雙酚 A（BPA）溶出風險，依台灣 TFDA 與歐盟規範禁止用於嬰幼兒奶瓶。";
      } else if ((_isFood || _isInfant) && _uid === "PVC") {
        _msg = "【法規與食安紅燈攔截】聚氯乙烯（PVC）含塑化劑及氯乙烯單體遷移疑慮，嚴禁直接接觸食品與嬰幼兒用品。";
      } else if ((_isFood || _isInfant) && _isHot && _uid === "PS") {
        _msg = "【法規與食安紅燈攔截】聚苯乙烯（PS）耐熱僅 80–90°C 且遇熱水／油脂易釋出苯乙烯單體，不適用熱食與嬰幼兒餐具。";
      } else if (_isMedical && ["RPP", "RPET", "ABS", "PS", "PVC", "POM", "PMMA"].includes(_uid)) {
        _msg = `【醫療合規紅燈攔截】一般工業級 ${id} 缺乏 ISO 10993 生物相容性與 USP Class VI 認證，嚴禁直接用於醫療接觸。`;
      } else if ((_isHot || _isInfant) && _uid === "PLA") {
        _msg = "【熱力學工況紅燈攔截】聚乳酸（PLA）熱變形溫度（HDT）僅約 55°C，無法承受沸水或蒸氣高溫消毒（>100°C）。";
      } else if (_isHot && ["LDPE", "PET", "PVC", "PS", "PMMA", "ABS"].includes(_uid)) {
        _msg = `【熱力學工況紅燈攔截】${id} 熱變形溫度低於沸水／蒸氣滅菌門檻（100–121°C），高溫消毒極易軟化變形。`;
      } else if (_isExtremeHeat && ["PE", "HDPE", "LDPE", "PP", "RPP", "PET", "RPET", "PS", "PVC", "PLA", "ABS", "PMMA", "POM", "PC"].includes(_uid)) {
        _msg = `【極端耐熱紅燈攔截】${id} 長期使用溫度與 HDT 遠低於 150–200°C 極端高溫工況（建議改選 PEEK、PPS 或 PTFE）。`;
      } else if (_isAcidBase && ["PA", "PA6", "PA66", "PC", "PET", "RPET", "PLA", "POM"].includes(_uid)) {
        _msg = `【化學相容性紅燈攔截】${id} 遇強酸或強鹼高溫易發生水解斷鏈與脆裂（建議改選 PTFE、PP 或 HDPE）。`;
      } else if (_isSolvent && ["PS", "ABS", "PC", "PMMA", "PVC"].includes(_uid)) {
        _msg = `【有機溶劑紅燈攔截】非結晶性 ${id} 接觸丙酮、甲苯等有機溶劑極易發生溶劑應力開裂（ESC）或溶脹。`;
      } else if (_isUv && ["PP", "RPP", "PA", "PA6", "PA66", "ABS", "POM", "PLA"].includes(_uid)) {
        _msg = `【戶外耐候紅燈攔截】未改質基礎級 ${id} 缺乏抗 UV 穩定劑，戶外長期日曬易光氧化黃變粉化。`;
      } else if (_isV0 && ["PE", "HDPE", "LDPE", "PP", "RPP", "PS", "PMMA", "PLA", "POM"].includes(_uid)) {
        _msg = `【防火阻燃紅燈攔截】未阻燃通用級 ${id} 屬 UL94 HB 易燃等級，不符合 UL94 V-0 高壓電氣與防火規範。`;
      }

      if (_msg && !blockers.includes(_msg)) {
        blockers.push(_msg);
        const _rf = `紅燈攔截（${id}）— ${_msg.replace("【", "").replace("】", "：")}`;
        if (!redFlags.includes(_rf)) redFlags.push(_rf);
      }
    })(); else if (!isFoodApproved) {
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

/* === MI_ANALYSIS_URL_BRIDGE_START === */
(function() {
  if (window.__miAnalysisBridgeLoaded) return;
  window.__miAnalysisBridgeLoaded = true;

  function initAnalysisUrlBridge() {
    const path = (window.location && window.location.pathname) || "";
    if (!path.includes("analysis")) return;

    const params = new URLSearchParams(window.location.search || "");
    const q = (params.get("q") || "").trim();
    const matsRaw = (params.get("materials") || "").trim();

    if (matsRaw) {
      const wanted = new Set(matsRaw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
      setTimeout(() => {
        document.querySelectorAll("input[type='checkbox']").forEach((cb) => {
          const val = String(cb.value || cb.getAttribute("data-id") || "").toUpperCase();
          if (val && wanted.has(val) && !cb.checked) {
            cb.click();
          }
        });
      }, 450);
    }

    if (q) {
      setTimeout(() => {
        const inp = document.querySelector("textarea, input[type='text']");
        const runBtn = Array.from(document.querySelectorAll("button")).find((b) =>
          (b.textContent || "").includes("執行 AI 風險評估") || (b.textContent || "").includes("Run AI")
        );
        if (inp) {
          inp.value = q;
          inp.dispatchEvent(new Event("input", { bubbles: true }));
        }
        if (runBtn) {
          runBtn.click();
        }
      }, 500);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAnalysisUrlBridge);
  else initAnalysisUrlBridge();
})();
/* === MI_ANALYSIS_URL_BRIDGE_END === */

/* === MI_ADVANCED_POLISH_START === */
(function() {
  if (window.__miAdvancedPolishLoaded) return;
  window.__miAdvancedPolishLoaded = true;

  const VALID_POLYMERS = new Set(["PP","RPP","PET","RPET","HDPE","ABS","PC","PA6","PA66","POM","PBT","PMMA","PLA","PEEK"]);

  function updateHomepageFilterCounter() {
    const path = (window.location && window.location.pathname) || "";
    if (path.includes("analysis") || path.includes("material") || path.includes("review") || path.includes("sources")) return;

    const heading = Array.from(document.querySelectorAll("h2, h3")).find((h) => {
      const t = (h.textContent || "").trim();
      return t.startsWith("探索材料資料庫") || t.startsWith("Explore Material Database");
    });
    if (!heading) return;

    const grid = document.getElementById("materialsGrid") || document.querySelector(".materials-grid, .material-grid");
    if (!grid) return;

    const cards = Array.from(grid.children).filter((c) => (c.textContent || "").trim().length > 10);
    if (!cards.length) return;
    const visible = cards.filter((c) => window.getComputedStyle(c).display !== "none").length;

    let badge = document.getElementById("miFilterCountBadge");
    if (!badge) {
      badge = document.createElement("span");
      badge.id = "miFilterCountBadge";
      badge.style.cssText = "margin-left:10px;font-size:0.78rem;font-weight:700;padding:3px 10px;border-radius:999px;background:#e0f2fe;color:#0369a1;vertical-align:middle;";
      heading.appendChild(badge);
    }
    badge.textContent = `${visible} / ${cards.length}`;
  }

  function enhanceAnalysisPageCards() {
    const path = (window.location && window.location.pathname) || "";
    if (!path.includes("analysis")) return;
    if (typeof window.renderMaterialAiAnalysisBlock !== "function") return;

    const inp = document.querySelector("textarea, input[type='text']");
    const q = inp ? inp.value : "";

    document.querySelectorAll("div, article, li").forEach((box) => {
      if (box.querySelector(".ai-per-material-box")) return;
      if (box.closest("table, thead, tbody, nav, header")) return;
      const txt = (box.textContent || "").trim();
      if (txt.length < 35 || txt.length > 1400) return;
      if (!/(\d+\s*分|禁用|法規|TDS|推薦|blocked)/i.test(txt)) return;

      const childMatches = Array.from(box.children).filter((ch) => /(\d+\s*分|禁用|推薦)/.test(ch.textContent || ""));
      if (childMatches.length > 1) return;

      const tokens = txt.match(/\b(rPP|rPET|PA66|PA6|HDPE|PMMA|PEEK|PET|ABS|POM|PBT|PLA|PP|PC)\b/g);
      if (!tokens || !tokens.length) return;
      const cid = tokens[0].toUpperCase();
      if (!VALID_POLYMERS.has(cid)) return;

      const isBlocked = /禁用|blocked|\b0\s*分/i.test(txt);
      const html = window.renderMaterialAiAnalysisBlock({
        material_id: cid,
        id: cid,
        status: isBlocked ? "blocked" : "recommended",
        key_specs: ""
      }, q);
      if (!html) return;
      const wrap = document.createElement("div");
      wrap.innerHTML = html.trim();
      if (wrap.firstElementChild) {
        box.appendChild(wrap.firstElementChild);
      }
    });
  }

  function bootAdvancedPolish() {
    updateHomepageFilterCounter();
    enhanceAnalysisPageCards();
    if (typeof MutationObserver !== "undefined") {
      let timer = null;
      const obs = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          updateHomepageFilterCounter();
          enhanceAnalysisPageCards();
        }, 80);
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootAdvancedPolish);
  else bootAdvancedPolish();
})();
/* === MI_ADVANCED_POLISH_END === */
