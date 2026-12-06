
;(() => {
  const LANG_KEY = "mi_lang";
  const CACHE_KEY = "mi_auto_trans_cache_v1";

  const origNodeMap = new WeakMap();
  const renderedNodeMap = new WeakMap();
  const origAttrMap = new WeakMap();
  let origDocTitle = document.title;

  // 載入 localStorage 永久翻譯快取（保證 0ms 重複使用與離線支援）
  let autoCache = {};
  try {
    autoCache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch (e) {
    autoCache = {};
  }

  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(autoCache));
    } catch (e) {}
  }

  // 1. 內建精準工程字典（0ms 優先命中）
  const ZH_TO_EN_EXACT = {
    "首頁總覽": "Home",
    "材料資料庫": "Materials",
    "智慧選材分析": "Analysis",
    "資料來源": "Data Sources",
    "審核中心": "Review Center",
    "展示身分:": "Demo Role:",
    "展示身分：": "Demo Role:",
    "工程師": "Engineer",
    "審核員": "Reviewer",
    "訪客": "Guest",
    "智慧選材分析中心 | Material Intelligence": "AI Selection & Analysis | Material Intelligence",
    "材料詳情 | Material Intelligence": "Material Details | Material Intelligence",
    "人工審核中心 | Material Intelligence": "Review Center | Material Intelligence",
    "資料來源與原廠 TDS 溯源 | Material Intelligence": "Data Sources & TDS Registry | Material Intelligence",
    "Material Intelligence | 智慧材料決策平台": "Material Intelligence | Smart Material Decision Platform",
    "Material Intelligence — 可追溯工程塑膠與生質材料資料庫": "Material Intelligence — Traceable Engineering & Bio-Polymer Database",
    "Material Intelligence — 跨材料物性比對與 AI 智慧選材": "Material Intelligence — Multi-Material Comparison & AI Selection",
    "Material Intelligence — 人工審核與資料治理稽核中心": "Material Intelligence — Human-in-the-Loop Review & Audit Center",
    "Material Intelligence — 原廠技術規格書 (TDS) 溯源總表": "Material Intelligence — Official Manufacturer TDS Source Registry",
    "可追溯工程塑膠與生質材料資料庫": "Traceable Engineering & Bio-Polymer Database",
    "AI 驅動・可追溯材料物性與選材治理平台": "AI-Powered Traceable Material Property & Selection Governance Platform",
    "洞察材料實測數據": "Gain Insights from Measured Material Data",
    "做出可追溯的永續選材決策": "Make Traceable, Sustainable Material Decisions",
    "做出可追溯永續選材決策": "Make Traceable, Sustainable Material Decisions",
    "整合 Turso (libSQL) 材料物性治理與可追溯 AI 輔助分析, 提供多材料比較, 缺漏風險警示與人工審核閉環.": "Integrates Turso (libSQL) material property governance with TDS-grounded AI analysis, offering multi-material comparison, missing-data risk alerts, and a human review loop.",
    "搜尋材料代號, 名稱或分類 (例如 PET, rPP, Polyester)...": "Search material code, name, or category (e.g., PET, rPP, Polyester)...",
    "一鍵體驗 AI 智慧選材情境:": "One-Click AI Material Selection Scenarios:",
    "食品包裝・耐熱・優先再生材料": "Food Packaging · Heat Resistance · Recycled Priority",
    "高機械強度・低吸濕・成型製程比較": "High Mechanical Strength · Low Moisture · Process Comparison",
    "再生料 rPET / rPP 永續與缺漏風險評估": "Recycled rPET / rPP Sustainability & Missing-Data Risk Assessment",
    "材料總數": "Polymer Families",
    "商業牌號數": "Commercial Grades",
    "已確認項目 (Source Confirmed)": "Verified Properties (Source Confirmed)",
    "待審核 / 缺漏項目": "Pending Review / Missing Fields",
    "探索材料資料庫": "Explore Material Database",
    "原生材料 (Virgin)": "Virgin Material",
    "再生材料 (Recycled)": "Recycled Material",
    "生質材料 (Bio-based)": "Bio-Based Material",
    "原生料": "Virgin",
    "再生料": "Recycled",
    "生質料": "Bio-based",
    "查看詳情": "View Details",
    "系統總覽": "Overview",
    "選材分析": "Analysis",
    "人工審核": "Review",
    "資料來源": "Sources",
    "材料詳情": "Material Details",
    "瀏覽器訪客 (只讀)": "Viewer (Read-Only)",
    "訪客 (只讀)": "Viewer (Read-Only)",
    "工程師 (可提交補件)": "Submitter (Engineer)",
    "審核員 (可核准入庫)": "Reviewer (QA Approver)",
    "匯出 8 章節正式工程報告 (PDF)": "Export 8-Chapter Engineering Report (PDF)",
    "食品／飲料直接接觸 (FDA / EU 紅燈攔截)": "Direct Food / Beverage Contact (FDA / EU Hard Gate)",
    "一般工業／機構外殼 (標準工程選材)": "General Industrial / Enclosure (Standard Engineering)",
    "高溫耐熱結構件 (Tm / HDT 重點檢核)": "High-Temperature Structural Part (Tm / HDT Focus)",
  "紅燈禁用": "Hard Gate Blocked",
  "紅燈攔截": "Hard Gate Blocked",
  "法規紅燈：rPP 禁止用於食品接觸": "Regulatory Hard Gate: rPP is prohibited for food contact",
  "法規與來源紅燈攔截": "Regulatory & Source Hard Gate",
  "法規與食安紅燈攔截": "Regulatory & Food-Safety Hard Gate",
  "醫療合規紅燈攔截": "Medical Compliance Hard Gate",
  "熱力學工況紅燈攔截": "Thermal Condition Hard Gate",
  "極端耐熱紅燈攔截": "Extreme Heat Resistance Hard Gate",
  "化學相容性紅燈攔截": "Chemical Compatibility Hard Gate",
  "有機溶劑紅燈攔截": "Organic Solvent Hard Gate",
  "戶外耐候紅燈攔截": "Outdoor Weathering Hard Gate",
  "防火阻燃紅燈攔截": "Flame Retardancy Hard Gate",
  "化學與食安紅燈攔截": "Chemical & Food-Safety Hard Gate",
  "缺乏 FDA/EFSA 食品接觸認證": "Lacks FDA/EFSA food-contact certification",
  "食品接觸合規": "Food-Contact Compliant",
  "零寬字元防禦": "Zero-Width Character Defense",
  "零寬字元繞過已清除": "Zero-width bypass characters sanitized",
  "已清除隱形控制字元": "Hidden control characters removed"
};
  const DATA_EN_TO_ZH_EXACT = {
    "Home": "首頁總覽",
    "Materials": "材料資料庫",
    "Analysis": "智慧選材分析",
    "Data Sources": "資料來源",
    "Review Center": "審核中心",
    "Demo Role:": "展示身分：",
    "Engineer": "工程師",
    "Reviewer": "審核員",
    "Guest": "訪客",
  "Blocked — Food-Contact Policy Violation": "已封鎖 — 違反食品接觸安全政策",
  "Hard Gate Blocked": "紅燈攔截",
  "Regulatory & Food-Safety Hard Gate": "法規與食安紅燈攔截",
  "Zero-Width Character Defense": "零寬字元防禦",
    "Data Sources — Material Intelligence": "資料來源與原廠 TDS 溯源 | Material Intelligence",
    "Official Manufacturer TDS Source Registry": "原廠技術規格書（TDS）官方溯源總表",
    "Verified Data Sources & Governance Registry": "已核實原廠資料來源與治理總表",
    "A thermoplastic polyester widely used in packaging and fibers.": "熱塑性聚酯（Thermoplastic Polyester），具備優異氣體阻隔性、透明度與食品接觸安全性，廣泛用於飲料瓶胚與精密射出零件。",
    "Post-consumer recycled polyethylene terephthalate processed via solid-state polymerization for packaging and fiber applications.": "消費後回收再生聚酯（rPET），透過固相增黏（SSP）恢復黏度，大幅降低碳足跡並可符合食品級再生認證。",
    "A semi-crystalline polyolefin known for low density, chemical resistance, and fatigue resistance.": "半結晶性聚丙烯（PP），密度低（約 0.90 g/cm³）、耐化學性佳且具良好抗疲勞性，廣泛應用於包裝容器與車用內飾。",
    "Post-consumer mechanically recycled polypropylene compound designed for durable non-food technical applications.": "消費後回收聚丙烯（rPP），具備顯著減碳效益，適用於家電外殼、物流箱及非食品級工業結構件。",
    "General-purpose injection molding ABS balancing high gloss, rigidity, and impact resistance.": "通用射出級 ABS，兼具高表面光澤、尺寸穩定性與耐衝擊強度，為電子外殼與消費性產品基準材料。",
    "UV-stabilized, low-viscosity polycarbonate offering high impact toughness and dimensional thermal stability.": "抗 UV 穩定型聚碳酸酯（PC），具備極高耐衝擊韌性、透明度與高熱變形溫度（HDT > 120°C）。",
    "Unreinforced, easy-flowing Polyamide 6 with high mechanical stiffness and chemical resistance (hygroscopic).": "未強化聚醯胺 6（尼龍 6 / PA6），具高剛性與耐磨性；具吸濕性，設計時須評估調濕後的剛性變化。",
    "Higher-melting engineering polyamide offering superior heat resistance and stiffness over PA6.": "聚醯胺 66（尼龍 66 / PA66），熔點高達 260°C，耐熱性與長期抗潛變能力優於 PA6，適用於高負載機構件。",
    "Low-friction, high-fatigue crystalline engineering plastic for precision gears, bearings, and clips.": "聚甲醛（塑鋼 / POM），具低摩擦係數、高疲勞強度與優異尺寸穩定性，為精密齒輪與軸承首選。",
    "Fast-crystallizing semi-crystalline polyester with low moisture absorption and high dielectric strength.": "聚對苯二甲酸丁二酯（PBT），結晶速度快、吸水率極低且電氣絕緣性優異，廣泛用於電子連接器。",
    "Chemical-resistant, food-safe polyolefin for rigid caps, closures, containers, and industrial crates.": "高密度聚乙烯（HDPE），具優異耐化學腐蝕性與食品接觸安全性，常用於瓶蓋與工業容器。",
    "Optical-clarity amorphous thermoplastic with superior UV weathering resistance and surface hardness.": "聚甲基丙烯酸甲酯（壓克力 / PMMA），具備頂級光學透光率、耐 UV 候性與表面硬度。",
    "Renewable plant-derived polyester suitable for cold-food packaging, with low heat deflection temperature (~55°C).": "聚乳酸（生質塑膠 / PLA），可工業堆肥（EN 13432），適用於冷飲包裝，但熱變形溫度僅約 55°C。",
    "Ultra-high-temperature semi-crystalline polymer for aerospace, semiconductor, and medical implants.": "聚醚醚酮（PEEK），熔點高達 343°C 的超級工程塑膠，兼具本質阻燃與極端耐化學性。",
    "Mechanical Recycling & Solid-State Polymerization": "機械回收與固相增黏淨化 (Mechanical Recycling & SSP)",
    "Post-Consumer Mechanical Recycling": "消費後機械回收造粒 (PCR Mechanical Recycling)",
    "Industrial Composting (EN 13432)": "工業堆肥生物降解 (Industrial Composting, EN 13432)",
    "Bottle Grade PET Resin": "瓶級聚酯樹脂（射拉吹瓶專用）",
    "Carbonated Soft Drink & Water Bottle PET Resin": "碳酸飲料與飲用水瓶專用 PET 樹脂",
    "100% Post-Consumer Recycled Food-Grade PET": "100% 消費後回收食品級再生聚酯",
    "General Purpose Injection Molding PP Homopolymer": "通用射出成型聚丙烯均聚物",
    "30% Glass Fiber Reinforced PCR PP for Technical Parts": "30% 玻纖強化消費後再生 PP（工業結構件專用）",
    "General Purpose High-Gloss Injection Molding ABS": "通用高光澤射出級 ABS",
    "UL 94 V-0 Flame Retardant Injection Molding ABS": "UL 94 V-0 阻燃射出級 ABS",
    "UV-Stabilized Transparent Engineering Components": "抗 UV 穩定型透明工程塑膠",
    "General Purpose High-Impact Polycarbonate with Mold Release": "通用高耐衝擊聚碳酸酯（含脫模劑）",
    "Fast-Cycling Injection Molding Structural Parts": "快速成型射出級未強化尼龍 6",
    "30% Glass Fiber Reinforced Structural Polyamide 6": "30% 玻纖強化高剛性結構尼龍 6",
    "Unreinforced High-Heat Injection Molding Polyamide 66": "未強化高耐熱射出級尼龍 66",
    "30% Glass Fiber Reinforced Under-the-Hood PA66": "30% 玻纖強化引擎室耐高溫尼龍 66",
    "Standard Injection Molding POM Copolymer": "標準射出級共聚甲醛塑鋼",
    "High-Stiffness General Purpose POM Homopolymer": "高剛性通用均聚甲醛塑鋼",
    "Unreinforced Low-Viscosity Injection Molding PBT": "未強化低黏度快成型 PBT 聚酯",
    "30% Glass Fiber Reinforced PBT for Electrical Connectors": "30% 玻纖強化電子連接器專用 PBT",
    "High-Stiffness Injection Molding HDPE for Caps & Closures": "高剛性射出級 HDPE（食品瓶蓋與密封件專用）",
    "High-Heat Optical Grade Injection Molding PMMA": "高耐熱光學級射出壓克力",
    "Bio-Based Food-Contact PLA Film & Thermoforming Grade": "生質食品接觸級 PLA（冷飲杯與熱成型片材專用）",
    "Standard Viscosity Unreinforced High-Temperature PEEK": "標準黏度未強化超高溫超級工程塑膠",
    "FDA 21 CFR 177.1630 / EU Food Contact Compliant": "符合 FDA 21 CFR 177.1630 / 歐盟食品接觸規範",
    "FDA 21 CFR 177.1630 / EU 10/2011 Compliant": "符合 FDA 21 CFR 177.1630 / 歐盟 EU 10/2011 食品接觸規範",
    "Food Contact Quality (EU / FDA)": "食品接觸級認證品質 (EU / FDA)",
    "FDA LNO & EFSA Approved Food-Contact rPET": "通過美國 FDA LNO 與歐盟 EFSA 食品接觸級再生認證",
    "EU 10/2011 & FDA Compliant": "符合歐盟 EU 10/2011 與美國 FDA 食品接觸規範",
    "FDA 21 CFR 177.1520 & EU 10/2011 Compliant": "符合 FDA 21 CFR 177.1520 與歐盟 EU 10/2011 食品接觸規範",
    "FDA 21 CFR & EU 10/2011 Food Contact Approved": "通過 FDA 21 CFR 與歐盟 EU 10/2011 冷食接觸認證",
    "PROHIBITED (Non-food / Non-medical only)": "【法規嚴禁】僅限非食品／非醫療工業用途",
    "PROHIBITED (Non-food / Automotive & Appliance only)": "【法規嚴禁】僅限車用與家電工業件，嚴禁食品／醫療接觸",
    "Official manufacturer technical data sheet.": "經核對之原廠官方技術規格書（Official Manufacturer TDS）。",
    "Published specifications are for reference. Actual delivered material quality must be confirmed using its COA.": "原廠規格書數值為典型參考值，實際進料品質須依逐批出廠檢驗報告（COA）為準。",
    "Published specifications are typical values for reference. Confirm batch quality via COA.": "原廠規格書數值為典型參考值，正式量產前須以供應商逐批 COA 檢驗報告確認。",
    "Mechanical values depend strongly on moisture conditioning (Dry as Molded vs. 50% RH).": "工程警示：尼龍機械性能受含水率影響極大（射出乾態 DAM 與 50% RH 調濕態剛性差異顯著）。",
    "Mechanical properties vary significantly between Dry as Molded (DAM) and Conditioned (50% RH).": "工程警示：射出乾態（DAM）與調濕態（50% RH）機械強度差異顯著，結構設計須採調濕基準核算。",
    "Bulk density of PET pellets, not polymer density.": "此數值為 PET 粒子堆積密度（Bulk Density），非塑膠本體真密度。",
    "Bottle-grade PET TDS specifies IV and AA rather than molded bar modulus.": "瓶級 PET 原廠規格書以固有黏度（IV）與乙醛含量為核心，未列射出試片拉伸模數（不適用）。",
    "Bottle resin TDS focuses on IV, color, and food-grade purity.": "瓶級再生樹脂 TDS 聚焦於固有黏度（IV）、色澤與食品純度，未列射出標準試片模數。",
    "Not reported in standard ISO summary table.": "原廠 ISO 標準物性摘要表未公開此項數據（依可追溯原則標記缺失，不予推估）。",
    "Hygroscopic warning: verify conditioned stiffness before structural sign-off.": "吸濕警語：PA6 吸濕後剛性大幅下降，結構設計簽核前務必核對調濕態（Conditioned）數據。",
    "High stiffness structural grade; account for moisture conditioning.": "高剛性結構強化級；進行有限元素分析（FEA）與結構設計時須計入吸濕折減係數。",
    "Low HDT warning: deforms in hot beverage applications.": "低耐熱警語：PLA 熱變形溫度僅約 55°C，盛裝熱飲或高溫環境下極易軟化變形。",
    "Not intended for food, beverage, potable water, or medical applications": "原廠明確規定禁止用於食品、飲料、飲用水接觸及醫療器材應用",
    "Strictly prohibited for food, beverage, or medical contact": "原廠嚴格禁止用於食品、飲料或醫療接觸用途",
    "Do not exceed 230°C (formaldehyde risk)": "料管溫度嚴禁超過 230°C（過熱將裂解產生甲醛氣體）",
    "Avoid overheating FR additives": "成型時避免料溫過高導致阻燃劑熱裂解",
    "Dry as Molded (DAM); Conditioned (50% RH) drops to ~1200 MPa": "射出乾態 (DAM)；50% RH 調濕後模數降至約 1200 MPa",
    "Dry as Molded (DAM); Conditioned ~45 MPa": "射出乾態 (DAM)；調濕後降伏強度約 45 MPa",
    "23°C, Dry as Molded (DAM); Conditioned ~50 kJ/m2": "23°C，射出乾態 (DAM)；調濕後缺口衝擊提升至約 50 kJ/m²",
    "DAM; Conditioned (50% RH) drops to ~6000 MPa": "射出乾態 (DAM)；50% RH 調濕後模數降至約 6000 MPa",
    "DAM; Conditioned ~115 MPa": "射出乾態 (DAM)；調濕後拉伸強度約 115 MPa",
    "23°C, DAM; Conditioned ~22 kJ/m2": "23°C，射出乾態 (DAM)；調濕後缺口衝擊約 22 kJ/m²",
    "DAM; Conditioned ~1500 MPa": "射出乾態 (DAM)；調濕後模數約 1500 MPa",
    "DAM; Conditioned ~55 MPa": "射出乾態 (DAM)；調濕後強度約 55 MPa",
    "DAM; Conditioned ~7200 MPa": "射出乾態 (DAM)；調濕後模數約 7200 MPa",
    "DAM; Conditioned ~130 MPa": "射出乾態 (DAM)；調濕後強度約 130 MPa",
    "0.45 MPa — not suitable for hot liquids above 50°C": "0.45 MPa 負載；不適用於 50°C 以上熱飲環境",
    "23°C, Brittle notch sensitivity": "23°C（具缺口脆性敏感特徵）",
    "Brittle without impact modifier": "未添加增韌劑前延伸率較低（質脆）",
    "High-temp barrel required": "需配備高溫專用料管與模具加熱系統",
    "1.45 mm (Inherently flame retardant)": "1.45 mm（本質自熄阻燃，無須添加鹵素阻燃劑）",
    "Injection molding": "射出成型 (Injection Molding)",
    "Saturation in water at 23°C": "23°C 水中飽和吸水率",
    "Saturation at 23°C": "23°C 飽和吸水率",
    "4 - 6 hours, dew point -40°C": "乾燥 4–6 小時，露點須達 -40°C",
    "5 hours, dew point -40°C": "乾燥 5 小時，露點須達 -40°C",
    "4 hours, dew point -40°C": "乾燥 4 小時，露點須達 -40°C",
    "4 hours, moisture < 0.02%": "乾燥 4 小時（含水率須 < 0.02%）",
    "4 hours (target moisture < 0.15%)": "乾燥 4 小時（目標含水率 < 0.15%）",
    "2 - 4 hours": "乾燥 2–4 小時",
    "3 - 4 hours": "乾燥 3–4 小時",
    "4 hours": "乾燥 4 小時",
    "3 hours": "乾燥 3 小時",
    "50 mm/min, Yield": "50 mm/min，降伏點 (Yield)",
    "1.80 MPa, unannealed": "1.80 MPa，未退火 (Unannealed)",
    "1.80 MPa, annealed": "1.80 MPa，退火處理 (Annealed)",
    "Acetaldehyde (AA) <= 1.00 ppm": "乙醛含量 (AA) ≤ 1.00 ppm",
    "Acetaldehyde (AA) <= 1.0 ppm": "乙醛含量 (AA) ≤ 1.0 ppm",
    "Batch COA required": "須逐批檢附出廠檢驗報告 (COA)",
    "Cold food & drink approved": "核准用於冷食與冷飲包裝",
    "Food-contact approved": "通過食品接觸安全核准"
};

  const ZH_TO_EN_REGEX = [
    [/^(\d+)\s*待審\s*\/\s*(\d+)\s*缺漏$/, "$1 Pending / $2 Missing"],
    [/^共\s*(\d+)\s*種(?:工程|高分子)?材料(?:家族)?$/, "$1 Polymer Families"],
    [/^共\s*(\d+)\s*支(?:原廠)?商業牌號$/, "$1 Commercial Grades"],
    [/^共\s*(\d+)\s*筆(?:物性)?(?:規格|資料|紀錄|來源)?$/, "$1 Records"],
    [/^共\s*(\d+)\s*項(?:指標|物性|條件)?$/, "$1 Items"],
    [/^已選擇?\s*(\d+)\s*(?:項|種)(?:材料)?$/, "$1 Selected"],
    [/^顯示\s*(\d+)\s*\/\s*(\d+)\s*筆$/, "Showing $1 / $2"],
    [/^共辨識出\s*(\d+)\s*筆物性規格！點擊卡片即可帶入下方審核表單：$/, "Detected $1 properties! Click a card to populate the form:"]
  ];

  const LABEL_EN_TO_ZH = {
    "tensile_modulus": "拉伸模數 (Tensile Modulus)",
    "tensile modulus": "拉伸模數 (Tensile Modulus)",
    "tensile_strength": "拉伸強度 (Tensile Strength)",
    "tensile strength": "拉伸強度 (Tensile Strength)",
    "flexural_strength": "彎曲強度 (Flexural Strength)",
    "flexural strength": "彎曲強度 (Flexural Strength)",
    "charpy_notched_impact": "缺口衝擊強度 (Charpy Impact)",
    "charpy notched impact": "缺口衝擊強度 (Charpy Impact)",
    "elongation_at_break": "斷裂伸長率 (Elongation at Break)",
    "elongation at break": "斷裂伸長率 (Elongation at Break)",
    "melting_temperature": "熔點 (Melting Temp)",
    "melting temperature": "熔點 (Melting Temp)",
    "hdt_1_8_mpa": "熱變形溫度 HDT (1.8 MPa)",
    "hdt 1.8 mpa": "熱變形溫度 HDT (1.8 MPa)",
    "hdt_0_45_mpa": "熱變形溫度 HDT (0.45 MPa)",
    "hdt 0.45 mpa": "熱變形溫度 HDT (0.45 MPa)",
    "vicat_softening_temperature": "維卡軟化溫度 (Vicat)",
    "vicat softening temperature": "維卡軟化溫度 (Vicat)",
    "glass_transition_temperature": "玻璃轉移溫度 (Tg)",
    "glass transition temperature": "玻璃轉移溫度 (Tg)",
    "density": "密度 (Density)",
    "bulk_density": "堆積密度 (Bulk Density)",
    "bulk density": "堆積密度 (Bulk Density)",
    "mfr": "熔融質量流動速率 (MFR)",
    "mvr": "熔融體積流動速率 (MVR)",
    "intrinsic_viscosity": "固有黏度 (IV)",
    "intrinsic viscosity": "固有黏度 (IV)",
    "mold_shrinkage": "成型收縮率 (Mold Shrinkage)",
    "mold shrinkage": "成型收縮率 (Mold Shrinkage)",
    "water_absorption": "飽和吸水率 (Water Absorption)",
    "water absorption": "飽和吸水率 (Water Absorption)",
    "drying_temperature": "建議乾燥溫度 (Drying Temp)",
    "drying temperature": "建議乾燥溫度 (Drying Temp)",
    "melt_temperature_range": "加工熔膠溫度 (Melt Temp Range)",
    "melt temperature range": "加工熔膠溫度 (Melt Temp Range)",
    "food_contact_compliance": "食品接觸法規合規 (Food Contact)",
    "food contact compliance": "食品接觸法規合規 (Food Contact)",
    "flammability_ul94": "UL 94 阻燃等級 (Flammability)",
    "flammability ul94": "UL 94 阻燃等級 (Flammability)",
    "pcr_content": "消費後再生料比例 (PCR Content)",
    "pcr content": "消費後再生料比例 (PCR Content)",
    "virgin": "原生料 (Virgin)",
    "recycled": "再生料 (Recycled)",
    "bio-based": "生質料 (Bio-based)",
    "polyester": "聚酯類 (Polyester)",
    "polyolefin": "聚烯烴類 (Polyolefin)",
    "styrenic": "苯乙烯類 (Styrenic)",
    "engineering thermoplastic": "工程塑膠 (Engineering)",
    "polyamide": "聚醯胺 / 尼龍 (Polyamide)",
    "acrylic": "壓克力類 (Acrylic)",
    "biopolymer": "生質高分子 (Biopolymer)",
    "high-performance polymer": "超級工程塑膠 (High-Perf)",
    "mechanical": "機械性能 (Mechanical)",
    "thermal": "熱學性能 (Thermal)",
    "physical": "物理與流變 (Physical)",
    "processing": "加工視窗 (Processing)",
    "sustainability": "法規與永續 (Regulatory)",
    "manufacturer published": "原廠已公開 (Published)",
    "source confirmed": "來源已核實 (Confirmed)",
    "official manufacturer document": "原廠官方技術文件",
    "manufacturer technical data sheet": "原廠技術規格書 (TDS)",
    "verified": "已核實 (Verified)",
    "unverified": "未核實 (Unverified)"
  };

  function getLang() {
    return localStorage.getItem(LANG_KEY) || "zh";
  }

  function normalizeKey(str) {
    return str
      .replace(/\s+/g, " ")
      .replace(/（/g, " (")
      .replace(/）/g, ")")
      .replace(/：/g, ":")
      .replace(/、/g, ", ")
      .replace(/，/g, ", ")
      .replace(/。/g, ".")
      .replace(/；/g, "; ")
      .replace(/\s+([,.;:\)])/g, "$1")
      .replace(/\(\s+/g, "(")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  // =========================================================================
  // 2. 自動雙向翻譯引擎（含高分子專有名詞遮罩保護 + 同詞合併 + 本地快取）
  // =========================================================================
  const PROTECTED_TERMS_RX = /\b(?:ISO\s*\d+(?:[-\/]\d+)*|ASTM\s*[A-Z]\d+(?:-\d+)?|UL\s*94\s*[A-Z0-9-]+|FDA(?:\s*21\s*CFR(?:\s*[\d.]+)?)?|EFSA|EU\s*10\/2011|EN\s*\d+|rPET|rPP|PET|PP|ABS|PC|PA66|PA6|POM|PBT|HDPE|PMMA|PLA|PEEK|HDT|MFR|MVR|DAM|COA|TDS|SSP|PCR|MPa|GPa|kJ\/m2|kJ\/m²|g\/cm3|g\/cm³|kg\/m3|kg\/m³|dl\/g|ppm)\b/g;

  function maskTerms(text) {
    const tokens = [];
    const masked = text.replace(PROTECTED_TERMS_RX, (match) => {
      const id = `[[T${tokens.length}]]`;
      tokens.push(match);
      return id;
    });
    return { masked, tokens };
  }

  function unmaskTerms(text, tokens) {
    let out = text;
    tokens.forEach((val, idx) => {
      const rx = new RegExp(`\\[\\[\\s*T${idx}\\s*\\]\\]`, "gi");
      out = out.replace(rx, val);
    });
    return out.replace(/\s{2,}/g, " ").trim();
  }

  // 判斷英文句子是否屬於「需要自動翻成中文的材料簡介/警語/說明」（排除代號、標準與純數字）
  function shouldAutoTranslateEnToZh(norm) {
    if (!norm || /[\u4e00-\u9fff]/.test(norm)) return false;
    if (/^https?:\/\//i.test(norm)) return false;
    if (/^[\d\s.,\-+~<>≤≥=%°C\/()]+$/.test(norm)) return false;
    if (/^(?:ISO|ASTM|UL\s*94|EN)\s*[\dA-Z\-./]+$/i.test(norm)) return false;
    if (["MISSING", "N/A", "Source Confirmed", "Manufacturer Published", "Verified", "Unverified", "EN", "Material Intelligence"].includes(norm)) return false;
    // 至少包含 3 個英文單字，代表是描述句或簡介片語
    const words = norm.match(/[A-Za-z]{2,}/g);
    return words && words.length >= 3;
  }

  const inFlightMap = new Map();
  const pendingCallbacks = new Map();

  async function requestTranslationApi(text, sl, tl) {
    const { masked, tokens } = maskTerms(text);
    // 優先使用免金鑰公開神經翻譯端點
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(masked)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && Array.isArray(data[0])) {
          const translated = data[0].map((seg) => seg[0] || "").join("");
          if (translated.trim()) {
            return unmaskTerms(translated, tokens);
          }
        }
      }
    } catch (e) {}

    // 備援端點：MyMemory 公開翻譯 API
    try {
      const pair = `${sl === "zh-TW" ? "zh-TW" : "en"}|${tl === "zh-TW" ? "zh-TW" : "en"}`;
      const res2 = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(masked)}&langpair=${encodeURIComponent(pair)}`);
      if (res2.ok) {
        const data2 = await res2.json();
        const t2 = data2?.responseData?.translatedText;
        if (t2 && t2.trim()) {
          return unmaskTerms(t2, tokens);
        }
      }
    } catch (e) {}

    return null;
  }

  function queueAutoTranslate(normKey, sl, tl, onDone) {
    const cacheId = `${sl}->${tl}::${normKey}`;
    if (autoCache[cacheId]) {
      onDone(autoCache[cacheId]);
      return;
    }

    if (!pendingCallbacks.has(cacheId)) {
      pendingCallbacks.set(cacheId, []);
    }
    pendingCallbacks.get(cacheId).push(onDone);

    if (inFlightMap.has(cacheId)) return;

    const promise = requestTranslationApi(normKey, sl, tl).then((result) => {
      inFlightMap.delete(cacheId);
      const cbs = pendingCallbacks.get(cacheId) || [];
      pendingCallbacks.delete(cacheId);
      if (result) {
        autoCache[cacheId] = result;
        saveCache();
        cbs.forEach((cb) => cb(result));
      }
    });
    inFlightMap.set(cacheId, promise);
  }

  // =========================================================================
  // 3. 同步轉換與非同步補完管線
  // =========================================================================
  const RED_FLAG_PREFIX_EN = {
    "【化學相容性紅燈攔截】": "[Chemical Compatibility Hard Gate]",
    "【化學與食安紅燈攔截】": "[Chemical & Food-Safety Hard Gate]",
    "【戶外耐候紅燈攔截】": "[Outdoor Weathering Hard Gate]",
    "【有機溶劑紅燈攔截】": "[Organic Solvent Hard Gate]",
    "【極端耐熱紅燈攔截】": "[Extreme Heat Resistance Hard Gate]",
    "【法規與來源紅燈攔截】": "[Regulatory & Source Hard Gate]",
    "【法規與食安紅燈攔截】": "[Regulatory & Food-Safety Hard Gate]",
    "【熱力學工況紅燈攔截】": "[Thermal Condition Hard Gate]",
    "【紅燈禁用】": "[Hard Gate Blocked]",
    "【醫療合規紅燈攔截】": "[Medical Compliance Hard Gate]",
    "【防火阻燃紅燈攔截】": "[Flame Retardancy Hard Gate]"
  };

  function translateRedFlagPrefixes(text) {
    let out = String(text || "");
    for (const [zhPrefix, enPrefix] of Object.entries(RED_FLAG_PREFIX_EN)) {
      if (out.includes(zhPrefix)) {
        out = out.split(zhPrefix).join(enPrefix + " ");
      }
    }
    out = out.replace(/【[^】]*紅燈[^】]*】/g, "[Hard Gate Blocked] ");
    out = out.replace(/紅燈攔截/g, "Hard Gate Blocked");
    return out.replace(/\s{2,}/g, " ").trim();
  }

  function resolveText(raw, lang, asyncApplyCallback) {
    if (!raw || !raw.trim()) return raw;
    const trimmed = raw.trim();
    if (/^https?:\/\//i.test(trimmed)) return raw;

    const badgePrefixMatch = trimmed.match(/^([🔒🔓✓✔]\s*)(.+)$/);
    if (badgePrefixMatch) {
      const innerTranslated = resolveText(badgePrefixMatch[2], lang, null);
      if (innerTranslated !== badgePrefixMatch[2]) {
        return raw.replace(trimmed, badgePrefixMatch[1] + innerTranslated);
      }
    }

    const leadingSpace = raw.match(/^\s*/)[0];
    const trailingSpace = raw.match(/\s*$/)[0];
    const norm = normalizeKey(raw);

    if (lang === "en") {
      if (!/[\u4e00-\u9fff]/.test(raw)) return raw;

      // 1. 優先命中內建精準字典
      if (ZH_TO_EN_EXACT[norm]) {
        return leadingSpace + ZH_TO_EN_EXACT[norm] + trailingSpace;
      }
      // 1b. 處理 11 種動態紅燈前綴（避免含材料代號或原因時漏翻）
      const prefixTranslated = translateRedFlagPrefixes(norm);
      if (prefixTranslated !== norm) {
        const cacheIdPrefix = `zh-TW->en::${prefixTranslated}`;
        if (autoCache[cacheIdPrefix]) {
          return leadingSpace + autoCache[cacheIdPrefix] + trailingSpace;
        }
        if (asyncApplyCallback && /[\u4e00-\u9fff]/.test(prefixTranslated)) {
          queueAutoTranslate(prefixTranslated, "zh-TW", "en", (translated) => {
            if (getLang() === "en") {
              asyncApplyCallback(leadingSpace + translated + trailingSpace);
            }
          });
        }
        return leadingSpace + prefixTranslated + trailingSpace;
      }
      // 2. 命中動態數字正則
      for (const [rx, rep] of ZH_TO_EN_REGEX) {
        if (rx.test(norm)) {
          return leadingSpace + norm.replace(rx, rep) + trailingSpace;
        }
      }
      // 3. 命中瀏覽器自動翻譯快取
      const cacheId = `zh-TW->en::${norm}`;
      if (autoCache[cacheId]) {
        return leadingSpace + autoCache[cacheId] + trailingSpace;
      }
      // 4. 觸發背景自動翻譯並在完成後即時更新該元素
      if (asyncApplyCallback) {
        queueAutoTranslate(norm, "zh-TW", "en", (translated) => {
          if (getLang() === "en") {
            asyncApplyCallback(leadingSpace + translated + trailingSpace);
          }
        });
      }
      return raw;
    } else {
      // 繁中模式
      if (DATA_EN_TO_ZH_EXACT[trimmed]) {
        return raw.replace(trimmed, DATA_EN_TO_ZH_EXACT[trimmed]);
      }
      if (DATA_EN_TO_ZH_EXACT[norm]) {
        return raw.replace(trimmed, DATA_EN_TO_ZH_EXACT[norm]);
      }
      const lower = norm.toLowerCase();
      if (LABEL_EN_TO_ZH[lower]) {
        return raw.replace(trimmed, LABEL_EN_TO_ZH[lower]);
      }
      // 若是未來新增的英文簡介或警語句子，自動翻譯為繁體中文並快取
      if (shouldAutoTranslateEnToZh(norm)) {
        const cacheId = `en->zh-TW::${norm}`;
        if (autoCache[cacheId]) {
          return leadingSpace + autoCache[cacheId] + trailingSpace;
        }
        if (asyncApplyCallback) {
          queueAutoTranslate(norm, "en", "zh-TW", (translated) => {
            if (getLang() === "zh") {
              asyncApplyCallback(leadingSpace + translated + trailingSpace);
            }
          });
        }
      }
      return raw;
    }
  }

  let isApplying = false;

  function applyLanguageToDom(root = document.body) {
    if (!root || isApplying) return;
    isApplying = true;
    const lang = getLang();
    document.documentElement.lang = lang === "en" ? "en" : "zh-Hant";

    try {
      // 0. 同步翻譯瀏覽器分頁標題 (<title>)
      if (origDocTitle) {
        const nextTitle = resolveText(origDocTitle, lang, (asyncTitle) => {
          document.title = asyncTitle;
        });
        if (document.title !== nextTitle) {
          document.title = nextTitle;
        }
      }

      // 1. 掃描並翻譯頁面所有文字節點
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.parentElement) return NodeFilter.FILTER_REJECT;
          const tag = node.parentElement.tagName;
          if (["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "CODE", "PRE"].includes(tag)) {
            return NodeFilter.FILTER_REJECT;
          }
          if (node.parentElement.closest("#mi-lang-switcher")) {
            return NodeFilter.FILTER_REJECT;
          }
          if (!node.nodeValue || !node.nodeValue.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      });

      const nodes = [];
      let n;
      while ((n = walker.nextNode())) nodes.push(n);

      nodes.forEach((textNode) => {
        if (!origNodeMap.has(textNode) || renderedNodeMap.get(textNode) !== textNode.nodeValue) {
          origNodeMap.set(textNode, textNode.nodeValue);
        }
        const originalText = origNodeMap.get(textNode);
        const targetText = resolveText(originalText, lang, (asyncText) => {
          isApplying = true;
          try {
            textNode.nodeValue = asyncText;
            renderedNodeMap.set(textNode, asyncText);
          } finally {
            isApplying = false;
          }
        });
        if (textNode.nodeValue !== targetText) {
          textNode.nodeValue = targetText;
        }
        renderedNodeMap.set(textNode, textNode.nodeValue);
      });

      // 2. 掃描並翻譯所有屬性（placeholder、title、aria-label、alt、按鈕 value）
      root.querySelectorAll("[placeholder], [title], [aria-label], [alt], input[type='button'], input[type='submit']").forEach((el) => {
        if (el.closest("#mi-lang-switcher")) return;
        let saved = origAttrMap.get(el);
        if (!saved) {
          saved = {
            placeholder: el.getAttribute("placeholder"),
            title: el.getAttribute("title"),
            ariaLabel: el.getAttribute("aria-label"),
            alt: el.getAttribute("alt"),
            value: (el.tagName === "INPUT" && (el.type === "button" || el.type === "submit")) ? el.value : null
          };
          origAttrMap.set(el, saved);
        }
        if (saved.placeholder) {
          const next = resolveText(saved.placeholder, lang, (t) => el.setAttribute("placeholder", t));
          if (el.getAttribute("placeholder") !== next) el.setAttribute("placeholder", next);
        }
        if (saved.title) {
          const next = resolveText(saved.title, lang, (t) => el.setAttribute("title", t));
          if (el.getAttribute("title") !== next) el.setAttribute("title", next);
        }
        if (saved.ariaLabel) {
          const next = resolveText(saved.ariaLabel, lang, (t) => el.setAttribute("aria-label", t));
          if (el.getAttribute("aria-label") !== next) el.setAttribute("aria-label", next);
        }
        if (saved.alt) {
          const next = resolveText(saved.alt, lang, (t) => el.setAttribute("alt", t));
          if (el.getAttribute("alt") !== next) el.setAttribute("alt", next);
        }
        if (saved.value) {
          const next = resolveText(saved.value, lang, (t) => { el.value = t; });
          if (el.value !== next) el.value = next;
        }
      });
    } finally {
      isApplying = false;
    }
  }

  function updateToggleButtons() {
    const lang = getLang();
    const zhBtn = document.getElementById("mi-lang-btn-zh");
    const enBtn = document.getElementById("mi-lang-btn-en");
    if (!zhBtn || !enBtn) return;

    const activeStyle = "background:#0f172a;color:#ffffff;font-weight:700;";
    const idleStyle = "background:transparent;color:#475569;font-weight:500;";
    zhBtn.style.cssText = "border:none;border-radius:6px;padding:4px 10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;" + (lang === "zh" ? activeStyle : idleStyle);
    enBtn.style.cssText = "border:none;border-radius:6px;padding:4px 10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;" + (lang === "en" ? activeStyle : idleStyle);
  }

  function setLanguage(lang) {
    localStorage.setItem(LANG_KEY, lang);
    updateToggleButtons();
    applyLanguageToDom(document.body);
    window.dispatchEvent(new CustomEvent("mi-lang-change", { detail: { lang } }));
  }

  function injectLanguageSwitcher() {
    if (document.getElementById("mi-lang-switcher")) return;

    const box = document.createElement("div");
    box.id = "mi-lang-switcher";
    box.className = "no-print";
    box.style.cssText = "display:inline-flex;align-items:center;gap:2px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;padding:2px;margin-left:10px;vertical-align:middle;box-shadow:0 1px 3px rgba(15,23,42,0.08);";

    const zhBtn = document.createElement("button");
    zhBtn.id = "mi-lang-btn-zh";
    zhBtn.type = "button";
    zhBtn.textContent = "繁中";
    zhBtn.addEventListener("click", () => setLanguage("zh"));

    const enBtn = document.createElement("button");
    enBtn.id = "mi-lang-btn-en";
    enBtn.type = "button";
    enBtn.textContent = "EN";
    enBtn.addEventListener("click", () => setLanguage("en"));

    box.appendChild(zhBtn);
    box.appendChild(enBtn);

    const roleSwitcher = document.querySelector(".demo-role-switcher");
    const navTarget = document.querySelector("header nav") || document.querySelector("nav") || document.querySelector("header");
    if (roleSwitcher && roleSwitcher.parentElement) {
      roleSwitcher.parentElement.insertBefore(box, roleSwitcher.nextSibling);
    } else if (navTarget) {
      navTarget.appendChild(box);
    } else {
      box.style.position = "fixed";
      box.style.top = "12px";
      box.style.right = "14px";
      box.style.zIndex = "9999";
      document.body.appendChild(box);
    }

    updateToggleButtons();
    applyLanguageToDom(document.body);
  }

  // 對外公開 API（支援手動查詢翻譯或清除快取）
  window.MI_I18N = {
    getLang,
    setLanguage,
    applyLanguageToDom,
    autoTranslate: (text, targetLang = "zh-TW") =>
      requestTranslationApi(text, targetLang === "en" ? "zh-TW" : "en", targetLang),
    clearCache: () => {
      autoCache = {};
      saveCache();
    }
  };

  let debounceTimer = null;
  const observer = new MutationObserver(() => {
    if (isApplying) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      injectLanguageSwitcher();
      applyLanguageToDom(document.body);
    }, 50);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      injectLanguageSwitcher();
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  } else {
    injectLanguageSwitcher();
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
})();
