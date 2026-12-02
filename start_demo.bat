@echo off
cd /d "%~dp0"
set MATERIAL_INTELLIGENCE_SUBMITTER_KEY=demo-submitter-key
set MATERIAL_INTELLIGENCE_REVIEWER_KEY=demo-reviewer-key
set MATERIAL_INTELLIGENCE_ADMIN_KEY=demo-admin-key
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000/"
.\.venv\Scripts\uvicorn.exe backend.main:app --host 127.0.0.1 --port 8000
