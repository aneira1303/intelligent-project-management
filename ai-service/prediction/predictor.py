"""Loads the trained models and turns their output into results people can read."""
import json
from datetime import date, timedelta
from functools import lru_cache

import joblib
import pandas as pd
import sklearn
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler

from config import MODEL_DIR
from prediction.train import DEADLINE, RISK, TASK, train

PRIORITY = {"Low": 1, "Medium": 2, "High": 3, "Critical": 4}

# A healthy value for each risk figure, and how to describe a bad one.
RISK_FACTORS = {
    "progress": (None, lambda p: f"{p['progress']:.0%} of tasks are done after {min(p['elapsed_share'], 1):.0%} of the time"),
    "overdue_share": (0, lambda p: f"{p['overdue_share']:.0%} of open tasks are overdue"),
    "blocked_share": (0, lambda p: f"{p['blocked_share']:.0%} of open tasks wait for another task"),
    "unassigned_share": (0, lambda p: f"{p['unassigned_share']:.0%} of open tasks have nobody assigned"),
    "budget_used": (None, lambda p: f"{p['budget_used']:.0%} of the budget is spent at {p['progress']:.0%} progress"),
    "overloaded_share": (0, lambda p: f"{p['overloaded_share']:.0%} of the team is over capacity"),
    "high_risks": (0, lambda p: f"{p['high_risks']} high risk{'s are' if p['high_risks'] != 1 else ' is'} open"),
}


@lru_cache(maxsize=1)
def bundle() -> dict:
    """Loads the models. Trains them first if they are missing or made by another scikit-learn version."""
    path, metrics = MODEL_DIR / "models.joblib", MODEL_DIR / "metrics.json"
    if not path.exists() or not metrics.exists() or json.loads(metrics.read_text())["sklearn_version"] != sklearn.__version__:
        print("Training the models. This takes under a minute and happens once.")
        train()
    return joblib.load(path)


def predict_deadline(project: dict) -> dict:
    part = bundle()["deadline"]
    if project["pending_tasks"] == 0:
        days = low = high = 0.0
    else:
        days = float(part["model"].predict(pd.DataFrame([project])[DEADLINE])[0])
        low, high = days * part["low"], days * part["high"]
    start, end = date.fromisoformat(project["today"]), date.fromisoformat(project["end_date"])
    finish = [start + timedelta(days=round(value)) for value in (days, low, high)]
    return {
        "remaining_days": round(days), "predicted_finish": finish[0].isoformat(), "earliest_finish": finish[1].isoformat(),
        "latest_finish": finish[2].isoformat(), "planned_finish": end.isoformat(), "delay_days": (finish[0] - end).days,
    }


def predict_risk(project: dict) -> dict:
    model = bundle()["risk"]["model"]
    classes = list(model.classes_)

    def severity(rows: list[dict]):
        chances = model.predict_proba(pd.DataFrame(rows)[RISK])
        return chances, chances[:, classes.index("High")] + 0.5 * chances[:, classes.index("Medium")]

    # How much would the risk fall if this one figure were healthy? That is its share of the risk.
    healthy = []
    for name, (value, _) in RISK_FACTORS.items():
        row = dict(project)
        if name == "progress":
            row["progress"] = max(project["progress"], min(project["elapsed_share"], 1))
        elif name == "budget_used":
            row["budget_used"] = min(project["budget_used"], project["progress"])
        else:
            row[name] = value
        healthy.append(row)
    chances, scores = severity([project, *healthy])
    effects = [(scores[0] - score, RISK_FACTORS[name][1](project)) for name, score in zip(RISK_FACTORS, scores[1:])]
    level = classes[int(chances[0].argmax())]
    return {
        "level": level, "probabilities": {name: round(float(chances[0][classes.index(name)]), 2) for name in ("Low", "Medium", "High")},
        "factors": [{"text": text, "effect": round(float(effect), 2)} for effect, text in sorted(effects, reverse=True) if effect > 0.02][:4],
    }


def what_if(project: dict, add_people: int, remove_tasks: int, new_end_date: str | None) -> dict:
    """Runs the models again with changed figures. Nothing in the project changes."""
    changed = dict(project)
    changed["team_size"] = max(1, project["team_size"] + add_people)
    left = max(0, project["pending_tasks"] - remove_tasks)
    share = left / project["pending_tasks"] if project["pending_tasks"] else 0
    total = project["total_tasks"] - (project["pending_tasks"] - left)
    changed.update(pending_tasks=left, remaining_hours=project["remaining_hours"] * share, total_tasks=total, progress=(total - left) / total if total else 1)
    if add_people > 0:  # The same open work is shared by more people.
        changed["overloaded_share"] = project["overloaded_share"] * project["team_size"] / changed["team_size"]
    if new_end_date:
        today = date.fromisoformat(project["today"])
        spent = project["elapsed_share"] * (date.fromisoformat(project["end_date"]) - today).days / max(1 - project["elapsed_share"], 0.01) if project["elapsed_share"] < 1 else None
        days = (date.fromisoformat(new_end_date) - today).days
        changed["end_date"] = new_end_date
        if spent is not None and spent + days > 0:
            changed["elapsed_share"] = min(1.5, spent / (spent + days))
    return {name: {"deadline": predict_deadline(values), "risk": predict_risk(values)} for name, values in (("now", project), ("changed", changed))}


def predict_task_delay(tasks: list[dict]) -> list[float]:
    """Chance of finishing late for each task. A task already past its due date is late, so it gets 1."""
    if not tasks:
        return []
    rows = pd.DataFrame([{**t, "priority_level": PRIORITY[t["priority"]], "in_progress": int(t["status"] == "In Progress")} for t in tasks])
    chances = bundle()["task_delay"]["model"].predict_proba(rows[TASK])[:, 1]
    return [1.0 if t["days_until_due"] < 0 else round(float(c), 2) for t, c in zip(tasks, chances)]


def predict_workload(people: list[dict], weeks: int = 4) -> list[dict]:
    """Spreads each person's open work over the weeks before it is due.

    Hours are adjusted by how the person's past work compared with its estimates.
    This is a projection by calculation, not a trained model.
    """
    result = []
    for person in people:
        ratio = min(max(person["estimate_ratio"], 0.6), 2.0)
        capacity = 0 if person["availability_status"] == "On Leave" else person["weekly_capacity_hours"]
        hours = [0.0] * weeks
        for task in person["tasks"]:
            days = task["days_until_due"] if task["days_until_due"] is not None else 14
            span = max(1, days // 7 + 1)
            for week in range(min(span, weeks)):
                hours[week] += task["hours"] * ratio / span
        peak = max(hours)
        load = peak / capacity if capacity else (float("inf") if peak else 0)
        result.append({
            **{k: person[k] for k in ("user_id", "full_name", "job_title", "availability_status")},
            "weekly_capacity_hours": capacity, "weeks": [round(h, 1) for h in hours],
            "level": "Overloaded" if load > 1 else "Busy" if load > 0.75 else "Balanced" if load > 0.3 else "Has room",
        })
    return sorted(result, key=lambda p: -max(p["weeks"]))


def analyse_productivity(people: list[dict]) -> dict:
    """Groups people with similar delivery figures using K-Means."""
    features = ["completed_tasks", "on_time_rate", "estimate_ratio", "avg_days_late"]
    if len(people) < 4:
        return {"groups": [], "message": "At least four people with completed tasks are needed to find groups."}
    data = pd.DataFrame(people)
    data[features] = data[features].astype(float)
    data["estimate_ratio"] = data["estimate_ratio"].fillna(1)
    data = data.fillna({"on_time_rate": 0, "avg_days_late": 0})
    scaled = StandardScaler().fit_transform(data[features])
    distinct = len(pd.DataFrame(scaled).round(6).drop_duplicates())
    best = None
    for k in range(2, min(4, distinct - 1, len(people) - 1) + 1):
        labels = KMeans(k, n_init=10, random_state=42).fit_predict(scaled)
        score = silhouette_score(scaled, labels)
        if best is None or score > best[0]:
            best = (score, labels)
    if best is None:
        return {"groups": [], "message": "Everyone has very similar figures, so there are no separate groups."}
    data["group"] = best[1]
    groups = []
    for _, part in data.groupby("group"):
        on_time, ratio = part["on_time_rate"].mean(), part["estimate_ratio"].mean()
        traits = ["mostly on time" if on_time >= 0.7 else "sometimes late" if on_time >= 0.4 else "often late",
                  "over estimate" if ratio > 1.1 else "under estimate" if ratio < 0.9 else "close to estimate"]
        groups.append({
            "label": ", ".join(traits).capitalize(), "on_time_rate": round(float(on_time), 2), "estimate_ratio": round(float(ratio), 2),
            "people": part[["user_id", "full_name", *features]].round(2).to_dict("records"),
        })
    return {"groups": sorted(groups, key=lambda g: -g["on_time_rate"]), "separation": round(float(best[0]), 2), "message": None}
