import os
from pathlib import Path

from dotenv import load_dotenv

# Loads ai-service/.env if present. Real secrets stay out of git.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

SERVICE_TOKEN = os.environ.get("AI_SERVICE_TOKEN", "")
SAFE_BALANCE = float(os.environ.get("SAFE_CASH_BALANCE", "0"))
# Copilot reads the ledger through a READ-ONLY role. Never the owner role.
COPILOT_DATABASE_URL = os.environ.get("COPILOT_DATABASE_URL", "")
