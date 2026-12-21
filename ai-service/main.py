"""AI service for the Intelligent Project Management Platform.

Only the Node.js backend calls this service. It has no database access and no public users.
Run: uvicorn main:app --port 8000
"""
import secrets
from contextlib import asynccontextmanager
from typing import Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

import config
from chatbot import llm
from prediction import predictor
from recommendations import engine

Priority = Literal["Low", "Medium", "High", "Critical"]


class ProjectFigures(BaseModel):
    project_id: int
    project_name: str
    today: str
    end_date: str
    total_tasks: int = Field(ge=0)
    pending_tasks: int = Field(ge=0)
    remaining_hours: float = Field(ge=0)
    avg_task_days: float = Field(gt=0)
    team_size: int = Field(ge=1)
    availability: float = Field(ge=0, le=1)
    previous_delay_days: float = Field(ge=0)
    elapsed_share: float
    progress: float
    overdue_share: float
    blocked_share: float
    unassigned_share: float
    budget_used: float
    overloaded_share: float
    high_risks: int


class TaskFigures(BaseModel):
    task_id: int
    task_title: str
    project_name: str
    status: str
    priority: Priority
    remaining_hours: float
    days_until_due: int
    has_due_date: bool
    open_dependencies: int
    unlocks: int
    assignee_load: float
    assignee_late_rate: float
    is_unassigned: bool
    assignees: list[str]


class Person(BaseModel):
    user_id: int
    full_name: str
    job_title: str | None = None
    skills: str = ""
    experience_years: float = 0
    availability_status: str
    load_percent: float
    capacity_hours: float
    hours_due: float = 0
    on_time_rate: float | None = None
    estimate_ratio: float | None = None


class ProjectRequest(BaseModel):
    project: ProjectFigures
    tasks: list[TaskFigures]


class TaskListRequest(BaseModel):
    tasks: list[TaskFigures]


class WorkloadTask(BaseModel):
    hours: float
    days_until_due: int | None


class WorkloadPerson(BaseModel):
    user_id: int
    full_name: str
    job_title: str | None
    weekly_capacity_hours: float
    availability_status: str
    estimate_ratio: float
    tasks: list[WorkloadTask]


class WorkloadRequest(BaseModel):
    people: list[WorkloadPerson]


class Performance(BaseModel):
    user_id: int
    full_name: str
    completed_tasks: int
    on_time_rate: float | None
    estimate_ratio: float | None
    avg_days_late: float | None


class ProductivityRequest(BaseModel):
    people: list[Performance]


class NewTask(BaseModel):
    task_title: str = ""
    required_skills: str = ""
    estimated_hours: float = 0


class AssigneeRequest(BaseModel):
    task: NewTask
    people: list[Person]


class DeadlineRequest(BaseModel):
    start_date: str
    estimated_hours: float
    priority: Priority
    project_end_date: str | None
    people: list[Person]


class WaitingTask(BaseModel):
    task_id: int
    task_title: str
    required_skills: str
    estimated_hours: float
    days_until_due: int
    assignee_ids: list[int]


class ResourceRequest(BaseModel):
    people: list[Person]
    tasks: list[WaitingTask]


class FactsRequest(BaseModel):
    facts: dict[str, Any]


class MeetingRequest(BaseModel):
    title: str
    notes: str = Field(max_length=50000)
    people: list[str]
    today: str


class ParseRequest(BaseModel):
    text: str = Field(max_length=1000)
    people: list[str]
    projects: list[str]
    today: str


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=20)
    context: dict[str, Any]


class SprintPerson(BaseModel):
    user_id: int
    full_name: str
    hours: float = Field(ge=0)


class SprintTask(TaskFigures):
    assignee_ids: list[int]
    depends_on: list[int]


class SprintRequest(BaseModel):
    people: list[SprintPerson]
    tasks: list[SprintTask]


class WhatIfRequest(BaseModel):
    project: ProjectFigures
    add_people: int
    remove_tasks: int = Field(ge=0)
    new_end_date: str | None


class BreakdownRequest(BaseModel):
    title: str
    description: str
    skills: str
    existing: list[str]


class WikiPage(BaseModel):
    page_id: int
    title: str
    body: str


class QuestionRequest(BaseModel):
    question: str = Field(max_length=500)
    pages: list[WikiPage]


def check_key(request: Request, x_internal_key: str = Header(default="")) -> None:
    if request.url.path == "/ping":
        return
    if not config.INTERNAL_API_KEY:
        raise HTTPException(503, "Set INTERNAL_API_KEY in ai-service/.env.")
    if not secrets.compare_digest(x_internal_key.encode(), config.INTERNAL_API_KEY.encode()):
        raise HTTPException(401, "Wrong service key.")


@asynccontextmanager
async def lifespan(_: FastAPI):
    predictor.bundle()
    yield


app = FastAPI(title="IPM Platform AI service", lifespan=lifespan, dependencies=[Depends(check_key)])


@app.get("/ping")
def ping():
    """Lets the hosting service check that the program runs. Open to everyone and says nothing else."""
    return {"status": "ok"}


@app.get("/health")
def health():
    return {"status": "ok", "language_model": config.GROQ_MODEL if config.GROQ_API_KEY else None,
            "synthetic_data": predictor.bundle()["report"]["synthetic_data"]}


@app.get("/models")
def models():
    return predictor.bundle()["report"]


@app.post("/analyse/project")
def analyse_project(request: ProjectRequest):
    project, tasks = request.project.model_dump(), [t.model_dump() for t in request.tasks]
    deadline, risk = predictor.predict_deadline(project), predictor.predict_risk(project)
    chances = predictor.predict_task_delay(tasks)
    at_risk = sorted(({"task_id": t["task_id"], "task_title": t["task_title"], "delay_chance": c, "assignees": t["assignees"],
                       "overdue": t["days_until_due"] < 0} for t, c in zip(tasks, chances)), key=lambda t: -t["delay_chance"])
    return {"deadline": deadline, "risk": risk, "tasks_at_risk": [t for t in at_risk if t["delay_chance"] >= 0.4][:10],
            "recommendations": engine.recommend_actions(project, deadline, risk, tasks)}


@app.post("/predict/workload")
def workload(request: WorkloadRequest):
    return predictor.predict_workload([p.model_dump() for p in request.people])


@app.post("/analyse/productivity")
def productivity(request: ProductivityRequest):
    return predictor.analyse_productivity([p.model_dump() for p in request.people])


@app.post("/recommend/assignees")
def assignees(request: AssigneeRequest):
    return engine.recommend_assignees(request.task.model_dump(), [p.model_dump() for p in request.people])


@app.post("/recommend/priorities")
def priorities(request: TaskListRequest):
    return engine.rank_tasks([t.model_dump() for t in request.tasks])


@app.post("/recommend/deadline")
def deadline(request: DeadlineRequest):
    return engine.recommend_deadline(request.start_date, request.estimated_hours, request.priority,
                                     [p.model_dump() for p in request.people], request.project_end_date)


@app.post("/recommend/resources")
def resources(request: ResourceRequest):
    return engine.optimise_resources([t.model_dump() for t in request.tasks], [p.model_dump() for p in request.people])


@app.post("/llm/project-summary")
def project_summary(request: FactsRequest):
    return llm.summarise_project(request.facts)


@app.post("/llm/report")
def report(request: FactsRequest):
    return llm.write_report(request.facts)


@app.post("/llm/meeting-summary")
def meeting_summary(request: MeetingRequest):
    return llm.summarise_meeting(request.title, request.notes, request.people, request.today)


@app.post("/llm/parse-task")
def parse_task(request: ParseRequest):
    return llm.parse_task(request.text, request.people, request.projects, request.today)


@app.post("/recommend/sprint")
def sprint(request: SprintRequest):
    return engine.plan_sprint([t.model_dump() for t in request.tasks], [p.model_dump() for p in request.people])


@app.post("/analyse/what-if")
def what_if(request: WhatIfRequest):
    return predictor.what_if(request.project.model_dump(), request.add_people, request.remove_tasks, request.new_end_date)


@app.post("/llm/breakdown")
def breakdown(request: BreakdownRequest):
    return llm.break_down(request.title, request.description, request.skills, request.existing)


@app.post("/llm/ask-documents")
def ask_documents(request: QuestionRequest):
    return llm.ask_documents(request.question, [p.model_dump() for p in request.pages])


@app.post("/llm/chat")
def chat(request: ChatRequest):
    return llm.chat([m.model_dump() for m in request.messages], request.context)
