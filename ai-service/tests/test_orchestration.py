import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ORCHESTRATION_API_KEY", "test-orchestration-key")
    monkeypatch.setenv("ORCHESTRATION_DB_PATH", str(tmp_path / "orchestration.sqlite3"))
    return TestClient(app)


HEADERS = {"X-Orchestration-Key": "test-orchestration-key"}


def create(client):
    response = client.post("/v1/orchestration/tasks", headers=HEADERS, json={
        "title": "Add portfolio export", "description": "Implement CSV export for the portfolio page.",
        "acceptance_criteria": ["CSV downloads", "Unauthorized users cannot export"],
        "created_by": "owner@example.test",
    })
    assert response.status_code == 201
    return response.json()["id"]


def action(client, task_id, name, actor, evidence=None):
    return client.post(f"/v1/orchestration/tasks/{task_id}/actions", headers=HEADERS, json={
        "action": name, "actor_id": actor, "message": f"{name} completed with evidence",
        "evidence": evidence or {},
    })


def test_requires_internal_api_key(client):
    assert client.get("/v1/orchestration/tasks").status_code == 401


def test_task_lifecycle_requires_playwright_postman_review_and_manager_verification(client):
    task_id = create(client)
    assert action(client, task_id, "start_implementation", "sub-manager").status_code == 200
    assert action(client, task_id, "submit_implementation", "implementation-staff", {"commit": "abc123"}).status_code == 200

    missing_test_evidence = action(client, task_id, "record_tests", "testing-staff", {"passed": True})
    assert missing_test_evidence.status_code == 422

    tests = action(client, task_id, "record_tests", "testing-staff", {
        "passed": True,
        "playwright": {"result": "passed", "report": "playwright-report/index.html"},
        "postman": {"result": "passed", "collection": "postman/AI_HUB.postman_collection.json"},
    })
    assert tests.status_code == 200
    assert tests.json()["status"] == "REVIEWING"

    review = action(client, task_id, "submit_review", "review-staff", {"approved": True, "findings": []})
    assert review.status_code == 200
    assert review.json()["status"] == "VERIFYING"

    denied = action(client, task_id, "verify_complete", "implementation-staff", {
        "tests_passed": True, "review_approved": True, "verification_summary": "verified"
    })
    assert denied.status_code == 403

    done = action(client, task_id, "verify_complete", "main-manager", {
        "tests_passed": True, "review_approved": True, "verification_summary": "Independent evidence check passed."
    })
    assert done.status_code == 200
    assert done.json()["status"] == "COMPLETED"
    assert len(done.json()["events"]) >= 6


def test_failed_tests_force_fix_and_retest_loop(client):
    task_id = create(client)
    action(client, task_id, "start_implementation", "sub-manager")
    action(client, task_id, "submit_implementation", "implementation-staff", {"changed_files": ["app/example.tsx"]})
    failed = action(client, task_id, "record_tests", "testing-staff", {
        "passed": False, "playwright": {"result": "failed"}, "postman": {"result": "passed"}
    })
    assert failed.status_code == 200
    assert failed.json()["status"] == "REVIEWING"
    feedback = action(client, task_id, "request_changes", "feedback-staff", {"defects": ["Playwright submit flow failed"]})
    assert feedback.status_code == 200
    assert feedback.json()["status"] == "FIXING"
    assert action(client, task_id, "submit_fix", "fix-staff", {"changes": ["Fixed broken form submit"]}).status_code == 200
    assert action(client, task_id, "record_tests", "testing-staff", {
        "passed": True, "playwright": {"result": "passed"}, "postman": {"result": "passed"}
    }).status_code == 200


def test_implementer_cannot_submit_independent_review(client):
    task_id = create(client)
    action(client, task_id, "start_implementation", "sub-manager")
    action(client, task_id, "submit_implementation", "implementation-staff", {"commit": "abc"})
    action(client, task_id, "record_tests", "testing-staff", {
        "passed": True, "playwright": {"result": "passed"}, "postman": {"result": "passed"}
    })
    denied = action(client, task_id, "submit_review", "implementation-staff", {"approved": True})
    assert denied.status_code == 403
