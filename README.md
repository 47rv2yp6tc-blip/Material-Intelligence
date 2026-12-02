# Material Intelligence — AI-Powered Material Information & Decision Platform

結合材料工程知識、可追溯數據治理、永續指標評估與零幻覺 AI 分析的智慧選材決策輔助平台。

## 核心特色
1. **單一牌號與測試標準可追溯**：收錄 PET（Tairilin 3842、Arnite® A04 900）、rPET（Ertalyte® Sterra™ PET-P）、PP（Moplen HP500N）、rPP（Borcycle™ XPF1011SY-90），完整保留測試標準、條件與原廠 TDS 網址。
2. **缺漏顯性化與零幻覺 AI 選材**：採用確定性規則檢索 + Ollama 報告雙軌架構（附離線自動備援），對 Missing 數據明確標示而不推估。
3. **人機協作資料治理**：所有新增／補充數據均須進入 review_queue，透過 SQLite 原子交易鎖定與人工審核後方可寫入正式資料庫。

## 快速啟動
```powershell
$env:MATERIAL_INTELLIGENCE_SUBMITTER_KEY = "demo-submitter-key"
$env:MATERIAL_INTELLIGENCE_REVIEWER_KEY = "demo-reviewer-key"
$env:MATERIAL_INTELLIGENCE_ADMIN_KEY = "demo-admin-key"
.\.venv\Scripts\uvicorn.exe backend.main:app --host 127.0.0.1 --port 8000

$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

@'
# Material Intelligence

AI-Powered Material Information & Decision Platform

## Quick Start

    $env:MATERIAL_INTELLIGENCE_SUBMITTER_KEY = "demo-submitter-key"
    $env:MATERIAL_INTELLIGENCE_REVIEWER_KEY = "demo-reviewer-key"
    $env:MATERIAL_INTELLIGENCE_ADMIN_KEY = "demo-admin-key"
    .\.venv\Scripts\uvicorn.exe backend.main:app --host 127.0.0.1 --port 8000
