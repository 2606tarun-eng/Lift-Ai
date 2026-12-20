#!/usr/bin/env python3
"""Idempotent Supabase/Postgres -> Snowflake sync job for LiftGuard AI.

Reads recently updated lift sessions (plus their sampled rep metrics and error
snapshots) from Postgres and MERGEs them into Snowflake. Every write is an
upsert keyed on stable ids, so a lookback window can be replayed freely and a
failed run can simply be retried.

Usage (from the repository root):
    python analytics/jobs/sync_snowflake.py --lookback-hours 72
    python analytics/jobs/sync_snowflake.py --dry-run

Environment variables (see .env.example):
    SUPABASE_DB_URL (or DATABASE_URL), SNOWFLAKE_ACCOUNT, SNOWFLAKE_USER,
    SNOWFLAKE_PASSWORD, SNOWFLAKE_ROLE (optional), SNOWFLAKE_WAREHOUSE,
    SNOWFLAKE_DATABASE, SNOWFLAKE_SCHEMA, SYNC_BATCH_SIZE, SYNC_LOOKBACK_HOURS
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Final

REPO_ROOT = Path(__file__).resolve().parents[2]

try:  # Optional: load the repo-root .env for local runs (never overrides real env vars).
    from dotenv import load_dotenv

    load_dotenv(REPO_ROOT / ".env")
except Exception:  # pragma: no cover - python-dotenv is optional
    pass

logger = logging.getLogger("liftguard.sync")

EXERCISE_SEED: Final[tuple[tuple[str, str, str], ...]] = (
    ("deadlift", "Deadlift", "hip_hinge"),
    ("back_squat", "Back Squat", "knee_dominant_squat"),
    ("bench_press", "Bench Press", "horizontal_press"),
)


class SyncConfigError(RuntimeError):
    """Raised when required environment variables or database drivers are missing."""


@dataclass(frozen=True, slots=True)
class SyncConfig:
    """Connection settings for the source Postgres and target Snowflake."""

    postgres_dsn: str
    snowflake_account: str
    snowflake_user: str
    snowflake_password: str
    snowflake_role: str | None
    snowflake_warehouse: str
    snowflake_database: str
    snowflake_schema: str
    batch_size: int = 500


@dataclass(frozen=True, slots=True)
class SyncReport:
    """Row counts written during one sync run."""

    since: datetime
    sessions: int = 0
    rep_metrics: int = 0
    error_events: int = 0
    dry_run: bool = False


# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------


def load_config(*, batch_size_override: int | None = None) -> SyncConfig:
    """Read and validate sync settings from environment variables."""
    missing: list[str] = []

    def required(name: str) -> str:
        value = os.getenv(name, "").strip()
        if not value:
            missing.append(name)
        return value

    postgres_dsn = os.getenv("SUPABASE_DB_URL", "").strip() or os.getenv("DATABASE_URL", "").strip()
    if not postgres_dsn:
        missing.append("SUPABASE_DB_URL")
    account = required("SNOWFLAKE_ACCOUNT")
    user = required("SNOWFLAKE_USER")
    # TODO(prod): support key-pair auth (SNOWFLAKE_PRIVATE_KEY_PATH) instead of passwords.
    password = os.getenv("SNOWFLAKE_PASSWORD", "").strip()
    if not password:
        missing.append("SNOWFLAKE_PASSWORD")
    warehouse = required("SNOWFLAKE_WAREHOUSE")

    if missing:
        raise SyncConfigError(
            "Missing required environment variables: " + ", ".join(sorted(set(missing)))
        )

    raw_batch = batch_size_override or int(os.getenv("SYNC_BATCH_SIZE", "500"))
    return SyncConfig(
        postgres_dsn=postgres_dsn,
        snowflake_account=account,
        snowflake_user=user,
        snowflake_password=password,
        snowflake_role=os.getenv("SNOWFLAKE_ROLE", "").strip() or None,
        snowflake_warehouse=warehouse,
        snowflake_database=os.getenv("SNOWFLAKE_DATABASE", "LIFTGUARD").strip() or "LIFTGUARD",
        snowflake_schema=os.getenv("SNOWFLAKE_SCHEMA", "ANALYTICS").strip() or "ANALYTICS",
        batch_size=max(1, raw_batch),
    )


# ---------------------------------------------------------------------------
# Connections (drivers imported lazily so --help works without them installed)
# ---------------------------------------------------------------------------


def connect_postgres(dsn: str) -> Any:
    """Open a psycopg connection returning rows as dicts."""
    try:
        import psycopg
        from psycopg.rows import dict_row
    except Exception as exc:  # pragma: no cover - depends on optional driver
        raise SyncConfigError(
            "psycopg is not installed. Run `pip install -r backend/requirements.txt`."
        ) from exc
    return psycopg.connect(dsn, row_factory=dict_row, connect_timeout=15)


def connect_snowflake(config: SyncConfig) -> Any:
    """Open a Snowflake connector connection for the configured warehouse."""
    try:
        import snowflake.connector
    except Exception as exc:  # pragma: no cover - depends on optional driver
        raise SyncConfigError(
            "snowflake-connector-python is not installed. "
            "Run `pip install -r backend/requirements.txt`."
        ) from exc
    return snowflake.connector.connect(
        account=config.snowflake_account,
        user=config.snowflake_user,
        password=config.snowflake_password,
        role=config.snowflake_role,
        warehouse=config.snowflake_warehouse,
        database=config.snowflake_database,
        schema=config.snowflake_schema,
        application="liftguard_sync",
    )


# ---------------------------------------------------------------------------
# Postgres reads
# ---------------------------------------------------------------------------

SELECT_SESSIONS_SQL: Final[str] = """
SELECT id::text            AS session_id,
       user_id::text       AS user_id,
       exercise,
       performed_at,
       form_score_pct,
       peak_weight_kg,
       rep_count,
       target_reps,
       video_url,
       updated_at
FROM public.lift_sessions
WHERE updated_at >= %(since)s
ORDER BY updated_at ASC
LIMIT %(limit)s
"""

SELECT_REP_METRICS_SQL: Final[str] = """
SELECT session_id::text AS session_id,
       sample_index,
       rep_index,
       timestamp_sec,
       phase,
       spine_angle_deg,
       hip_angle_deg,
       bar_path_offset_m,
       status
FROM public.rep_metrics
WHERE session_id = ANY(%(session_ids)s::uuid[])
ORDER BY session_id, sample_index
"""

SELECT_ERROR_EVENTS_SQL: Final[str] = """
SELECT id::text        AS event_id,
       session_id::text AS session_id,
       timestamp_sec,
       fault_code,
       label,
       spine_angle_deg,
       frame_url,
       ideal_frame_url
FROM public.error_snapshots
WHERE session_id = ANY(%(session_ids)s::uuid[])
ORDER BY session_id, timestamp_sec
"""


def _naive_utc(value: datetime) -> datetime:
    """Convert an aware datetime to naive UTC for Snowflake TIMESTAMP_NTZ columns."""
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _normalise_session(row: Mapping[str, Any]) -> dict[str, Any]:
    """Map a Postgres lift_sessions row onto Snowflake column names."""
    performed_at = _naive_utc(row["performed_at"])
    updated_at = _naive_utc(row["updated_at"])
    return {
        "session_id": str(row["session_id"]),
        "user_id": str(row["user_id"]),
        "exercise_code": str(row["exercise"]),
        "session_date": performed_at.date(),
        "performed_at": performed_at,
        "form_score_pct": float(row["form_score_pct"]),
        "peak_weight_kg": float(row["peak_weight_kg"]),
        "rep_count": int(row["rep_count"]),
        "target_reps": int(row["target_reps"]),
        "video_url": str(row["video_url"] or ""),
        "source_updated_at": updated_at,
    }


def fetch_sessions(pg_conn: Any, since: datetime, limit: int) -> list[dict[str, Any]]:
    """Fetch lift sessions updated at/after ``since`` (oldest first)."""
    with pg_conn.cursor() as cursor:
        cursor.execute(SELECT_SESSIONS_SQL, {"since": since, "limit": limit})
        rows = cursor.fetchall()
    return [_normalise_session(row) for row in rows]


def fetch_rep_metrics(pg_conn: Any, session_ids: Sequence[str]) -> list[dict[str, Any]]:
    """Fetch sampled pose frames for the given session ids."""
    if not session_ids:
        return []
    with pg_conn.cursor() as cursor:
        cursor.execute(SELECT_REP_METRICS_SQL, {"session_ids": list(session_ids)})
        return list(cursor.fetchall())


def fetch_error_events(pg_conn: Any, session_ids: Sequence[str]) -> list[dict[str, Any]]:
    """Fetch auto-paused error snapshots for the given session ids."""
    if not session_ids:
        return []
    with pg_conn.cursor() as cursor:
        cursor.execute(SELECT_ERROR_EVENTS_SQL, {"session_ids": list(session_ids)})
        return list(cursor.fetchall())


# ---------------------------------------------------------------------------
# Snowflake MERGE statements (idempotent upserts)
# ---------------------------------------------------------------------------

MERGE_EXERCISES_SQL: Final[str] = """
MERGE INTO dim_exercises AS target
USING (
    SELECT %(exercise_code)s::VARCHAR AS exercise_code,
           %(display_name)s::VARCHAR  AS display_name,
           %(movement_pattern)s::VARCHAR AS movement_pattern
) AS source
ON target.exercise_code = source.exercise_code
WHEN MATCHED THEN
    UPDATE SET display_name = source.display_name,
               movement_pattern = source.movement_pattern
WHEN NOT MATCHED THEN
    INSERT (exercise_code, display_name, movement_pattern)
    VALUES (source.exercise_code, source.display_name, source.movement_pattern)
"""

MERGE_SESSIONS_SQL: Final[str] = """
MERGE INTO fact_lift_sessions AS target
USING (
    SELECT %(session_id)s::VARCHAR       AS session_id,
           %(user_id)s::VARCHAR          AS user_id,
           e.exercise_key                AS exercise_key,
           %(session_date)s::DATE        AS session_date,
           %(performed_at)s::TIMESTAMP_NTZ AS performed_at,
           %(form_score_pct)s::NUMBER(5, 2) AS form_score_pct,
           %(peak_weight_kg)s::NUMBER(7, 2) AS peak_weight_kg,
           %(rep_count)s::NUMBER(3, 0)   AS rep_count,
           %(target_reps)s::NUMBER(3, 0) AS target_reps,
           %(video_url)s::VARCHAR        AS video_url,
           %(source_updated_at)s::TIMESTAMP_NTZ AS source_updated_at
    FROM dim_exercises e
    WHERE e.exercise_code = %(exercise_code)s
) AS source
ON target.session_id = source.session_id
WHEN MATCHED THEN
    UPDATE SET user_id = source.user_id,
               exercise_key = source.exercise_key,
               session_date = source.session_date,
               performed_at = source.performed_at,
               form_score_pct = source.form_score_pct,
               peak_weight_kg = source.peak_weight_kg,
               rep_count = source.rep_count,
               target_reps = source.target_reps,
               video_url = source.video_url,
               source_updated_at = source.source_updated_at,
               synced_at = CURRENT_TIMESTAMP()
WHEN NOT MATCHED THEN
    INSERT (session_id, user_id, exercise_key, session_date, performed_at, form_score_pct,
            peak_weight_kg, rep_count, target_reps, video_url, source_updated_at)
    VALUES (source.session_id, source.user_id, source.exercise_key, source.session_date,
            source.performed_at, source.form_score_pct, source.peak_weight_kg,
            source.rep_count, source.target_reps, source.video_url, source.source_updated_at)
"""

MERGE_REP_METRICS_SQL: Final[str] = """
MERGE INTO fact_rep_metrics AS target
USING (
    SELECT %(session_id)s::VARCHAR        AS session_id,
           %(sample_index)s::NUMBER(6, 0) AS sample_index,
           %(rep_index)s::NUMBER(3, 0)    AS rep_index,
           %(recorded_at)s::TIMESTAMP_NTZ AS recorded_at,
           %(timestamp_sec)s::NUMBER(8, 3) AS timestamp_sec,
           %(phase)s::VARCHAR             AS phase,
           %(spine_angle_deg)s::NUMBER(6, 2) AS spine_angle_deg,
           %(hip_angle_deg)s::NUMBER(6, 2) AS hip_angle_deg,
           %(bar_path_offset_m)s::NUMBER(8, 4) AS bar_path_offset_m,
           %(status)s::VARCHAR            AS status
) AS source
ON target.session_id = source.session_id
AND target.sample_index = source.sample_index
WHEN MATCHED THEN
    UPDATE SET rep_index = source.rep_index,
               recorded_at = source.recorded_at,
               timestamp_sec = source.timestamp_sec,
               phase = source.phase,
               spine_angle_deg = source.spine_angle_deg,
               hip_angle_deg = source.hip_angle_deg,
               bar_path_offset_m = source.bar_path_offset_m,
               status = source.status,
               synced_at = CURRENT_TIMESTAMP()
WHEN NOT MATCHED THEN
    INSERT (session_id, sample_index, rep_index, recorded_at, timestamp_sec, phase,
            spine_angle_deg, hip_angle_deg, bar_path_offset_m, status)
    VALUES (source.session_id, source.sample_index, source.rep_index, source.recorded_at,
            source.timestamp_sec, source.phase, source.spine_angle_deg,
            source.hip_angle_deg, source.bar_path_offset_m, source.status)
"""

MERGE_ERROR_EVENTS_SQL: Final[str] = """
MERGE INTO fact_error_events AS target
USING (
    SELECT %(event_id)s::VARCHAR          AS event_id,
           s.session_id                   AS session_id,
           s.exercise_key                 AS exercise_key,
           s.user_id                      AS user_id,
           DATEADD('millisecond', %(timestamp_ms)s, s.performed_at) AS occurred_at,
           %(timestamp_sec)s::NUMBER(8, 3) AS timestamp_sec,
           %(fault_code)s::VARCHAR        AS fault_code,
           %(label)s::VARCHAR             AS label,
           %(spine_angle_deg)s::NUMBER(6, 2) AS spine_angle_deg,
           %(frame_url)s::VARCHAR         AS frame_url,
           %(ideal_frame_url)s::VARCHAR   AS ideal_frame_url
    FROM fact_lift_sessions s
    WHERE s.session_id = %(session_id)s
) AS source
ON target.event_id = source.event_id
WHEN MATCHED THEN
    UPDATE SET session_id = source.session_id,
               exercise_key = source.exercise_key,
               user_id = source.user_id,
               occurred_at = source.occurred_at,
               timestamp_sec = source.timestamp_sec,
               fault_code = source.fault_code,
               label = source.label,
               spine_angle_deg = source.spine_angle_deg,
               frame_url = source.frame_url,
               ideal_frame_url = source.ideal_frame_url,
               synced_at = CURRENT_TIMESTAMP()
WHEN NOT MATCHED THEN
    INSERT (event_id, session_id, exercise_key, user_id, occurred_at, timestamp_sec,
            fault_code, label, spine_angle_deg, frame_url, ideal_frame_url)
    VALUES (source.event_id, source.session_id, source.exercise_key, source.user_id,
            source.occurred_at, source.timestamp_sec, source.fault_code, source.label,
            source.spine_angle_deg, source.frame_url, source.ideal_frame_url)
"""


def _execute_batches(cursor: Any, sql: str, rows: Sequence[Mapping[str, Any]], batch_size: int) -> int:
    """Run ``executemany`` in chunks and return the number of rows submitted."""
    written = 0
    for start in range(0, len(rows), batch_size):
        batch = [dict(row) for row in rows[start : start + batch_size]]
        cursor.executemany(sql, batch)
        written += len(batch)
    return written


def merge_exercises(sf_cursor: Any) -> None:
    """Seed / refresh the three tracked lifts in dim_exercises."""
    for code, display_name, movement_pattern in EXERCISE_SEED:
        sf_cursor.execute(
            MERGE_EXERCISES_SQL,
            {
                "exercise_code": code,
                "display_name": display_name,
                "movement_pattern": movement_pattern,
            },
        )


def merge_sessions(sf_cursor: Any, sessions: Sequence[Mapping[str, Any]], batch_size: int) -> int:
    """Upsert lift sessions keyed on session_id."""
    return _execute_batches(sf_cursor, MERGE_SESSIONS_SQL, sessions, batch_size)


def merge_rep_metrics(
    sf_cursor: Any,
    metrics: Sequence[Mapping[str, Any]],
    performed_at_by_session: Mapping[str, datetime],
    batch_size: int,
) -> int:
    """Upsert sampled pose frames keyed on (session_id, sample_index)."""
    rows: list[dict[str, Any]] = []
    for metric in metrics:
        session_id = str(metric["session_id"])
        performed_at = performed_at_by_session.get(session_id)
        if performed_at is None:
            logger.warning("Skipping rep metric for unknown session %s", session_id)
            continue
        timestamp_sec = float(metric["timestamp_sec"])
        rows.append(
            {
                "session_id": session_id,
                "sample_index": int(metric["sample_index"]),
                "rep_index": int(metric["rep_index"]),
                "recorded_at": performed_at + timedelta(seconds=timestamp_sec),
                "timestamp_sec": timestamp_sec,
                "phase": str(metric["phase"]),
                "spine_angle_deg": float(metric["spine_angle_deg"]),
                "hip_angle_deg": float(metric["hip_angle_deg"]),
                "bar_path_offset_m": float(metric["bar_path_offset_m"]),
                "status": str(metric["status"]),
            }
        )
    return _execute_batches(sf_cursor, MERGE_REP_METRICS_SQL, rows, batch_size)


def merge_error_events(
    sf_cursor: Any, events: Sequence[Mapping[str, Any]], batch_size: int
) -> int:
    """Upsert auto-paused error snapshots keyed on event_id."""
    rows = [
        {
            "event_id": str(event["event_id"]),
            "session_id": str(event["session_id"]),
            "timestamp_sec": float(event["timestamp_sec"]),
            "timestamp_ms": int(round(float(event["timestamp_sec"]) * 1000)),
            "fault_code": str(event["fault_code"]),
            "label": str(event["label"]),
            "spine_angle_deg": float(event["spine_angle_deg"]),
            "frame_url": str(event["frame_url"]),
            "ideal_frame_url": str(event["ideal_frame_url"]),
        }
        for event in events
    ]
    return _execute_batches(sf_cursor, MERGE_ERROR_EVENTS_SQL, rows, batch_size)


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------


def sync_once(config: SyncConfig, *, lookback_hours: float, dry_run: bool = False) -> SyncReport:
    """Sync every session updated within the lookback window.

    Idempotent by construction: all Snowflake writes are MERGEs on primary keys.
    """
    since = datetime.now(timezone.utc) - timedelta(hours=lookback_hours)
    logger.info("Syncing sessions updated since %s (dry_run=%s)", since.isoformat(), dry_run)

    pg_conn = connect_postgres(config.postgres_dsn)
    try:
        sessions = fetch_sessions(pg_conn, since, limit=config.batch_size)
        if not sessions:
            logger.info("No sessions to sync.")
            return SyncReport(since=since, dry_run=dry_run)
        session_ids = [session["session_id"] for session in sessions]
        metrics = fetch_rep_metrics(pg_conn, session_ids)
        events = fetch_error_events(pg_conn, session_ids)
    finally:
        pg_conn.close()

    logger.info(
        "Fetched %d sessions, %d rep metrics, %d error events from Postgres",
        len(sessions),
        len(metrics),
        len(events),
    )
    if dry_run:
        return SyncReport(
            since=since,
            sessions=len(sessions),
            rep_metrics=len(metrics),
            error_events=len(events),
            dry_run=True,
        )

    performed_at_by_session = {s["session_id"]: s["performed_at"] for s in sessions}
    sf_conn = connect_snowflake(config)
    try:
        with sf_conn.cursor() as sf_cursor:
            merge_exercises(sf_cursor)
            # Sessions first so child tables satisfy their foreign keys.
            written_sessions = merge_sessions(sf_cursor, sessions, config.batch_size)
            written_metrics = merge_rep_metrics(
                sf_cursor, metrics, performed_at_by_session, config.batch_size
            )
            written_events = merge_error_events(sf_cursor, events, config.batch_size)
        sf_conn.commit()
    except Exception:
        sf_conn.rollback()
        raise
    finally:
        sf_conn.close()

    logger.info(
        "Merged %d sessions, %d rep metrics, %d error events into Snowflake",
        written_sessions,
        written_metrics,
        written_events,
    )
    return SyncReport(
        since=since,
        sessions=written_sessions,
        rep_metrics=written_metrics,
        error_events=written_events,
    )


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Sync LiftGuard AI lift sessions to Snowflake.")
    parser.add_argument(
        "--lookback-hours",
        type=float,
        default=float(os.getenv("SYNC_LOOKBACK_HOURS", "72")),
        help="Re-sync sessions updated within the last N hours (default: 72).",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=None,
        help="Override SYNC_BATCH_SIZE for this run.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Read from Postgres and log row counts without writing to Snowflake.",
    )
    parser.add_argument("--log-level", default="INFO", help="Python logging level (default: INFO).")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entry point. Returns a process exit code."""
    args = _build_parser().parse_args(argv)
    logging.basicConfig(
        level=getattr(logging, str(args.log_level).upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s - %(message)s",
    )
    try:
        config = load_config(batch_size_override=args.batch_size)
        report = sync_once(config, lookback_hours=args.lookback_hours, dry_run=args.dry_run)
    except SyncConfigError as exc:
        logger.error("%s", exc)
        return 2
    except Exception:  # noqa: BLE001 - CLI boundary
        logger.exception("Snowflake sync failed.")
        return 1

    logger.info(
        "Sync %s complete: sessions=%d rep_metrics=%d error_events=%d",
        "dry-run" if report.dry_run else "run",
        report.sessions,
        report.rep_metrics,
        report.error_events,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
