"""Trains and tests the three models. Run: python -m prediction.train

Each model is tested on 20% of the rows that it never saw in training, and compared
with a simple baseline so that the scores have something to be measured against.
"""
import json

import joblib
import matplotlib
import numpy as np
import pandas as pd
import sklearn
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import TransformedTargetRegressor
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.metrics import (ConfusionMatrixDisplay, accuracy_score, brier_score_loss, f1_score,
                             mean_absolute_error, r2_score, roc_auc_score)
from sklearn.model_selection import cross_val_predict, train_test_split

from config import DATASET_DIR, MODEL_DIR
from datasets.generate_dataset import generate

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

DEADLINE = ["pending_tasks", "avg_task_days", "team_size", "availability", "previous_delay_days", "remaining_hours"]
RISK = ["elapsed_share", "progress", "overdue_share", "blocked_share", "unassigned_share", "budget_used",
        "overloaded_share", "high_risks"]
TASK = ["remaining_hours", "days_until_due", "assignee_load", "assignee_late_rate", "open_dependencies",
        "priority_level", "in_progress"]
RISK_LEVELS = ["Low", "Medium", "High"]
SPLIT = {"test_size": 0.2, "random_state": 42}


def train_deadline(data: pd.DataFrame) -> tuple[dict, dict]:
    train, test = train_test_split(data, **SPLIT)
    # Learning log(days) makes an error of 2 days in 10 count the same as 20 days in 100.
    model = TransformedTargetRegressor(
        RandomForestRegressor(n_estimators=250, min_samples_leaf=3, random_state=42), func=np.log1p, inverse_func=np.expm1)
    # The size of past errors gives an honest range around each prediction.
    unseen = cross_val_predict(model, train[DEADLINE], train["remaining_days"], cv=5)
    low, high = np.quantile(train["remaining_days"] / unseen, [0.1, 0.9])
    model.fit(train[DEADLINE], train["remaining_days"])
    guess, truth = model.predict(test[DEADLINE]), test["remaining_days"]
    metrics = {
        "algorithm": "Random Forest regression", "predicts": "Days needed to finish the open work",
        "mean_absolute_error_days": mean_absolute_error(truth, guess), "r2": r2_score(truth, guess),
        "baseline_error_days": mean_absolute_error(truth, np.full(len(truth), train["remaining_days"].mean())),
        "range_coverage": float(((truth >= guess * low) & (truth <= guess * high)).mean()), "range_target": 0.8,
        "importance": dict(zip(DEADLINE, model.regressor_.feature_importances_)),
    }
    return {"model": model, "low": low, "high": high}, metrics


def classifier() -> CalibratedClassifierCV:
    """A forest whose probabilities are adjusted so that "70%" happens about 70% of the time."""
    forest = RandomForestClassifier(n_estimators=150, min_samples_leaf=5, class_weight="balanced", random_state=42)
    return CalibratedClassifierCV(forest, method="sigmoid", cv=4)


def importance(model: CalibratedClassifierCV, names: list[str]) -> dict:
    return dict(zip(names, np.mean([m.estimator.feature_importances_ for m in model.calibrated_classifiers_], axis=0)))


def train_risk(data: pd.DataFrame) -> tuple[dict, dict]:
    train, test = train_test_split(data, stratify=data["risk_level"], **SPLIT)
    model = classifier().fit(train[RISK], train["risk_level"])
    guess = model.predict(test[RISK])
    baseline = DummyClassifier().fit(train[RISK], train["risk_level"])
    display = ConfusionMatrixDisplay.from_predictions(test["risk_level"], guess, labels=RISK_LEVELS, cmap="Greens", colorbar=False)
    display.ax_.set_title("Project risk: actual and predicted level")
    display.figure_.savefig(MODEL_DIR / "risk_confusion_matrix.png", dpi=150, bbox_inches="tight")
    plt.close(display.figure_)
    return {"model": model}, {
        "algorithm": "Random Forest classification, calibrated", "predicts": "Low, Medium or High project risk",
        "accuracy": accuracy_score(test["risk_level"], guess), "f1_macro": f1_score(test["risk_level"], guess, average="macro"),
        "baseline_accuracy": baseline.score(test[RISK], test["risk_level"]), "importance": importance(model, RISK),
    }


def train_task(data: pd.DataFrame) -> tuple[dict, dict]:
    train, test = train_test_split(data, stratify=data["is_late"], **SPLIT)
    model = classifier().fit(train[TASK], train["is_late"])
    chance, truth = model.predict_proba(test[TASK])[:, 1], test["is_late"]
    return {"model": model}, {
        "algorithm": "Random Forest classification, calibrated", "predicts": "Chance that a task finishes late",
        "accuracy": accuracy_score(truth, chance > 0.5), "roc_auc": roc_auc_score(truth, chance),
        "brier_score": brier_score_loss(truth, chance),
        "baseline_accuracy": max(truth.mean(), 1 - truth.mean()), "importance": importance(model, TASK),
    }


def plot_importance(report: dict) -> None:
    figure, axes = plt.subplots(1, 3, figsize=(15, 4))
    for axis, name in zip(axes, ("deadline", "risk", "task_delay")):
        items = sorted(report[name]["importance"].items(), key=lambda item: item[1])
        axis.barh([label.replace("_", " ") for label, _ in items], [value for _, value in items], color="#1f7a6b")
        axis.set_title(f"{name.replace('_', ' ').capitalize()} model")
        axis.set_xlabel("Importance")
    figure.tight_layout()
    figure.savefig(MODEL_DIR / "feature_importance.png", dpi=150)
    plt.close(figure)


def rounded(value):
    if isinstance(value, dict):
        return {key: rounded(item) for key, item in value.items()}
    return round(float(value), 3) if isinstance(value, (float, np.floating)) else value


def train() -> dict:
    MODEL_DIR.mkdir(exist_ok=True)
    if not (DATASET_DIR / "projects.csv").exists() or not (DATASET_DIR / "tasks.csv").exists():
        generate()
    project_data = pd.read_csv(DATASET_DIR / "projects.csv")
    task_data = pd.read_csv(DATASET_DIR / "tasks.csv")
    deadline, deadline_report = train_deadline(project_data)
    risk, risk_report = train_risk(project_data)
    task, task_report = train_task(task_data)
    report = {
        "synthetic_data": (DATASET_DIR / "SYNTHETIC").exists(), "project_rows": len(project_data), "task_rows": len(task_data),
        "sklearn_version": sklearn.__version__, "deadline": deadline_report, "risk": risk_report, "task_delay": task_report,
    }
    report = rounded(report)
    joblib.dump({"deadline": deadline, "risk": risk, "task_delay": task, "report": report}, MODEL_DIR / "models.joblib", compress=3)
    (MODEL_DIR / "metrics.json").write_text(json.dumps(report, indent=2))
    plot_importance(report)
    return report


if __name__ == "__main__":
    print(json.dumps(train(), indent=2))
