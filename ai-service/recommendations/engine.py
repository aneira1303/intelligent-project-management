"""Recommendations. Every score is a plain weighted sum, so each one can be explained."""
import math
import re
from datetime import date, timedelta

import numpy as np
from scipy.optimize import linear_sum_assignment

from prediction.predictor import PRIORITY, predict_task_delay

WEIGHTS = {"skills": 0.40, "workload": 0.25, "track_record": 0.15, "experience": 0.10, "availability": 0.10}
AVAILABILITY = {"Available": 1.0, "Busy": 0.5, "Offline": 0.3, "On Leave": 0.0}

GENERAL_JOB_WORDS = {"developer", "engineer", "lead", "leader", "manager", "junior", "senior", "head", "of", "and"}


def skill_set(text: str) -> set[str]:
    return {part.strip().lower() for part in re.split(r"[,;\n]", text or "") if part.strip()}


def skill_match(required: str, title: str, person: dict) -> tuple[float, list[str]]:
    """Share of required skills the person has. Without a list, compares the title with their skills and job."""
    own, needed = skill_set(person["skills"]), skill_set(required)
    if needed:
        found = {n for n in needed if n in own or any(re.search(rf"\b{re.escape(n)}\b", o) for o in own)}
        return len(found) / len(needed), sorted(found)
    words = title.lower()
    job = {w for w in re.findall(r"[a-z/]+", (person["job_title"] or "").lower()) if w not in GENERAL_JOB_WORDS}
    found = {s for s in own | job if re.search(rf"(?<!\w){re.escape(s)}(?!\w)", words)}
    return (1.0 if found else 0.2), sorted(found)


def score_person(task: dict, person: dict) -> dict:
    match, found = skill_match(task.get("required_skills", ""), task.get("task_title", ""), person)
    after = person["load_percent"] / 100 + (task.get("estimated_hours", 0) / person["capacity_hours"] if person["capacity_hours"] else 1)
    parts = {
        "skills": match, "workload": max(0.0, 1 - after / 1.25),
        "track_record": person["on_time_rate"] if person["on_time_rate"] is not None else 0.5,
        "experience": min(person["experience_years"] / 8, 1), "availability": AVAILABILITY.get(person["availability_status"], 0.5),
    }
    score = sum(WEIGHTS[name] * value for name, value in parts.items())
    reasons = [f"Matches {', '.join(found)}" if found else "No listed skill matches" if skill_set(task.get("required_skills", "")) else None,
               f"{round(after * 100)}% booked for two weeks with this task",
               f"{round(person['on_time_rate'] * 100)}% of past tasks on time" if person["on_time_rate"] is not None else "No completed tasks yet"]
    if person["availability_status"] != "Available":
        reasons.append(f"Status is {person['availability_status']}")
    return {
        "user_id": person["user_id"], "full_name": person["full_name"], "job_title": person["job_title"], "score": round(score * 100),
        "parts": {name: round(value, 2) for name, value in parts.items()}, "reasons": [r for r in reasons if r],
        "load_after": round(after * 100),
    }


def recommend_assignees(task: dict, people: list[dict]) -> list[dict]:
    present = [p for p in people if p["availability_status"] != "On Leave"]
    return sorted((score_person(task, p) for p in present), key=lambda r: -r["score"])


def rank_tasks(tasks: list[dict]) -> list[dict]:
    """Orders tasks by urgency, priority, how much they unlock, and the chance of delay."""
    result = []
    for task, chance in zip(tasks, predict_task_delay(tasks)):
        days = task["days_until_due"]
        urgency = 1.0 if days < 0 else math.exp(-days / 7) if task["has_due_date"] else 0.1
        score = 0.40 * urgency + 0.30 * PRIORITY[task["priority"]] / 4 + 0.15 * min(task["unlocks"] / 2, 1) + 0.15 * chance
        if task["open_dependencies"]:
            score *= 0.4
        reasons = []
        if task["open_dependencies"]:
            reasons.append("Waiting for another task")
        if task["has_due_date"]:
            reasons.append(f"{-days} day{'s' if days != -1 else ''} overdue" if days < 0 else "Due today" if days == 0 else f"Due in {days} day{'s' if days != 1 else ''}")
        if PRIORITY[task["priority"]] >= 3:
            reasons.append(f"{task['priority']} priority")
        if task["unlocks"]:
            reasons.append(f"{task['unlocks']} other task{'s' if task['unlocks'] != 1 else ''} waiting for it")
        result.append({**{k: task[k] for k in ("task_id", "task_title", "project_name", "priority", "status")},
                       "score": round(score * 100), "delay_chance": chance, "reasons": reasons})
    return sorted(result, key=lambda r: -r["score"])


def plan_sprint(tasks: list[dict], people: list[dict]) -> dict:
    """Fills a sprint with the most useful tasks that fit the hours people have.

    A task is taken only together with the tasks it waits for. Unassigned tasks use the
    hours that are left over in the team.
    """
    score = {t["task_id"]: t["score"] / (0.4 if t["open_dependencies"] else 1) for t in
             ({**ranked, "open_dependencies": next(x["open_dependencies"] for x in tasks if x["task_id"] == ranked["task_id"])} for ranked in rank_tasks(tasks))}
    by_id = {t["task_id"]: t for t in tasks}
    free = {p["user_id"]: p["hours"] for p in people}
    total = sum(free.values())
    chosen: dict[int, dict] = {}
    used = 0.0

    def needed(task_id: int, seen: set[int]) -> list[int]:
        if task_id in seen or task_id in chosen or task_id not in by_id:
            return []
        seen.add(task_id)
        return [i for d in by_id[task_id]["depends_on"] for i in needed(d, seen)] + [task_id]

    skipped = []
    for task_id in sorted(by_id, key=lambda i: -score[i]):
        group = needed(task_id, set())
        if not group:
            continue
        cost, hours = {}, 0.0
        for i in group:
            task = by_id[i]
            hours += task["remaining_hours"]
            for user_id in task["assignee_ids"]:
                cost[user_id] = cost.get(user_id, 0) + task["remaining_hours"] / len(task["assignee_ids"])
        if used + hours > total + 0.01 or any(h > free.get(u, 0) + 0.01 for u, h in cost.items()):
            skipped.append({"task_id": task_id, "task_title": by_id[task_id]["task_title"],
                            "reason": "The team has no hours left" if used + hours > total + 0.01 else "The person has no hours left"})
            continue
        for user_id, h in cost.items():
            free[user_id] -= h
        used += hours
        for i in group:
            chosen[i] = by_id[i]
    skipped = [s for s in skipped if s["task_id"] not in chosen]
    return {"tasks": [{"task_id": i, "task_title": t["task_title"], "hours": round(t["remaining_hours"], 1), "assignees": t["assignees"]} for i, t in chosen.items()],
            "hours": round(used, 1), "capacity": round(total, 1), "skipped": skipped[:10]}


def add_working_days(start: date, days: int) -> date:
    current = start
    while current.weekday() >= 5:
        current += timedelta(days=1)
    while days > 1:
        current += timedelta(days=1)
        if current.weekday() < 5:
            days -= 1
    return current


def recommend_deadline(start_date: str, estimated_hours: float, priority: str, people: list[dict], project_end_date: str | None) -> dict:
    """Works out a due date from effort, the free time of the assignees and their past accuracy."""
    reasons = []
    if people:
        ratios = [p["estimate_ratio"] for p in people if p["estimate_ratio"]]
        ratio = min(max(sum(ratios) / len(ratios), 0.8), 1.6) if ratios else 1.0
        free = sum(max(p["capacity_hours"] - p["hours_due"], p["capacity_hours"] * 0.15) for p in people) / 10
        if ratio > 1.05:
            reasons.append(f"Similar past work took {round((ratio - 1) * 100)}% longer than estimated")
        reasons.append(f"About {free:.1f} free hours a day for the people chosen")
    else:
        ratio, free = 1.0, 5.0
        reasons.append("Assumes 5 working hours a day, because nobody is assigned yet")
    buffer = {"Critical": 1.05, "High": 1.1}.get(priority, 1.2)
    reasons.append(f"Includes a {round((buffer - 1) * 100)}% buffer")
    days = max(1, math.ceil(max(estimated_hours, 1) * ratio * buffer / max(free, 0.5)))
    due = add_working_days(date.fromisoformat(start_date), days)
    warning = None
    if project_end_date and due > date.fromisoformat(project_end_date):
        warning = f"This is after the project ends on {project_end_date}. Reduce the work or add people."
    return {"due_date": due.isoformat(), "working_days": days, "reasons": reasons, "warning": warning}


def optimise_resources(tasks: list[dict], people: list[dict]) -> list[dict]:
    """Matches waiting tasks to people so that the total fit is as high as possible.

    Uses the Hungarian method in rounds. In each round a person gets at most one task, and
    their load is updated before the next round.
    """
    team = {p["user_id"]: dict(p) for p in people if p["availability_status"] != "On Leave" and p["capacity_hours"]}
    if not team:
        return []
    waiting, moves = sorted(tasks, key=lambda t: t["days_until_due"]), []
    while waiting:
        batch, waiting = waiting[:len(team)], waiting[len(team):]
        ids = list(team)
        for task in batch:  # Work that may move no longer counts for the person who has it now.
            for user_id in task["assignee_ids"]:
                if user_id in team:
                    share = task["estimated_hours"] / len(task["assignee_ids"])
                    team[user_id]["load_percent"] = max(0, team[user_id]["load_percent"] - share / team[user_id]["capacity_hours"] * 100)
        scored = [[score_person(task, team[user_id]) for user_id in ids] for task in batch]
        cost = np.array([[-option["score"] - (4 if option["user_id"] in task["assignee_ids"] else 0) for option in row]
                         for task, row in zip(batch, scored)])
        for row, col in zip(*linear_sum_assignment(cost)):
            task, choice = batch[row], scored[row][col]
            team[choice["user_id"]]["load_percent"] += task["estimated_hours"] / team[choice["user_id"]]["capacity_hours"] * 100
            if choice["user_id"] in task["assignee_ids"] or choice["parts"]["skills"] == 0:
                continue
            moves.append({"task_id": task["task_id"], "task_title": task["task_title"], "from_ids": task["assignee_ids"],
                          "to": {"user_id": choice["user_id"], "full_name": choice["full_name"]}, "score": choice["score"], "reasons": choice["reasons"]})
    names = {p["user_id"]: p["full_name"] for p in people}
    return [{**{k: v for k, v in m.items() if k != "from_ids"}, "from": [names.get(i, "someone else") for i in m["from_ids"]]} for m in moves]


def recommend_actions(project: dict, deadline: dict, risk: dict, tasks: list[dict]) -> list[dict]:
    """Practical next steps for a project, most important first."""
    actions = []

    def add(level: str, title: str, detail: str) -> None:
        actions.append({"level": level, "title": title, "detail": detail})

    late = [t for t in tasks if t["days_until_due"] < 0]
    key = sorted((t for t in tasks if t["unlocks"] and not t["open_dependencies"]), key=lambda t: (-t["unlocks"], t["days_until_due"]))
    if deadline["delay_days"] > 0:
        add("High" if deadline["delay_days"] > 7 else "Medium", "Change the plan or the end date",
            f"At the current pace the work finishes about {deadline['delay_days']} day{'s' if deadline['delay_days'] != 1 else ''} after the planned date.")
    if late:
        add("High", f"Deal with {len(late)} overdue task{'s' if len(late) != 1 else ''}", f"Start with {', '.join(t['task_title'] for t in late[:3])}.")
    if key:
        add("High" if key[0]["days_until_due"] < 3 else "Medium", f"Finish {key[0]['task_title']} first", f"{key[0]['unlocks']} other task{'s wait' if key[0]['unlocks'] != 1 else ' waits'} for it.")
    if project["overloaded_share"] > 0:
        add("High" if project["overloaded_share"] > 0.3 else "Medium", "Share out the work", "At least one person has more work than time in the next two weeks. See the resource suggestions.")
    unassigned = [t for t in tasks if t["is_unassigned"]]
    if unassigned:
        add("Medium", f"Assign {len(unassigned)} task{'s' if len(unassigned) != 1 else ''}", f"Nobody owns {', '.join(t['task_title'] for t in unassigned[:3])}.")
    if project["budget_used"] > project["progress"] + 0.15:
        add("Medium", "Review spending", f"{project['budget_used']:.0%} of the budget is used at {project['progress']:.0%} progress.")
    if not actions:
        add("Low", "Keep going", "Nothing in the figures needs attention right now.")
    return sorted(actions, key=lambda a: -["Low", "Medium", "High"].index(a["level"]))[:5]
