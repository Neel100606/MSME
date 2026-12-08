import os
from pathlib import Path

import psycopg
import pytest
from dotenv import load_dotenv

# Credentials come from ai-service/.env (gitignored) or the environment, never from source.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

OWNER_URL = os.environ.get("TEST_OWNER_DATABASE_URL", "")
READONLY_URL = os.environ.get("TEST_COPILOT_DATABASE_URL", "")
if not OWNER_URL or not READONLY_URL:
    raise RuntimeError(
        "Set TEST_OWNER_DATABASE_URL and TEST_COPILOT_DATABASE_URL in ai-service/.env to run these tests."
    )


@pytest.fixture(autouse=True)
def copilot_db(monkeypatch):
    from app import config
    monkeypatch.setattr(config, "COPILOT_DATABASE_URL", READONLY_URL)
    yield


@pytest.fixture()
def owner():
    """Owner connection for seeding test data only. The Copilot code never uses it."""
    with psycopg.connect(OWNER_URL, autocommit=True) as conn:
        conn.execute("TRUNCATE businesses, users RESTART IDENTITY CASCADE")
        yield conn
