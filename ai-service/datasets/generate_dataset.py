"""Creates SYNTHETIC training data.

No real project history was available, so these rows are simulated from stated assumptions
about how projects behave. Models trained on them show that the pipeline works. They do not
show how accurate the predictions would be for a real company. To use real data, replace the
CSV files with your own (same column names) and run `python -m prediction.train`.
"""
import numpy as np
import pandas as pd

from config import DATASET_DIR


def projects(rows: int, rng: np.random.Generator) -> pd.DataFrame:
    team = rng.integers(1, 13, rows)
    pending = (team * rng.uniform(0.3, 7, rows) + 1).round().astype(int)
    availability = rng.uniform(0.4, 1.0, rows).round(2)
    avg_days = rng.gamma(4.0, 1.8, rows).clip(1, 25).round(1)
    previous_delay = rng.exponential(6, rows).clip(0, 45).round(1)
    hours = (pending * rng.uniform(5, 28, rows)).round(1)

    # Work is limited either by total effort or by how long each task stays open.
    people = np.maximum(team * availability, 0.5)
    by_effort = hours / (people * 30) * 7
    by_flow = pending * avg_days / (people * 1.6)
    remaining = (0.55 * np.maximum(by_effort, by_flow) + 0.45 * (by_effort + by_flow) / 2 + 2)
    remaining *= (1 + 0.012 * previous_delay) * rng.lognormal(0, 0.18, rows)

    elapsed = rng.uniform(0.05, 1.3, rows)
    progress = (elapsed * rng.uniform(0.45, 1.25, rows)).clip(0, 0.98)
    behind = np.maximum(elapsed - progress, 0)
    overdue = (behind * rng.uniform(0, 1.6, rows)).clip(0, 1)
    blocked = rng.beta(1.6, 6, rows)
    unassigned = rng.beta(1.2, 7, rows)
    budget = (progress * rng.uniform(0.7, 1.55, rows)).clip(0, 1.6)
    overloaded = rng.beta(1.3, 4, rows)
    high_risks = rng.poisson(0.6, rows)
    score = (2.2 * behind + 1.6 * overdue + 1.0 * blocked + 0.6 * unassigned
             + 1.2 * np.maximum(budget - progress, 0) + 1.0 * overloaded + 0.35 * np.minimum(high_risks, 3)
             + rng.normal(0, 0.22, rows))
    return pd.DataFrame({
        "pending_tasks": pending, "avg_task_days": avg_days, "team_size": team, "availability": availability,
        "previous_delay_days": previous_delay, "remaining_hours": hours, "remaining_days": remaining.round(1),
        "elapsed_share": elapsed.round(3), "progress": progress.round(3), "overdue_share": overdue.round(3),
        "blocked_share": blocked.round(3), "unassigned_share": unassigned.round(3), "budget_used": budget.round(3),
        "overloaded_share": overloaded.round(3), "high_risks": high_risks,
        "risk_level": np.select([score < 0.95, score < 1.8], ["Low", "Medium"], "High"),
    })


def tasks(rows: int, rng: np.random.Generator) -> pd.DataFrame:
    remaining = rng.gamma(2.0, 8, rows).clip(0.5, 80).round(1)
    days = rng.integers(0, 46, rows)  # Overdue tasks are late by definition, so they need no model.
    load = rng.gamma(4, 0.2, rows).clip(0, 2.5).round(2)
    late_rate = rng.beta(2, 4, rows).round(2)
    dependencies = rng.poisson(0.5, rows)
    priority = rng.integers(1, 5, rows)
    in_progress = rng.integers(0, 2, rows)
    pressure = remaining / 5 - days * 0.8  # About five focused hours a day.
    score = (0.45 * pressure + 1.7 * (load - 0.8) + 2.4 * (late_rate - 0.33) + 0.75 * dependencies
             - 0.15 * priority - 0.35 * in_progress + 1.1)
    chance = 1 / (1 + np.exp(-score))
    return pd.DataFrame({
        "remaining_hours": remaining, "days_until_due": days, "assignee_load": load, "assignee_late_rate": late_rate,
        "open_dependencies": dependencies, "priority_level": priority, "in_progress": in_progress,
        "is_late": (rng.uniform(size=rows) < chance).astype(int),
    })


def generate(rows: int = 3000, seed: int = 42) -> None:
    rng = np.random.default_rng(seed)
    projects(rows, rng).to_csv(DATASET_DIR / "projects.csv", index=False)
    tasks(rows, rng).to_csv(DATASET_DIR / "tasks.csv", index=False)
    (DATASET_DIR / "SYNTHETIC").write_text("These CSV files are simulated. Delete this file after you replace them with real data.\n")


if __name__ == "__main__":
    generate()
    print(f"Saved projects.csv and tasks.csv in {DATASET_DIR}")
