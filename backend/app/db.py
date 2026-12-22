"""Database: one `plans` table (history) + LangGraph's checkpointer (the agent's paused state).

Same code for both databases:
- local development: SQLite file (no setup needed)
- production (Render): Postgres on Neon, via the DATABASE_URL env var
"""
import json
import sqlite3
import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, Column, DateTime, String, create_engine, select
from sqlalchemy.orm import Session, declarative_base

from app.config import settings

SQLITE_FILE = settings.sqlite_path
Base = declarative_base()


class PlanRecord(Base):
    __tablename__ = "plans"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    city = Column(String)
    mode = Column(String)  # "ai" or "rules"
    request = Column(JSON)
    plan = Column(JSON)


def _is_postgres() -> bool:
    return settings.database_url.startswith(("postgres://", "postgresql://"))


def _sqlalchemy_url() -> str:
    if _is_postgres():
        # SQLAlchemy needs to be told to use the psycopg (v3) driver.
        return settings.database_url.replace("postgres://", "postgresql://", 1).replace("postgresql://", "postgresql+psycopg://", 1)
    return f"sqlite:///{SQLITE_FILE}"


engine = create_engine(_sqlalchemy_url(), pool_pre_ping=True)


def init_db() -> None:
    Base.metadata.create_all(engine)


def save_plan(request: dict, plan: dict) -> str:
    with Session(engine) as session:
        record = PlanRecord(city=plan.get("city"), mode=plan.get("mode"), request=request, plan=plan)
        session.add(record)
        session.commit()
        return record.id


def recent_plans(limit: int = 10) -> list[dict]:
    with Session(engine) as session:
        rows = session.scalars(select(PlanRecord).order_by(PlanRecord.created_at.desc()).limit(limit)).all()
        return [{"id": r.id, "created_at": r.created_at.isoformat(), "city": r.city, "mode": r.mode, "plan": r.plan} for r in rows]


def make_checkpointer():
    """LangGraph checkpointer: saves the graph's state per conversation (thread_id),
    so the agent can pause to ask a question and resume later, even after a restart."""
    if _is_postgres():
        from langgraph.checkpoint.postgres import PostgresSaver
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        pool = ConnectionPool(
            settings.database_url,
            max_size=5,
            kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
            # Neon's free tier suspends after ~5 idle minutes and closes all connections.
            # `check` tests each connection before use and replaces dead ones;
            # `max_idle` drops connections idle for over a minute.
            check=ConnectionPool.check_connection,
            max_idle=60,
            open=True,
        )
        saver = PostgresSaver(pool)
    else:
        from langgraph.checkpoint.sqlite import SqliteSaver

        saver = SqliteSaver(sqlite3.connect(SQLITE_FILE, check_same_thread=False))
    saver.setup()  # creates the checkpoint tables if they don't exist
    return saver


def to_json(value) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)
