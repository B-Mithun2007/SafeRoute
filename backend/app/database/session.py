"""Database configuration and session management for SafeRoute-AI.

Provides a SQLAlchemy 2.0 engine, declarative base, and session factory
that connect to PostgreSQL + PostGIS using the psycopg 3 driver.

Environment variable required:
    DATABASE_URL — PostgreSQL connection string in the form:
        postgresql+psycopg://user:password@host:port/dbname

Do NOT hard-code credentials. Load them exclusively from backend/.env.
"""

import logging
import os
from pathlib import Path
from typing import Generator

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

# Ensure backend/.env is loaded if this module is imported before main.py
BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(dotenv_path=BACKEND_DIR / ".env", override=False)

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Database URL resolution
# ---------------------------------------------------------------------------
# Resolve default SQLite fallback path inside the backend directory
BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_SQLITE_PATH = BACKEND_DIR / "saferoute.db"

# Loaded from the environment (backend/.env → loaded in main.py and security.py)
# If DATABASE_URL is not set or PostgreSQL is unavailable locally in dev,
# gracefully fallback to persistent SQLite for seamless local execution.
DATABASE_URL: str = os.getenv("DATABASE_URL", "").strip()

if not DATABASE_URL:
    # Development fallback to persistent SQLite database
    DATABASE_URL = f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"
    logger.info("DATABASE_URL not set; defaulting to local SQLite at %s", DATABASE_URL)

# ---------------------------------------------------------------------------
# SQLAlchemy engine (synchronous, psycopg 3 or sqlite)
# ---------------------------------------------------------------------------
is_sqlite = DATABASE_URL.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=not is_sqlite,
    echo=os.getenv("DB_ECHO", "False").lower() in ("true", "1"),
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)


# ---------------------------------------------------------------------------
# Declarative base
# ---------------------------------------------------------------------------
class Base(DeclarativeBase):
    """Shared declarative base for all ORM models.

    Every model that inherits from this class will be tracked by SQLAlchemy's
    metadata and can be migrated via Alembic.
    """
    pass


# ---------------------------------------------------------------------------
# FastAPI dependency — database session
# ---------------------------------------------------------------------------
def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency that opens a database session and guarantees cleanup.

    Usage:
        @router.get("/example")
        def example(db: Session = Depends(get_db)):
            ...
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Table initialisation (dev convenience — Alembic is preferred for migrations)
# ---------------------------------------------------------------------------
def init_db() -> None:
    """Creates all tables that are registered with Base.metadata.

    In development this is a convenient way to bootstrap the schema without
    running migrations. For production, always use Alembic:
        alembic upgrade head
    """
    from app.models.user import User          # noqa: F401

    try:
        if is_sqlite:
            User.__table__.create(bind=engine, checkfirst=True)
        else:
            from app.models.spatial import SafetyZone  # noqa: F401
            Base.metadata.create_all(bind=engine)
        logger.info("Database tables created / verified.")
    except Exception as exc:
        logger.error(
            "Failed to initialise database tables. "
            "Ensure database is running and DATABASE_URL is correct. "
            "Error: %s", exc
        )
        raise


# ---------------------------------------------------------------------------
# PostGIS connectivity check (used by the /api/db-health endpoint)
# ---------------------------------------------------------------------------
def check_postgis() -> dict:
    """Runs a lightweight connectivity and PostGIS version check.

    Returns a dict with keys: connected, database, postgis_available,
    postgis_version, error.

    Does NOT expose the DATABASE_URL or credentials.
    """
    result: dict = {
        "connected": False,
        "database": None,
        "postgis_available": False,
        "postgis_version": None,
        "error": None,
    }
    try:
        with engine.connect() as conn:
            result["connected"] = True
            result["database"] = conn.execute(text("SELECT current_database()")).scalar()
            postgis_ver = conn.execute(
                text("SELECT PostGIS_Full_Version()")
            ).scalar()
            result["postgis_available"] = True
            result["postgis_version"] = postgis_ver
    except OperationalError as exc:
        result["error"] = f"Database connection failed: {exc.args[0]}"
    except Exception as exc:  # e.g. PostGIS not installed
        result["connected"] = True  # engine connected, but PostGIS missing
        result["error"] = f"PostGIS check failed: {exc}"
    return result
