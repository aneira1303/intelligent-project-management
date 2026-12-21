"""Text features without a language model. Used when Groq has no key, is down, or is over its limit."""
import re
from datetime import date, timedelta

MONTHS = {name: number for number, names in enumerate(
    (("january", "jan"), ("february", "feb"), ("march", "mar"), ("april", "apr"), ("may",), ("june", "jun"), ("july", "jul"),
     ("august", "aug"), ("september", "sep", "sept"), ("october", "oct"), ("november", "nov"), ("december", "dec")), 1) for name in names}
DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
MONTH = "|".join(sorted(MONTHS, key=len, reverse=True))
DATE_PATTERNS = [
    (rf"(\d{{4}})-(\d{{2}})-(\d{{2}})", lambda m, t: date(int(m[1]), int(m[2]), int(m[3]))),
    (rf"(\d{{1,2}})[/.](\d{{1,2}})[/.](\d{{4}})", lambda m, t: date(int(m[3]), int(m[2]), int(m[1]))),
    (rf"(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({MONTH})\b(?:,?\s+(\d{{4}}))?", lambda m, t: named(m[1], m[2], m[3], t)),
    (rf"\b({MONTH})\s+(\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s+(\d{{4}}))?", lambda m, t: named(m[2], m[1], m[3], t)),
    (r"\bday after tomorrow\b", lambda m, t: t + timedelta(days=2)),
    (r"\btomorrow\b", lambda m, t: t + timedelta(days=1)),
    (r"\btoday\b", lambda m, t: t),
    (r"\bin\s+(\d{1,3})\s+(day|week)s?\b", lambda m, t: t + timedelta(days=int(m[1]) * (7 if m[2] == "week" else 1))),
    (r"\bnext week\b", lambda m, t: t + timedelta(days=7)),
    (rf"\b(next\s+)?({'|'.join(DAYS)})\b", lambda m, t: weekday(m[2], t)),
]


def named(day, month, year, today):
    if year:
        return date(int(year), MONTHS[month], int(day))
    result = date(today.year, MONTHS[month], int(day))
    return result if result >= today else date(today.year + 1, MONTHS[month], int(day))


def weekday(name, today):
    return today + timedelta(days=(DAYS.index(name) - today.weekday()) % 7 or 7)


def find_date(text: str, today: date) -> tuple[date | None, tuple[int, int] | None]:
    for pattern, build in DATE_PATTERNS:
        match = re.search(pattern, text.lower())
        if match:
            try:
                return build(match, today), match.span()
            except ValueError:
                continue
    return None, None


def match_person(text: str, people: list[str]) -> tuple[str | None, str | None]:
    """Finds a full name, or a first name that only one person has. Returns the name and a warning."""
    lower = text.lower()
    for name in people:
        if re.search(rf"\b{re.escape(name.lower())}\b", lower):
            return name, None
    found = [n for n in people if re.search(rf"\b{re.escape(n.split()[0].lower())}\b", lower)]
    if len(found) == 1:
        return found[0], None
    return None, f"More than one person matches: {', '.join(found)}. Choose one." if found else None


def parse_task(text: str, people: list[str], projects: list[str], today: str) -> dict:
    due, span = find_date(text, date.fromisoformat(today))
    assignee, warning = match_person(text, people)
    warnings = [warning] if warning else []
    named_person = re.search(r"\bassign(?:ed)?(?:\s+(?:it|this|the task))?\s+to\s+([A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)?)", text)
    if named_person and not assignee and not warning:
        warnings.append(f"Nobody called {named_person[1]} is in this project.")
    # "High" alone can be part of the title ("high contrast theme"), so it needs the word priority next to it.
    priority = (re.search(r"\b(critical|urgent|high|medium|low)[\s-]+priority\b", text, re.I)
                or re.search(r"\bpriority\s*:?\s+(?:is\s+|to\s+)?(critical|high|medium|low)\b", text, re.I)
                or re.search(r"(?:^|,)\s*(?:it'?s\s+|this is\s+)?(critical|urgent)\b(?=\s*(?:[,.:!]|$))", text, re.I))
    level = priority[1].lower() if priority else "medium"
    hours = re.search(r"\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b", text, re.I)
    project = next((p for p in projects if p.lower() in text.lower()), None)

    # The title is what remains after the instructions about person, priority, date, hours and project.
    title = text if not span else text[:span[0]] + "\0" + text[span[1]:]
    if project:
        title = re.sub(rf"\b(?:in|for|on|under)?\s*(?:the\s+)?(?:project\s+)?{re.escape(project)}(?:\s+project)?", " ", title, flags=re.I)
    first = assignee.split()[0] if assignee else None
    who = rf"(?:{re.escape(assignee)}|{re.escape(first)})" if assignee else r"[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)?"
    for pattern in (
        rf"(?:,|\band\b)?\s*(?i:\bassign(?:ed)?)(?:\s+(?:it|this|the task))?\s+(?:to\s+)?(?:{who})",
        r"(?i)(?:,|\band\b)?\s*(?:set|give it|make it|mark it(?: as)?|with)?\s*(?:a\s+|the\s+)?(?:critical|urgent|high|medium|low)[\s-]+priority",
        r"(?i)(?:,|\band\b)?\s*(?:set\s+)?(?:the\s+)?priority\s+(?:is\s+|to\s+)?(?:critical|high|medium|low)",
        r"(?i)(?:,|\band\b)?\s*(?:(?:to be\s+)?(?:complete[d]?|finish(?:ed)?|done|due|deliver(?:ed)?|deadline)(?:\s+(?:it|this))?(?:\s+is)?\s*)?(?:by|before|on|until)?\s*(?:next\s+)?\0",
        r"(?i)(?:,|\band\b)?\s*(?:estimated?\s*(?:at|as)?|takes?|for|about)?\s*\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|h)\b",
        r"(?i)^\s*(?:please\s+)?(?:create|add|make|new|set up)\s+(?:a\s+|an\s+|the\s+)?(?:new\s+)?(?:task\s*(?:\b(?:to|for|called|named)\b|:)\s*)?",
        r"(?i)(?:^|,)\s*(?:critical|urgent)\b(?=\s*(?:[,.:!]|$))",
        rf"\s+for\s+(?:{who})\s*$" if assignee else r"\0",
    ):
        title = re.sub(pattern, " ", title)
    title = re.sub(r"\s+([,.;:])", r"\1", re.sub(r"\s+", " ", title)).strip(" ,.;:-\"'")
    title = re.sub(r"(?i)(?:\s+task)?(?:\s+(?:and|by|to|for|in|on|with))*$", "", title).strip(" ,.")
    return {
        "task_title": (title[:1].upper() + title[1:])[:200] or "New task", "description": "", "assignee_name": assignee,
        "priority": {"urgent": "Critical"}.get(level, level.capitalize()), "due_date": due.isoformat() if due else None,
        "estimated_hours": float(hours[1]) if hours else 0, "project_name": project, "warnings": warnings,
    }


def plural(count: int, word: str) -> str:
    return f"{count} {word}{'' if count == 1 else 's'}"


def task_line(task: dict, show_project: bool = True) -> str:
    people = task["assigned_to"] if isinstance(task["assigned_to"], str) else ", ".join(task["assigned_to"]) or "nobody"
    place = f" ({task['project']})" if show_project and task.get("project") else ""
    return f"- {task['title']}{place}, due {task['due'] or 'not set'}, assigned to {people}"


def summarise_project(facts: dict) -> dict:
    overdue, blocked = facts["overdue"], facts["blocked"]
    overview = (f"{facts['name']} is {facts['progress_percent']}% complete, with {facts['completed_tasks']} of "
                f"{plural(facts['total_tasks'], 'task')} done. It is planned to finish on {facts['end_date'] or 'a date that is not set'}.")
    if overdue:
        overview += f" {plural(len(overdue), 'task')} {'is' if len(overdue) == 1 else 'are'} overdue."
    return {
        "overview": overview,
        "highlights": [f"Completed: {title}" for title in facts["completed_recently"][:5]] or ["No tasks were completed in the last 14 days."],
        "concerns": [f"Overdue: {t['title']} ({t['assigned_to']})" for t in overdue[:5]] + [f"Waiting for another task: {t['title']}" for t in blocked[:3]]
                    + [f"{r['level']} risk: {r['title']}" for r in facts["open_risks"][:3]] or ["No overdue tasks or open risks."],
        "next_steps": [f"{t['title']}, due {t['due'] or 'not set'} ({t['assigned_to']})" for t in facts["next_tasks"][:5]] or ["No open tasks are planned."],
    }


def write_report(facts: dict) -> dict:
    summary = summarise_project(facts)
    milestones = "\n".join(f"{m['title']}: {m['status'].lower()}, due {m['due_date'] or 'not set'}" for m in facts["milestones"]) or "No milestones are set."
    return {"sections": [
        {"heading": "Overview", "text": summary["overview"]},
        {"heading": "Progress in the last 14 days", "text": "\n".join(summary["highlights"])},
        {"heading": "Milestones", "text": milestones},
        {"heading": "Issues and risks", "text": "\n".join(summary["concerns"])},
        {"heading": "Next steps", "text": "\n".join(summary["next_steps"])},
    ]}


def summarise_meeting(notes: str, people: list[str], today: str) -> dict:
    sentences = [s.strip(" -*\t") for s in re.split(r"(?<=[.!?])\s+|\n+", notes) if s.strip(" -*\t")]
    decisions, actions, others = [], [], []
    for sentence in sentences:
        if re.match(r"(?i)(decision|decided|agreed)\b\s*:?", sentence) or re.search(r"(?i)\b(we|team)\s+(decided|agreed)\b", sentence):
            decisions.append(re.sub(r"(?i)^decision\s*:\s*", "", sentence))
        elif re.match(r"(?i)(action|todo|to do|next step)\b", sentence) or re.search(r"\b[A-Z]\w+ (?:will|to|must|should) \w+", sentence):
            text = re.sub(r"(?i)^(action( item)?|todo|to do|next step)\s*:\s*", "", sentence)
            due, _ = find_date(text, date.fromisoformat(today))
            actions.append({"task": text, "owner": match_person(text, people)[0], "due_date": due.isoformat() if due else None})
        else:
            others.append(sentence)
    capital = [d[:1].upper() + d[1:] for d in decisions]
    return {"summary": " ".join(others[:3]) or "The notes list decisions and actions only.", "decisions": capital, "action_items": actions}


STEPS = [
    (r"test|qa|quality|regression", ["List the cases to test", "Prepare test data", "Run the tests", "Report and recheck the problems found"]),
    (r"design|screen|mockup|prototype|ui\b|ux\b", ["Collect requirements and examples", "Sketch two options", "Make the detailed design", "Check colors, text size and phone layout", "Review with the team"]),
    (r"deploy|server|hosting|docker|pipeline", ["List what the environment needs", "Set up a test environment", "Add monitoring and backups", "Write the steps to undo a release", "Release and check"]),
    (r"model|forecast|data|dataset|machine", ["Check the data for gaps and errors", "Build a simple baseline", "Train and compare models", "Test on unseen data", "Write down the results"]),
    (r"document|guide|report|manual|training", ["Agree who will read it", "Write the outline", "Write the first draft", "Ask someone new to try it", "Correct and publish"]),
    (r"api|backend|database|integration|payment|login|auth", ["Agree on the inputs and outputs", "Write the main logic", "Check input and handle errors", "Write automated tests", "Update the documentation"]),
]


def break_down(title: str, description: str) -> list[str]:
    text = f"{title} {description}".lower()
    return next((steps for pattern, steps in STEPS if re.search(pattern, text)),
                ["Agree what done means", "Do the main work", "Check the result", "Share it for review"])


def answer(question: str, context: dict) -> str:
    """Answers the common questions from the project document using the data that was passed in."""
    text = question.lower()
    projects, tasks = context["projects"], context["open_tasks"]
    chosen = [p for p in projects if p["name"].lower() in text]
    if not chosen:
        chosen = [p for p in projects if any(len(w) > 4 and w in text for w in p["name"].lower().split())]
    if chosen:
        names = {p["name"] for p in chosen}
        tasks = [t for t in tasks if t["project"] in names]
    if not projects:
        return "You are not in any projects yet, so there is nothing to report."
    if re.search(r"overdue|late\b|missed", text):
        late = [t for t in tasks if t["overdue"]]
        return f"{plural(len(late), 'task')} overdue:\n" + "\n".join(map(task_line, late)) if late else "No tasks are overdue."
    if re.search(r"workload|overload|busiest|busy|capacity", text):
        people = sorted(context.get("workload", []), key=lambda p: -p["load_percent"])
        if not people:
            return "Your role does not include workload figures."
        return f"{people[0]['name']} has the highest workload, at {people[0]['load_percent']}% of capacity for the next two weeks.\n" + "\n".join(
            f"- {p['name']}: {p['load_percent']}%, {plural(p['open_tasks'], 'open task')}" for p in people[:6])
    if re.search(r"\brisk", text):
        active = [p for p in chosen or projects if p["status"] == "Active"]
        lines = [f"- {p['name']}: {p['ai_risk']['level']} risk, predicted to finish {p['ai_risk']['predicted_finish']}" if p.get("ai_risk")
                 else f"- {p['name']}: {plural(p['overdue_tasks'], 'overdue task')}, {plural(p['open_high_risks'], 'open high risk')}" for p in active]
        return "Risk in active projects:\n" + "\n".join(lines) if lines else "There are no active projects."
    if re.search(r"block|waiting|stuck", text):
        stuck = [t for t in tasks if t["blocked"]]
        return f"{plural(len(stuck), 'task')} waiting for other work:\n" + "\n".join(map(task_line, stuck)) if stuck else "No tasks are blocked."
    if re.search(r"\bmy\b.*task|tasks?.*\bme\b|\bi\b.*(work|do)\b", text):
        mine = [t for t in tasks if context["user"] in t["assigned_to"]]
        return "Your open tasks:\n" + "\n".join(map(task_line, mine[:10])) if mine else "You have no open tasks."
    if re.search(r"deadline|due|upcoming|next", text):
        soon = [t for t in tasks if t["due"] and not t["overdue"]][:8]
        return "Upcoming deadlines:\n" + "\n".join(map(task_line, soon)) if soon else "No open tasks have an upcoming deadline."
    if chosen or re.search(r"status|progress|summar|project|how", text):
        lines = [f"- {p['name']}: {p['status']}, {p['progress_percent']}% complete, {plural(p['overdue_tasks'], 'overdue task')}, ends {p['end'] or 'not set'}" for p in (chosen or projects)]
        return "Project status:\n" + "\n".join(lines)
    return ("I can answer questions about project status, overdue tasks, upcoming deadlines, blocked tasks, workload and risk. "
            "Full conversation needs a Groq API key in ai-service/.env.")
