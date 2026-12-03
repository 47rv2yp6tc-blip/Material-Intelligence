"""Application configuration and secure path definitions."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
SEED_MATERIALS_PATH = DATA_DIR / "materials.json"

if not SEED_MATERIALS_PATH.exists():
    _alt_data = Path.cwd() / "data"
    if (_alt_data / "materials.json").exists():
        DATA_DIR = _alt_data
        SEED_MATERIALS_PATH = DATA_DIR / "materials.json"

RULES_PATH = DATA_DIR / "analysis-rules.json"

if os.getenv("VERCEL"):
    STORAGE_DIR = Path("/tmp/material_intel/storage")
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
else:
    STORAGE_DIR = BASE_DIR / "backend" / "storage"

DB_PATH = STORAGE_DIR / "material_intelligence.db"
TURSO_DATABASE_URL = os.getenv("TURSO_DATABASE_URL", "").strip()
TURSO_AUTH_TOKEN = os.getenv("TURSO_AUTH_TOKEN", "").strip()
BACKUP_DIR = STORAGE_DIR / "backups"

# Explicit allowlist of frontend files safe to serve publicly.
# Database files, backups, backend code, and .venv are never exposed.
PUBLIC_HTML_FILES = {
    "index.html",
    "material.html",
    "analysis.html",
    "test-analysis.html",
    "sources.html",
    "review.html",
}

PUBLIC_ROOT_ASSETS = {
    "script.js",
    "material.js",
    "analysis.js",
    "sources.js",
    "review.js",
    "style.css",
    "material.css",
    "analysis.css",
    "sources.css",
    "review.css",
    "favicon.ico",
}

PUBLIC_DATA_FILES = {
    "materials.json",
    "analysis-rules.json",
}