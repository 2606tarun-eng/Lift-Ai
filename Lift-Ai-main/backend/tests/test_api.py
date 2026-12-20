"""Smoke tests for the LiftGuard AI API (demo/mock mode)."""

from __future__ import annotations

import io

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_check() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "LiftGuard AI API"


def test_demo_lumbar_rounding_matches_deadlift_example() -> None:
    response = client.get("/api/v1/analyze/demo/lumbar_rounding")
    assert response.status_code == 200
    body = response.json()
    assert body["exercise"] == "deadlift"
    assert body["peak_weight_kg"] == 120.0
    assert body["form_score_pct"] == 88.0
    assert (body["rep_count"], body["target_reps"]) == (3, 5)
    assert body["errors"][0]["fault_code"] == "lumbar_rounding"
    assert body["errors"][0]["timestamp_sec"] == 3.0
    assert any(
        frame["timestamp_sec"] == 3.0 and frame["status"] == "error" for frame in body["frames"]
    )


def test_demo_good_lift_has_no_errors() -> None:
    response = client.get("/api/v1/analyze/demo/good_lift")
    assert response.status_code == 200
    body = response.json()
    assert body["rep_count"] == 5
    assert body["errors"] == []
    assert body["form_score_pct"] == 96.0


def test_upload_returns_completed_mock_job_when_cv_disabled() -> None:
    files = {"file": ("set.mp4", io.BytesIO(b"\x00\x00\x00\x18ftypmp42" + b"0" * 64), "video/mp4")}
    data = {"exercise": "deadlift", "target_reps": "5", "peak_weight_kg": "120"}
    response = client.post("/api/v1/analyze/upload", files=files, data=data)
    assert response.status_code == 202
    accepted = response.json()
    assert accepted["status"] == "completed"

    job = client.get(f"/api/v1/analyze/{accepted['job_id']}")
    assert job.status_code == 200
    payload = job.json()
    assert payload["status"] == "completed"
    assert payload["result"]["job_id"] == accepted["job_id"]
    assert payload["result"]["rep_count"] == 3
    assert payload["result"]["errors"][0]["fault_code"] == "lumbar_rounding"


def test_upload_rejects_unsupported_extension() -> None:
    files = {"file": ("notes.txt", io.BytesIO(b"not a video"), "text/plain")}
    response = client.post("/api/v1/analyze/upload", files=files, data={"exercise": "deadlift"})
    assert response.status_code == 415


def test_coach_maps_every_fault_code_to_a_drill() -> None:
    response = client.post(
        "/api/v1/coach/recommendations",
        json={
            "exercise": "deadlift",
            "fault_codes": [
                "lumbar_rounding",
                "weak_slack_pull",
                "early_hip_rise",
                "lockout_stall",
                "lumbar_rounding",
            ],
        },
    )
    assert response.status_code == 200
    drills = response.json()["drills"]
    assert [drill["name"] for drill in drills] == [
        "Slack Pull Drills",
        "Back Extensions",
        "Romanian Deadlifts",
        "Rack Pulls",
    ]
    by_name = {drill["name"]: drill["sets_reps"] for drill in drills}
    assert by_name["Romanian Deadlifts"] == "3x8"
    assert by_name["Rack Pulls"] == "4x5"
    assert by_name["Back Extensions"] == "3x12"


def test_coach_returns_no_drills_for_clean_lift() -> None:
    response = client.post(
        "/api/v1/coach/recommendations",
        json={"exercise": "deadlift", "fault_codes": []},
    )
    assert response.status_code == 200
    assert response.json()["drills"] == []


def test_analytics_summary_contract() -> None:
    response = client.get("/api/v1/analytics/summary", params={"exercise": "deadlift"})
    assert response.status_code == 200
    body = response.json()
    assert body["form_score_pct"] == 88.0
    assert body["peak_weight_kg"] == 120.0
    assert [day["day"] for day in body["weekly_days"]] == [
        "Mon",
        "Tue",
        "Wed",
        "Thu",
        "Fri",
        "Sat",
        "Sun",
    ]
    assert len(body["trend_points"]) == 8
    assert body["projected_next_month_kg"] == 120.0 + body["monthly_weight_delta_kg"]
    assert 0 <= body["weekly_consistency_done"] <= body["weekly_consistency_total"]


def test_unknown_job_returns_404() -> None:
    response = client.get("/api/v1/analyze/does-not-exist")
    assert response.status_code == 404


def test_coach_explain_template_fallback_without_api_key() -> None:
    body = {
        "exercise": "deadlift",
        "form_score_pct": 0,
        "rep_count": 1,
        "fault_codes": ["lumbar_rounding"],
        "insights": ["Rep 1: torso pitched to 89 deg."],
    }
    response = client.post("/api/v1/coach/explain", json=body)
    assert response.status_code == 200
    assert response.json()["source"] == "template"
    assert "rounded back" in response.json()["summary"]
