"""Run from ai-service/: python -m pytest"""
import json
from datetime import date

import pytest
from fastapi.testclient import TestClient

import config
from chatbot import fallback, llm
from main import app
from prediction import predictor
from recommendations import engine

PEOPLE = ["Rahul Sharma", "Priya Desai", "Sneha Kulkarni"]
TODAY = "2026-12-19"


def project(**changes):
    return {"project_id": 1, "project_name": "Demo", "today": TODAY, "end_date": "2027-01-18", "total_tasks": 16, "pending_tasks": 8, "remaining_hours": 120,
            "avg_task_days": 5, "team_size": 5, "availability": 1, "previous_delay_days": 2, "elapsed_share": 0.5, "progress": 0.5, "overdue_share": 0,
            "blocked_share": 0, "unassigned_share": 0, "budget_used": 0.45, "overloaded_share": 0, "high_risks": 0, **changes}


def task(**changes):
    return {"task_id": 1, "task_title": "Build API", "project_name": "Demo", "status": "Pending", "priority": "Medium", "remaining_hours": 10,
            "days_until_due": 10, "has_due_date": True, "open_dependencies": 0, "unlocks": 0, "assignee_load": 0.5, "assignee_late_rate": 0.2,
            "is_unassigned": False, "assignees": ["Rahul Sharma"], **changes}


def person(user_id=1, **changes):
    return {"user_id": user_id, "full_name": PEOPLE[user_id - 1], "job_title": "Developer", "skills": "Node.js, MySQL", "experience_years": 4,
            "availability_status": "Available", "load_percent": 40, "capacity_hours": 80, "hours_due": 32, "on_time_rate": 0.8, "estimate_ratio": 1.0, **changes}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(config, "INTERNAL_API_KEY", "test-key")
    monkeypatch.setattr(config, "GROQ_API_KEY", "")
    with TestClient(app, headers={"X-Internal-Key": "test-key"}) as test_client:
        yield test_client


def test_service_key_is_required(client):
    assert client.get("/health", headers={"X-Internal-Key": "wrong"}).status_code == 401
    assert client.get("/health").status_code == 200
    assert client.get("/ping", headers={"X-Internal-Key": ""}).json() == {"status": "ok"}


def test_models_beat_their_baselines():
    report = predictor.bundle()["report"]
    assert report["deadline"]["mean_absolute_error_days"] < report["deadline"]["baseline_error_days"] / 2
    assert report["risk"]["accuracy"] > report["risk"]["baseline_accuracy"] + 0.15
    # Few tasks are late, so accuracy alone says little. ROC AUC is 0.5 for guessing.
    assert report["task_delay"]["roc_auc"] > 0.85
    assert report["task_delay"]["accuracy"] > report["task_delay"]["baseline_accuracy"]
    assert 0.72 < report["deadline"]["range_coverage"] < 0.88


def test_more_work_means_a_later_finish():
    small, large = (predictor.predict_deadline(project(pending_tasks=n, remaining_hours=n * 15)) for n in (3, 30))
    assert small["remaining_days"] < large["remaining_days"]
    assert large["earliest_finish"] <= large["predicted_finish"] <= large["latest_finish"]
    assert predictor.predict_deadline(project(pending_tasks=0))["predicted_finish"] == TODAY


def test_risk_rises_with_problems_and_is_explained():
    calm = predictor.predict_risk(project())
    bad = predictor.predict_risk(project(elapsed_share=0.95, progress=0.3, overdue_share=0.6, blocked_share=0.4, budget_used=0.95, high_risks=2))
    assert calm["level"] == "Low" and bad["level"] == "High"
    assert any("overdue" in f["text"] for f in bad["factors"])
    assert sum(bad["probabilities"].values()) == pytest.approx(1, abs=0.02)


def test_task_delay():
    late, tight, easy = predictor.predict_task_delay([task(days_until_due=-1), task(days_until_due=1, remaining_hours=40), task(days_until_due=30, remaining_hours=4)])
    assert late == 1 and tight > 0.7 and easy < 0.2


def test_assignee_recommendation_prefers_skill_and_free_time():
    ranked = engine.recommend_assignees({"required_skills": "Node.js, MySQL", "estimated_hours": 10}, [
        person(1, load_percent=140), person(2), person(3, skills="Figma")])
    assert ranked[0]["full_name"] == "Priya Desai"
    assert not engine.recommend_assignees({"estimated_hours": 1}, [person(availability_status="On Leave")])


def test_job_title_counts_when_no_skills_are_listed():
    ranked = engine.recommend_assignees({"task_title": "Backend development"}, [
        person(1, job_title="UI/UX Designer", skills="Figma", load_percent=0), person(2, job_title="Backend Developer", load_percent=60)])
    assert ranked[0]["full_name"] == "Priya Desai"


def test_blocked_work_ranks_below_ready_work():
    ranked = engine.rank_tasks([task(task_id=1, days_until_due=1, open_dependencies=1), task(task_id=2, days_until_due=3)])
    assert [t["task_id"] for t in ranked] == [2, 1]


def test_deadline_skips_weekends_and_warns():
    result = engine.recommend_deadline("2026-12-18", 12, "High", [], "2026-12-20")  # A Friday
    assert date.fromisoformat(result["due_date"]).weekday() < 5 and result["warning"]


def test_resources_move_work_from_busy_people():
    waiting = {"task_id": 9, "task_title": "Build API", "required_skills": "Node.js", "estimated_hours": 20, "days_until_due": 5, "assignee_ids": [1]}
    moves = engine.optimise_resources([waiting], [person(1, load_percent=150), person(2, load_percent=10)])
    assert moves[0]["to"]["full_name"] == "Priya Desai" and moves[0]["from"] == ["Rahul Sharma"]
    assert not engine.optimise_resources([{**waiting, "required_skills": "Rust"}], [person(2)])


def test_productivity_needs_enough_people():
    people = [{"user_id": i, "full_name": str(i), "completed_tasks": c, "on_time_rate": o, "estimate_ratio": e, "avg_days_late": d}
              for i, (c, o, e, d) in enumerate([(9, 1, 1, 0), (8, 0.9, 1, 0), (2, 0.1, 1.6, 6), (3, 0.2, 1.5, 5)])]
    groups = predictor.analyse_productivity(people)["groups"]
    assert [len(g["people"]) for g in groups] == [2, 2]
    assert predictor.analyse_productivity(people[:3])["groups"] == []


def test_workload_projection():
    base = {"full_name": "A", "job_title": None, "weekly_capacity_hours": 40, "estimate_ratio": 1.0}
    result = predictor.predict_workload([
        {**base, "user_id": 1, "availability_status": "Available", "tasks": [{"hours": 60, "days_until_due": 3}]},
        {**base, "user_id": 2, "availability_status": "On Leave", "tasks": [{"hours": 5, "days_until_due": 3}]}])
    assert result[0]["weeks"][0] == 60 and {p["level"] for p in result} == {"Overloaded"}


@pytest.mark.parametrize("text, expected", [
    ("Create a backend development task, assign it to Rahul, set high priority and complete it by 25 December.",
     ("Backend development", "Rahul Sharma", "High", "2026-12-25")),
    ("Add a task to fix the login page for Sneha by next Friday, 6 hours", ("Fix the login page", "Sneha Kulkarni", "Medium", "2026-12-25")),
    ("Create task: Update the privacy policy, assign to Priya Desai, due 2027-01-10, urgent", ("Update the privacy policy", "Priya Desai", "Critical", "2027-01-10")),
    ("Design high contrast theme", ("Design high contrast theme", None, "Medium", None)),
    ("Prepare January report by 5 January", ("Prepare January report", None, "Medium", "2027-01-05")),
])
def test_sentence_parser(text, expected):
    found = fallback.parse_task(text, PEOPLE, [], TODAY)
    assert (found["task_title"], found["assignee_name"], found["priority"], found["due_date"]) == expected


def test_unknown_person_is_reported():
    assert "Zoya" in fallback.parse_task("Test checkout and assign it to Zoya", PEOPLE, [], TODAY)["warnings"][0]


def test_meeting_rules():
    result = fallback.summarise_meeting("We met.\nDecision: keep the scope.\nAction: Rahul Sharma to fix slots by Tuesday.", PEOPLE, TODAY)
    assert result["decisions"] == ["Keep the scope."]
    assert result["action_items"] == [{"task": "Rahul Sharma to fix slots by Tuesday.", "owner": "Rahul Sharma", "due_date": "2026-12-22"}]


def test_model_answers_are_checked(monkeypatch):
    """A language model can return names, dates and priorities that do not exist."""
    monkeypatch.setattr(llm, "complete", lambda *a, **k: json.dumps({
        "task_title": "Fix slots", "assignee_name": "Invented Person", "priority": "Extreme", "due_date": "31 Feb", "estimated_hours": -4, "project_name": "Nope"}))
    found = llm.parse_task("Fix slots", PEOPLE, ["Demo"], TODAY)
    assert found["source"] == "groq"
    assert (found["assignee_name"], found["priority"], found["due_date"], found["estimated_hours"], found["project_name"]) == (None, "Medium", None, 0, None)


def test_chat_works_without_groq(client):
    context = {"today": TODAY, "user": "Rahul Sharma", "role": "Employee", "projects": [{"name": "Demo", "status": "Active", "progress_percent": 40, "overdue_tasks": 1, "end": "2027-01-18"}],
               "open_tasks": [{"title": "Build API", "project": "Demo", "due": "2026-12-01", "overdue": True, "blocked": False, "assigned_to": ["Rahul Sharma"]}]}
    reply = client.post("/llm/chat", json={"messages": [{"role": "user", "content": "Which tasks are overdue?"}], "context": context}).json()
    assert reply["source"] == "rules" and "Build API" in reply["answer"]


WIKI = [{"page_id": 1, "title": "Booking rules", "body": "## Opening hours\nFrom 9:00 to 18:00.\n## Cancellation\nPatients can cancel up to 4 hours before."},
        {"page_id": 2, "title": "Release", "body": "Run the regression tests, then tell the clinic."}]


def test_wiki_questions_find_the_right_part(monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", "")
    found = llm.ask_documents("How late can a patient cancel an appointment?", WIKI)
    assert "4 hours" in found["answer"] and found["pages"] == [{"page_id": 1, "title": "Booking rules"}]
    assert llm.ask_documents("zzz qqq", WIKI)["pages"] == []


def test_wiki_answers_name_only_real_pages(monkeypatch):
    monkeypatch.setattr(llm, "complete", lambda *a, **k: json.dumps({"answer": "Four hours.", "pages": [1, 99]}))
    assert llm.ask_documents("When can patients cancel?", WIKI)["pages"] == [{"page_id": 1, "title": "Booking rules"}]


def test_breakdown_skips_existing_subtasks(monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", "")
    assert "Run the tests" not in llm.break_down("Regression test suite", "", "", ["run the tests"])["subtasks"]


def test_sprint_respects_hours_and_order():
    def item(task_id, **changes):
        return {**task(task_id=task_id, task_title=str(task_id), remaining_hours=10), "assignee_ids": [1], "depends_on": [], **changes}
    people = [{"user_id": 1, "full_name": "A", "hours": 20}, {"user_id": 2, "full_name": "B", "hours": 5}]
    plan = engine.plan_sprint([item(1, priority="Low", days_until_due=30), item(2, priority="Critical", days_until_due=1, depends_on=[1], open_dependencies=1), item(3, priority="Low", days_until_due=40)], people)
    assert [t["task_id"] for t in plan["tasks"]] == [1, 2] and plan["hours"] == 20
    assert plan["skipped"][0]["task_id"] == 3


def test_what_if():
    late = project(pending_tasks=30, remaining_hours=450, total_tasks=60, team_size=3, end_date="2027-01-10")
    result = predictor.what_if(late, 4, 10, None)
    assert result["changed"]["deadline"]["remaining_days"] < result["now"]["deadline"]["remaining_days"]
    assert predictor.what_if(late, 0, 0, None)["now"] == predictor.what_if(late, 0, 0, None)["changed"]
    assert predictor.what_if(late, 0, 99, None)["changed"]["deadline"]["remaining_days"] == 0
