"""Auditable task workflow for the AI_HUB manager and specialist-agent roles.

This module records assignments and evidence. It deliberately does not pretend that
LLM workers have executed code: each stage must submit its own result/evidence.
"""
from __future__ import annotations

import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/v1/orchestration", tags=["orchestration"])

AGENTS = [
    {"id": "main-manager", "name": "Main AI Manager", "role": "manager", "responsibility": "Owns the task, delegates, independently verifies and reports to the user."},
    {"id": "sub-manager", "name": "Sub-Manager", "role": "sub_manager", "responsibility": "Breaks work into assignments and coordinates specialist staff."},
    {"id": "implementation-staff", "name": "Implementation Staff", "role": "implementation", "responsibility": "Implements code and records changed files and commit evidence."},
    {"id": "testing-staff", "name": "Testing Staff", "role": "testing", "responsibility": "Runs Playwright UI/E2E checks and Postman API checks; records actual results."},
    {"id": "review-staff", "name": "Review Staff", "role": "review", "responsibility": "Independently reviews requirements, code quality, security and test evidence."},
    {"id": "feedback-staff", "name": "Feedback Staff", "role": "feedback", "responsibility": "Turns failed tests and review findings into actionable defect reports."},
    {"id": "fix-staff", "name": "Fix Staff", "role": "fix", "responsibility": "Fixes reported defects and returns work for another test/review cycle."},
]

STAGES = {
    "PLANNED": "Sub-Manager planning",
    "IMPLEMENTING": "Implementation",
    "TESTING": "Playwright + Postman testing",
    "REVIEWING": "Independent review",
    "FIXING": "Feedback and fixes",
    "VERIFYING": "Main Manager verification",
    "COMPLETED": "Verified complete",
    "BLOCKED": "Blocked",
}


def _db_path() -> Path:
    path = Path(os.getenv("ORCHESTRATION_DB_PATH", "/srv/data/orchestration.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


@contextmanager
def _connect():
    conn = sqlite3.connect(_db_path(), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS orchestration_tasks (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
      acceptance_criteria TEXT NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, retry_count INTEGER NOT NULL DEFAULT 0,
      final_report TEXT
    );
    CREATE TABLE IF NOT EXISTS orchestration_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL,
      actor_id TEXT NOT NULL, event_type TEXT NOT NULL, from_status TEXT,
      to_status TEXT, message TEXT NOT NULL, evidence TEXT NOT NULL,
      created_at TEXT NOT NULL, FOREIGN KEY(task_id) REFERENCES orchestration_tasks(id)
    );
    """)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _authorize(key: str | None) -> None:
    expected = os.getenv("ORCHESTRATION_API_KEY", "")
    if not expected:
        raise HTTPException(status_code=503, detail="Orchestration API is not configured. Set ORCHESTRATION_API_KEY.")
    import secrets
    if not key or not secrets.compare_digest(key, expected):
        raise HTTPException(status_code=401, detail="Unauthorized orchestration request.")


def _event(conn, task_id: str, actor: str, event_type: str, old: str | None, new: str | None, message: str, evidence: dict | None = None):
    conn.execute(
        "INSERT INTO orchestration_events(task_id,actor_id,event_type,from_status,to_status,message,evidence,created_at) VALUES(?,?,?,?,?,?,?,?)",
        (task_id, actor, event_type, old, new, message[:4000], json.dumps(evidence or {}, ensure_ascii=False), _now()),
    )


def _task(conn, task_id: str):
    row = conn.execute("SELECT * FROM orchestration_tasks WHERE id=?", (task_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Task not found.")
    return row


def _serialize_task(conn, row):
    events = conn.execute("SELECT * FROM orchestration_events WHERE task_id=? ORDER BY id", (row["id"],)).fetchall()
    return {
        "id": row["id"], "title": row["title"], "description": row["description"],
        "acceptance_criteria": json.loads(row["acceptance_criteria"]),
        "status": row["status"], "stage": STAGES.get(row["status"], row["status"]),
        "created_by": row["created_by"], "created_at": row["created_at"],
        "updated_at": row["updated_at"], "retry_count": row["retry_count"],
        "final_report": row["final_report"],
        "events": [{
            "id": e["id"], "actor_id": e["actor_id"], "event_type": e["event_type"],
            "from_status": e["from_status"], "to_status": e["to_status"],
            "message": e["message"], "evidence": json.loads(e["evidence"]),
            "created_at": e["created_at"],
        } for e in events],
    }


class CreateTask(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(min_length=5, max_length=8000)
    acceptance_criteria: list[str] = Field(min_length=1, max_length=30)
    created_by: str = Field(min_length=1, max_length=200)


class TaskAction(BaseModel):
    action: Literal["start_implementation", "submit_implementation", "record_tests", "submit_review", "request_changes", "submit_fix", "verify_complete", "block"]
    actor_id: str = Field(min_length=1, max_length=80)
    message: str = Field(min_length=3, max_length=4000)
    evidence: dict = Field(default_factory=dict)


@router.get("/agents")
def list_agents(x_orchestration_key: str | None = Header(default=None)):
    _authorize(x_orchestration_key)
    return {"agents": AGENTS}


@router.get("/tasks")
def list_tasks(limit: int = 50, x_orchestration_key: str | None = Header(default=None)):
    _authorize(x_orchestration_key)
    if limit < 1 or limit > 200:
        raise HTTPException(status_code=422, detail="limit must be between 1 and 200.")
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM orchestration_tasks ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
        return {"tasks": [_serialize_task(conn, row) for row in rows]}


@router.post("/tasks", status_code=201)
def create_task(body: CreateTask, x_orchestration_key: str | None = Header(default=None)):
    _authorize(x_orchestration_key)
    task_id, now = str(uuid.uuid4()), _now()
    with _connect() as conn:
        conn.execute(
            "INSERT INTO orchestration_tasks(id,title,description,acceptance_criteria,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
            (task_id, body.title.strip(), body.description.strip(), json.dumps(body.acceptance_criteria), "PLANNED", body.created_by, now, now),
        )
        _event(conn, task_id, "main-manager", "TASK_ACCEPTED", None, "PLANNED",
               "Main Manager accepted the task and delegated planning to the Sub-Manager.",
               {"assigned_to": "sub-manager", "staff_roles": ["implementation-staff", "testing-staff", "review-staff", "feedback-staff", "fix-staff"]})
        row = _task(conn, task_id)
        return _serialize_task(conn, row)


@router.get("/tasks/{task_id}")
def get_task(task_id: str, x_orchestration_key: str | None = Header(default=None)):
    _authorize(x_orchestration_key)
    with _connect() as conn:
        return _serialize_task(conn, _task(conn, task_id))


@router.post("/tasks/{task_id}/actions")
def advance_task(task_id: str, body: TaskAction, x_orchestration_key: str | None = Header(default=None)):
    _authorize(x_orchestration_key)
    transitions = {
        "start_implementation": ("PLANNED", "IMPLEMENTING", "sub-manager"),
        "submit_implementation": ("IMPLEMENTING", "TESTING", "implementation-staff"),
        "record_tests": ("TESTING", None, "testing-staff"),
        "submit_review": ("REVIEWING", None, "review-staff"),
        "request_changes": ("REVIEWING", "FIXING", "feedback-staff"),
        "submit_fix": ("FIXING", "TESTING", "fix-staff"),
        "verify_complete": ("VERIFYING", "COMPLETED", "main-manager"),
        "block": (None, "BLOCKED", "main-manager"),
    }
    with _connect() as conn:
        row = _task(conn, task_id)
        old, new, expected_actor = transitions[body.action]
        if body.actor_id != expected_actor:
            raise HTTPException(status_code=403, detail=f"This action must be submitted by {expected_actor}.")
        if old and row["status"] != old:
            raise HTTPException(status_code=409, detail=f"Action {body.action} is not valid while task is {row['status']}.")
        evidence = body.evidence
        if body.action == "record_tests":
            passed = evidence.get("passed") is True
            new = "REVIEWING"
            if not evidence.get("playwright") or not evidence.get("postman"):
                raise HTTPException(status_code=422, detail="Record both Playwright and Postman test evidence.")
            if passed and (evidence["playwright"].get("result") != "passed" or evidence["postman"].get("result") != "passed"):
                raise HTTPException(status_code=422, detail="A passing test cycle requires both Playwright and Postman results to be marked passed.")
        elif body.action == "submit_review":
            approved = evidence.get("approved") is True
            new = "VERIFYING" if approved else "REVIEWING"
            if not evidence.get("findings") and not approved:
                raise HTTPException(status_code=422, detail="A rejected review must include actionable findings.")
        elif body.action == "submit_implementation":
            if not evidence.get("commit") and not evidence.get("changed_files"):
                raise HTTPException(status_code=422, detail="Implementation must include a commit SHA or changed file list.")
        elif body.action == "submit_fix":
            if not evidence.get("changes"):
                raise HTTPException(status_code=422, detail="Fix submission must describe the changes made.")
        elif body.action == "verify_complete":
            if evidence.get("tests_passed") is not True or evidence.get("review_approved") is not True or not evidence.get("verification_summary"):
                raise HTTPException(status_code=422, detail="Main Manager requires passing tests, approved independent review and a verification summary.")
        elif body.action == "block":
            if not evidence.get("blocker"):
                raise HTTPException(status_code=422, detail="A blocker reason is required.")
        retry = row["retry_count"] + (1 if body.action == "submit_fix" else 0)
        now = _now()
        conn.execute("UPDATE orchestration_tasks SET status=?,updated_at=?,retry_count=? WHERE id=?",
                     (new, now, retry, task_id))
        if body.action == "start_implementation":
            evidence = {
                **evidence,
                "delegated_by": "sub-manager",
                "assignments": [
                    {"agent": "implementation-staff", "responsibility": "Implement the feature"},
                    {"agent": "testing-staff", "responsibility": "Run Playwright and Postman"},
                    {"agent": "review-staff", "responsibility": "Independent review; cannot self-approve implementation"},
                    {"agent": "feedback-staff", "responsibility": "Write actionable defect feedback"},
                    {"agent": "fix-staff", "responsibility": "Fix defects and return to testing"},
                ],
            }
        if body.action == "verify_complete":
            test_event = conn.execute(
                "SELECT id,evidence FROM orchestration_events WHERE task_id=? AND event_type='RECORD_TESTS' ORDER BY id DESC LIMIT 1",
                (task_id,),
            ).fetchone()
            review_event = conn.execute(
                "SELECT id,evidence FROM orchestration_events WHERE task_id=? AND event_type='SUBMIT_REVIEW' ORDER BY id DESC LIMIT 1",
                (task_id,),
            ).fetchone()
            if not test_event or json.loads(test_event["evidence"]).get("passed") is not True:
                raise HTTPException(status_code=409, detail="No passing Playwright and Postman test record exists for the latest test cycle.")
            if (not review_event or json.loads(review_event["evidence"]).get("approved") is not True
                    or review_event["id"] < test_event["id"]):
                raise HTTPException(status_code=409, detail="An independent approved review after the latest passing test cycle is required.")
        _event(conn, task_id, body.actor_id, body.action.upper(), row["status"], new, body.message, evidence)
        if new == "COMPLETED":
            conn.execute("UPDATE orchestration_tasks SET final_report=? WHERE id=?",
                         (body.message, task_id))
            _event(conn, task_id, "main-manager", "FINAL_REPORT", "VERIFYING", "COMPLETED",
                   "Main Manager independently verified the evidence and issued the final report.", evidence)
        return _serialize_task(conn, _task(conn, task_id))
