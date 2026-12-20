#!/usr/bin/env python3
"""One-shot Snowflake bootstrap for the LiftGuard AI hackathon demo.

Creates the warehouse, database, schema and tables the backend expects, then
smoke-tests Snowflake Cortex AI (SNOWFLAKE.CORTEX.COMPLETE), which powers
POST /api/v1/coach/explain when Snowflake credentials are configured.

Usage (from the Lift-Ai-main/ directory):
    backend/.venv/Scripts/python.exe analytics/jobs/bootstrap_snowflake.py

Reads Snowflake settings from the repo-root .env:
    SNOWFLAKE_ACCOUNT, SNOWFLAKE_USER, SNOWFLAKE_PASSWORD, SNOWFLAKE_ROLE (optional),
    SNOWFLAKE_WAREHOUSE (default LIFT_WH), SNOWFLAKE_DATABASE (default LIFTGUARD),
    SNOWFLAKE_SCHEMA (default ANALYTICS), SNOWFLAKE_CORTEX_MODEL (default mistral-large2)
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

try:  # Optional: load the repo-root .env for local runs (never overrides real env vars).
    from dotenv import load_dotenv

    load_dotenv(REPO_ROOT / ".env")
except Exception:  # pragma: no cover - python-dotenv is optional
    pass


def env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def main() -> int:
    account = env("SNOWFLAKE_ACCOUNT")
    user = env("SNOWFLAKE_USER")
    password = env("SNOWFLAKE_PASSWORD")
    missing = [
        name
        for name, value in (
            ("SNOWFLAKE_ACCOUNT", account),
            ("SNOWFLAKE_USER", user),
            ("SNOWFLAKE_PASSWORD", password),
        )
        if not value
    ]
    if missing:
        print("Missing in .env: " + ", ".join(missing))
        print(f"Add them to {REPO_ROOT / '.env'} and run again.")
        return 2

    warehouse = env("SNOWFLAKE_WAREHOUSE", "LIFT_WH") or "LIFT_WH"
    database = env("SNOWFLAKE_DATABASE", "LIFTGUARD") or "LIFTGUARD"
    schema = env("SNOWFLAKE_SCHEMA", "ANALYTICS") or "ANALYTICS"
    role = env("SNOWFLAKE_ROLE")
    model = env("SNOWFLAKE_CORTEX_MODEL", "mistral-large2") or "mistral-large2"
    for label, value in (
        ("warehouse", warehouse),
        ("database", database),
        ("schema", schema),
        ("model", model),
    ):
        if not re.fullmatch(r"[A-Za-z0-9_.-]+", value):
            print(f"Invalid Snowflake {label}: {value!r}")
            return 2

    from snowflake.connector import connect

    print(f"Connecting to Snowflake account '{account}' as '{user}' ...")
    connection = connect(
        account=account,
        user=user,
        password=password,
        role=role or None,
        application="liftguard_bootstrap",
    )
    try:
        cursor = connection.cursor()
        cursor.execute(
            f"CREATE WAREHOUSE IF NOT EXISTS {warehouse} "
            "WITH WAREHOUSE_SIZE = 'XSMALL' AUTO_SUSPEND = 60 AUTO_RESUME = TRUE "
            "INITIALLY_SUSPENDED = TRUE"
        )
        cursor.execute(f"CREATE DATABASE IF NOT EXISTS {database}")
        cursor.execute(f"CREATE SCHEMA IF NOT EXISTS {database}.{schema}")
        cursor.execute(f"USE WAREHOUSE {warehouse}")
        cursor.execute(f"USE DATABASE {database}")
        cursor.execute(f"USE SCHEMA {schema}")
        print(f"Warehouse '{warehouse}', database '{database}', schema '{schema}' ready.")

        schema_sql = (REPO_ROOT / "analytics" / "sql" / "schema.sql").read_text(encoding="utf-8")
        lines = [line for line in schema_sql.splitlines() if not line.strip().startswith("--")]
        statements = [stmt.strip() for stmt in "\n".join(lines).split(";") if stmt.strip()]
        for statement in statements:
            cursor.execute(statement)
        print(f"Applied analytics/sql/schema.sql ({len(statements)} statements).")

        # Cortex AI smoke test - this is the same function /api/v1/coach/explain calls.
        working_model = None
        for candidate in dict.fromkeys([model, "mistral-large2", "llama3.1-8b"]):
            try:
                cursor.execute(
                    "SELECT SNOWFLAKE.CORTEX.COMPLETE(%s, %s)",
                    (candidate, "Reply with the single word: ready"),
                )
                row = cursor.fetchone()
                reply = str(row[0]).strip() if row and row[0] else ""
                print(f"Cortex AI OK with model '{candidate}': {reply!r}")
                working_model = candidate
                break
            except Exception as exc:  # noqa: BLE001 - try the next model
                print(f"Cortex AI model '{candidate}' failed: {exc}")
        if working_model is None:
            print(
                "Cortex AI call failed for every tried model. "
                "Check that Cortex AI is enabled for this account and region."
            )
        elif working_model != model:
            print(f"Set SNOWFLAKE_CORTEX_MODEL={working_model} in .env (currently {model}).")

        for table in ("dim_exercises", "fact_lift_sessions", "fact_rep_metrics", "fact_error_events"):
            cursor.execute(f"SELECT COUNT(*) FROM {table}")
            print(f"{table}: {cursor.fetchone()[0]} rows")
        cursor.close()
    finally:
        connection.close()
    print("Snowflake bootstrap finished.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
