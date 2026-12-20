-- LiftGuard AI - Snowflake projection queries for /api/v1/analytics/summary
--
-- Bind parameters (pyformat, as used by snowflake-connector-python):
--   %(user_id)s        VARCHAR  - Supabase auth user UUID
--   %(exercise_code)s  VARCHAR  - deadlift | back_squat | bench_press
--
-- Each query is standalone and read-only. The week always runs Monday -> Sunday
-- in the session time zone (dates are stored as UTC dates in fact_lift_sessions).

-- ---------------------------------------------------------------------------
-- 1. WEEKLY CONSISTENCY (Mon-Sun activity for the current week)
--    Returns one row per day plus a running "done" count; the API maps these to
--    AnalyticsSummary.weekly_days / weekly_consistency_done. The planned-session
--    denominator (weekly_consistency_total) comes from profiles.weekly_session_target.
-- ---------------------------------------------------------------------------
WITH params AS (
    SELECT %(user_id)s::VARCHAR       AS user_id,
           %(exercise_code)s::VARCHAR AS exercise_code,
           DATEADD('day', 1 - DAYOFWEEKISO(CURRENT_DATE()), CURRENT_DATE())::DATE AS week_start
),
week_offsets AS (
    SELECT column1::NUMBER AS day_offset, column2::VARCHAR AS day_name
    FROM VALUES (0, 'Mon'), (1, 'Tue'), (2, 'Wed'), (3, 'Thu'), (4, 'Fri'), (5, 'Sat'), (6, 'Sun')
),
days AS (
    SELECT p.user_id, p.exercise_code, w.day_name, w.day_offset,
           DATEADD('day', w.day_offset, p.week_start)::DATE AS activity_date
    FROM params p
    CROSS JOIN week_offsets w
),
daily AS (
    SELECT d.day_name,
           d.day_offset,
           d.activity_date,
           COUNT(s.session_id)                    AS sessions_done,
           ROUND(AVG(s.form_score_pct), 1)        AS avg_form_score_pct,
           MAX(s.peak_weight_kg)                  AS peak_weight_kg
    FROM days d
    LEFT JOIN dim_exercises e
           ON e.exercise_code = d.exercise_code
    LEFT JOIN fact_lift_sessions s
           ON s.user_id = d.user_id
          AND s.exercise_key = e.exercise_key
          AND s.session_date = d.activity_date
    GROUP BY d.day_name, d.day_offset, d.activity_date
)
SELECT day_name,
       activity_date,
       IFF(sessions_done > 0, TRUE, FALSE)                       AS is_done,
       sessions_done,
       avg_form_score_pct,
       peak_weight_kg,
       SUM(IFF(sessions_done > 0, 1, 0)) OVER ()                 AS weekly_consistency_done,
       SUM(IFF(sessions_done > 0, 1, 0)) OVER ()                 AS weekly_consistency_total_days
FROM daily
ORDER BY day_offset;

-- ---------------------------------------------------------------------------
-- 2. DUAL TREND: STRENGTH (peak weight kg) vs FORM SCORE (%) over 8 weeks
--    Returns the 8 most recent Monday-based weeks (W1 = oldest ... W8 = current).
--    Weeks without sessions return NULL metrics; chart code should skip or
--    forward-fill them rather than plotting zero.
-- ---------------------------------------------------------------------------
WITH params AS (
    SELECT %(user_id)s::VARCHAR       AS user_id,
           %(exercise_code)s::VARCHAR AS exercise_code,
           DATEADD('day', 1 - DAYOFWEEKISO(CURRENT_DATE()), CURRENT_DATE())::DATE AS current_week_start
),
week_offsets AS (
    SELECT SEQ4() AS weeks_ago FROM TABLE (GENERATOR (ROWCOUNT => 8))
),
week_starts AS (
    SELECT p.user_id,
           p.exercise_code,
           w.weeks_ago,
           DATEADD('week', -w.weeks_ago, p.current_week_start)::DATE AS week_start
    FROM params p
    CROSS JOIN week_offsets w
),
weekly AS (
    SELECT ws.weeks_ago,
           ws.week_start,
           MAX(s.peak_weight_kg)           AS peak_weight_kg,
           ROUND(AVG(s.form_score_pct), 1) AS form_score_pct,
           COUNT(s.session_id)             AS sessions_done
    FROM week_starts ws
    LEFT JOIN dim_exercises e
           ON e.exercise_code = ws.exercise_code
    LEFT JOIN fact_lift_sessions s
           ON s.user_id = ws.user_id
          AND s.exercise_key = e.exercise_key
          AND s.session_date BETWEEN ws.week_start AND DATEADD('day', 6, ws.week_start)
    GROUP BY ws.weeks_ago, ws.week_start
)
SELECT 'W' || (7 - weeks_ago + 1) AS week_label,
       week_start,
       peak_weight_kg,
       form_score_pct,
       sessions_done
FROM weekly
ORDER BY week_start;

-- ---------------------------------------------------------------------------
-- 3. LINEAR MONTHLY WEIGHT PROJECTION
--    Fits an ordinary least-squares line (REGR_SLOPE / REGR_INTERCEPT) through
--    weekly peak weights of the last 8 weeks (x = 0..7, oldest -> newest) and
--    projects 4 weeks ahead (x = 11). Falls back to the latest peak when fewer
--    than two weeks contain data.
--    Maps to AnalyticsSummary.projected_next_month_kg / monthly_weight_delta_kg.
-- ---------------------------------------------------------------------------
WITH params AS (
    SELECT %(user_id)s::VARCHAR       AS user_id,
           %(exercise_code)s::VARCHAR AS exercise_code,
           DATEADD('day', 1 - DAYOFWEEKISO(CURRENT_DATE()), CURRENT_DATE())::DATE AS current_week_start
),
week_offsets AS (
    SELECT SEQ4() AS weeks_ago FROM TABLE (GENERATOR (ROWCOUNT => 8))
),
week_starts AS (
    SELECT p.user_id,
           p.exercise_code,
           w.weeks_ago,
           DATEADD('week', -w.weeks_ago, p.current_week_start)::DATE AS week_start
    FROM params p
    CROSS JOIN week_offsets w
),
weekly AS (
    SELECT (7 - ws.weeks_ago)::FLOAT AS week_index,   -- 0 = oldest week, 7 = current week
           MAX(s.peak_weight_kg)      AS peak_weight_kg
    FROM week_starts ws
    LEFT JOIN dim_exercises e
           ON e.exercise_code = ws.exercise_code
    LEFT JOIN fact_lift_sessions s
           ON s.user_id = ws.user_id
          AND s.exercise_key = e.exercise_key
          AND s.session_date BETWEEN ws.week_start AND DATEADD('day', 6, ws.week_start)
    GROUP BY ws.weeks_ago
),
fitted AS (
    SELECT REGR_INTERCEPT(peak_weight_kg, week_index) AS intercept,
           REGR_SLOPE(peak_weight_kg, week_index)     AS slope,
           COUNT(peak_weight_kg)                      AS weeks_with_data
    FROM weekly
    WHERE peak_weight_kg IS NOT NULL
),
latest AS (
    SELECT MAX(peak_weight_kg) AS latest_peak_weight_kg,
           MAX(IFF(week_index = 7, peak_weight_kg, NULL)) AS current_week_peak_weight_kg
    FROM weekly
)
SELECT l.latest_peak_weight_kg,
       l.current_week_peak_weight_kg,
       ROUND(COALESCE(f.slope, 0), 3)                                              AS weekly_slope_kg,
       ROUND(COALESCE(f.slope, 0) * 4, 2)                                          AS monthly_weight_delta_kg,
       ROUND(COALESCE(f.intercept, l.latest_peak_weight_kg)
             + COALESCE(f.slope, 0) * 11, 1)                                       AS projected_next_month_kg,
       f.weeks_with_data
FROM latest l
CROSS JOIN fitted f;

-- ---------------------------------------------------------------------------
-- 4. FORM SCORE DELTA (current 4 weeks vs previous 4 weeks)
--    Feeds AnalyticsSummary.form_score_pct / form_score_delta_pct.
-- ---------------------------------------------------------------------------
WITH params AS (
    SELECT %(user_id)s::VARCHAR       AS user_id,
           %(exercise_code)s::VARCHAR AS exercise_code,
           DATEADD('day', 1 - DAYOFWEEKISO(CURRENT_DATE()), CURRENT_DATE())::DATE AS current_week_start
),
scoped AS (
    SELECT s.form_score_pct,
           s.session_date,
           p.current_week_start
    FROM params p
    JOIN dim_exercises e ON e.exercise_code = p.exercise_code
    JOIN fact_lift_sessions s
      ON s.user_id = p.user_id
     AND s.exercise_key = e.exercise_key
    WHERE s.session_date > DATEADD('week', -8, p.current_week_start)
)
SELECT ROUND(AVG(IFF(session_date >= DATEADD('week', -4, current_week_start), form_score_pct, NULL)), 1) AS form_score_pct,
       ROUND(
           AVG(IFF(session_date >= DATEADD('week', -4, current_week_start), form_score_pct, NULL))
           - AVG(IFF(session_date <  DATEADD('week', -4, current_week_start), form_score_pct, NULL)),
           1
       ) AS form_score_delta_pct
FROM scoped;
