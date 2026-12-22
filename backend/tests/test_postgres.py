"""Optional: runs only when TEST_POSTGRES_URL is set (e.g. a local Docker Postgres).

Regression test: Neon's free tier closes all connections when it suspends. The agent
must recover on the next request instead of failing with OperationalError.
"""
import os

import pytest

URL = os.environ.get("TEST_POSTGRES_URL")
pytestmark = pytest.mark.skipif(not URL, reason="set TEST_POSTGRES_URL to run Postgres tests")


def test_checkpointer_survives_closed_connections():
    import psycopg

    from app import db
    from app.config import settings

    settings.database_url = URL
    saver = db.make_checkpointer()
    with saver.conn.connection() as conn:
        conn.execute("select 1")
    # what Neon does when it suspends: terminate every other connection
    with psycopg.connect(URL, autocommit=True) as admin:
        admin.execute("select pg_terminate_backend(pid) from pg_stat_activity where pid <> pg_backend_pid() and datname = current_database()")
    with saver.conn.connection() as conn:  # must hand out a fresh, working connection
        assert conn.execute("select 1").fetchone()
    saver.conn.close()
