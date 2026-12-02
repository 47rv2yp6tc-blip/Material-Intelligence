"""Vercel Python Serverless entrypoint for Material Intelligence FastAPI app."""

from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

if os.getenv("VERCEL"):
    import backend.config as _cfg

    tmp_root = Path("/tmp/material_intel")
    tmp_storage = tmp_root / "storage"
    tmp_backup = tmp_root / "backups"
    tmp_storage.mkdir(parents=True, exist_ok=True)
    tmp_backup.mkdir(parents=True, exist_ok=True)

    src_db = Path(_cfg.DB_PATH)
    tmp_db = tmp_storage / src_db.name
    if src_db.exists() and not tmp_db.exists():
        shutil.copy2(src_db, tmp_db)

    _cfg.DB_PATH = tmp_db
    _cfg.BACKUP_DIR = tmp_backup

    import backend.database as _db

    if hasattr(_db, "DB_PATH"):
        _db.DB_PATH = tmp_db

from backend.main import app  # noqa: E402, F401