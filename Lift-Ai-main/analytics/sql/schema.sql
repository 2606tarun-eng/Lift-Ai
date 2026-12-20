-- LiftGuard AI - Snowflake schema (analytics warehouse)
-- Mirrors the Supabase/Postgres OLTP tables in backend/app/db/migrations/001_init.sql.
-- Run with: snowsql -f analytics/sql/schema.sql
-- Safe to re-run: every object is created IF NOT EXISTS and the dimension seed is a MERGE.

CREATE DATABASE IF NOT EXISTS LIFTGUARD;
CREATE SCHEMA IF NOT EXISTS LIFTGUARD.ANALYTICS;
USE SCHEMA LIFTGUARD.ANALYTICS;

-- ---------------------------------------------------------------------------
-- dim_exercises: one row per tracked barbell lift
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dim_exercises (
    exercise_key      NUMBER AUTOINCREMENT START 1 INCREMENT 1,
    exercise_code     VARCHAR(32)   NOT NULL,   -- deadlift | back_squat | bench_press
    display_name      VARCHAR(64)   NOT NULL,
    movement_pattern  VARCHAR(64)   NOT NULL,
    is_active         BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMP_NTZ NOT NULL DEFAULT CURRENT_TIMESTAMP(),
    CONSTRAINT pk_dim_exercises PRIMARY KEY (exercise_key),
    CONSTRAINT uq_dim_exercises_code UNIQUE (exercise_code)
);

-- ---------------------------------------------------------------------------
-- fact_lift_sessions: grain = one analysed set (lift_sessions row)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fact_lift_sessions (
    session_id        VARCHAR(64)   NOT NULL,   -- lift_sessions.id (UUID) from Supabase
    user_id           VARCHAR(64)   NOT NULL,
    exercise_key      NUMBER        NOT NULL,
    session_date      DATE          NOT NULL,
    performed_at      TIMESTAMP_NTZ NOT NULL,   -- UTC
    form_score_pct    NUMBER(5, 2)  NOT NULL,
    peak_weight_kg    NUMBER(7, 2)  NOT NULL,
    rep_count         NUMBER(3, 0)  NOT NULL,
    target_reps       NUMBER(3, 0)  NOT NULL,
    video_url         VARCHAR(1024),
    source_updated_at TIMESTAMP_NTZ NOT NULL,   -- lift_sessions.updated_at (UTC)
    synced_at         TIMESTAMP_NTZ NOT NULL DEFAULT CURRENT_TIMESTAMP(),
    CONSTRAINT pk_fact_lift_sessions PRIMARY KEY (session_id),
    CONSTRAINT fk_lift_sessions_exercise FOREIGN KEY (exercise_key) REFERENCES dim_exercises (exercise_key)
)
CLUSTER BY (user_id, exercise_key, session_date);

-- ---------------------------------------------------------------------------
-- fact_rep_metrics: grain = one sampled pose frame (rep_metrics row)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fact_rep_metrics (
    session_id         VARCHAR(64)   NOT NULL,
    sample_index       NUMBER(6, 0)  NOT NULL,
    rep_index          NUMBER(3, 0)  NOT NULL,
    recorded_at        TIMESTAMP_NTZ NOT NULL,  -- performed_at + timestamp_sec (UTC)
    timestamp_sec      NUMBER(8, 3)  NOT NULL,
    phase              VARCHAR(16)   NOT NULL,  -- setup | slack_pull | drive | lockout
    spine_angle_deg    NUMBER(6, 2)  NOT NULL,
    hip_angle_deg      NUMBER(6, 2)  NOT NULL,
    bar_path_offset_m  NUMBER(8, 4)  NOT NULL,
    status             VARCHAR(8)    NOT NULL,  -- good | warning | error
    synced_at          TIMESTAMP_NTZ NOT NULL DEFAULT CURRENT_TIMESTAMP(),
    CONSTRAINT pk_fact_rep_metrics PRIMARY KEY (session_id, sample_index),
    CONSTRAINT fk_rep_metrics_session FOREIGN KEY (session_id) REFERENCES fact_lift_sessions (session_id)
);

-- ---------------------------------------------------------------------------
-- fact_error_events: grain = one auto-paused fault (error_snapshots row)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fact_error_events (
    event_id         VARCHAR(64)   NOT NULL,   -- error_snapshots.id (UUID) from Supabase
    session_id       VARCHAR(64)   NOT NULL,
    exercise_key     NUMBER        NOT NULL,
    user_id          VARCHAR(64)   NOT NULL,
    occurred_at      TIMESTAMP_NTZ NOT NULL,   -- performed_at + timestamp_sec (UTC)
    timestamp_sec    NUMBER(8, 3)  NOT NULL,
    fault_code       VARCHAR(32)   NOT NULL,   -- lumbar_rounding | weak_slack_pull | early_hip_rise | lockout_stall
    label            VARCHAR(64)   NOT NULL,
    spine_angle_deg  NUMBER(6, 2)  NOT NULL,
    frame_url        VARCHAR(1024) NOT NULL,
    ideal_frame_url  VARCHAR(1024) NOT NULL,
    synced_at        TIMESTAMP_NTZ NOT NULL DEFAULT CURRENT_TIMESTAMP(),
    CONSTRAINT pk_fact_error_events PRIMARY KEY (event_id),
    CONSTRAINT fk_error_events_session FOREIGN KEY (session_id) REFERENCES fact_lift_sessions (session_id),
    CONSTRAINT fk_error_events_exercise FOREIGN KEY (exercise_key) REFERENCES dim_exercises (exercise_key)
)
CLUSTER BY (user_id, occurred_at);

-- ---------------------------------------------------------------------------
-- Seed dim_exercises (idempotent)
-- ---------------------------------------------------------------------------
MERGE INTO dim_exercises AS target
USING (
    SELECT 'deadlift'    AS exercise_code, 'Deadlift'    AS display_name, 'hip_hinge'           AS movement_pattern
    UNION ALL
    SELECT 'back_squat',  'Back Squat',  'knee_dominant_squat'
    UNION ALL
    SELECT 'bench_press', 'Bench Press', 'horizontal_press'
) AS source
ON target.exercise_code = source.exercise_code
WHEN MATCHED THEN
    UPDATE SET display_name = source.display_name,
               movement_pattern = source.movement_pattern
WHEN NOT MATCHED THEN
    INSERT (exercise_code, display_name, movement_pattern)
    VALUES (source.exercise_code, source.display_name, source.movement_pattern);
