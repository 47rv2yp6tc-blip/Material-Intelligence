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
