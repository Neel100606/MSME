import psycopg

from app import config


def connect():
    """Opens a read-only session. The DB role also has SELECT-only grants."""
    if not config.COPILOT_DATABASE_URL:
        raise RuntimeError("COPILOT_DATABASE_URL is not configured")
    conn = psycopg.connect(config.COPILOT_DATABASE_URL, autocommit=False)
    conn.read_only = True
    return conn
