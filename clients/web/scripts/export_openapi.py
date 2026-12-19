"""Print the backend's OpenAPI schema without a running database.

The web client's API types are generated from this output (npm run api:generate).
"""

import json
import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
os.environ.setdefault("FAMILY_LEDGER_API_TOKEN", "openapi-export")
os.environ.setdefault("FAMILY_LEDGER_LEDGER_CONFIG_PATH", str(REPO_ROOT / "config" / "ledger.yaml"))

import family_ledger.db  # noqa: E402

# create_app() waits for Postgres at startup; the schema does not need it.
family_ledger.db.wait_for_database = lambda *args, **kwargs: None  # type: ignore[assignment]

from family_ledger.main import app  # noqa: E402

print(json.dumps(app.openapi(), indent=2, sort_keys=True))
