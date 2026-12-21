# Where to find each feature

Numbers 1 to 62 match Chapter 3 of the project document. Numbers 63 to 102 were added in version 2.

| No. | Feature | In the app |
|---|---|---|
| 1 | Registration and login | Log in, Create an account |
| 2 | JWT authentication | 30-minute access token, 7-day refresh cookie |
| 3 | Role-based access control | Roles page, checked again on the server |
| 4 | Profile management | Account menu, Profile and password |
| 5 | Password reset | Forgot your password? |
| 6 | User activity tracking | Activity log, and the Activity tab of a project |
| 7 | Availability status | Account menu |
| 8 | Create, edit, delete projects | Projects, project page |
| 9 | Assign projects to members | Project, Team |
| 10 | Categories and priorities | Project form, filters on Projects |
| 11 | Start and end dates | Project form |
| 12 | Progress tracking | Project, Overview |
| 13 | Milestones | Project, Milestones |
| 14 | Budget | Project, Budget |
| 15 | Project status | Menu in the colored project header |
| 16 | Timeline | Project, Timeline |
| 17 | Approval workflow | Submit for approval on the project, then Approvals |
| 18 | Create and assign tasks | New task |
| 19 | Task priority | Task form |
| 20 | Task deadline | Task form, daily reminders at 9:00 |
| 21 | Task status | Board, task panel |
| 22 | Subtasks | Task panel |
| 23 | Dependencies | Task panel, Waits for |
| 24 | Kanban board | Project, Board |
| 25 | Drag and drop | Project, Board (also by keyboard: Space, arrows, Space) |
| 26 | Comments | Task panel |
| 27 | Attachments | Task panel |
| 28 | Time tracking | Task panel: timer or manual entry |
| 29 | Recurring tasks | Task form, Repeats |
| 30 | Approval and review | Move a task to In Review, then Approvals |
| 31 | AI task assignment | New task, Suggest people |
| 32 | Project deadline prediction | Project, AI insights |
| 33 | Smart prioritization | Tasks, Suggested order |
| 34 | AI project assistant | AI assistant |
| 35 | Workload prediction | AI analytics, Workload |
| 36 | Risk detection | Project, AI insights |
| 37 | AI project summary | Project, AI insights, Summarize project |
| 38 | Deadline recommendations | New task, Suggest a due date |
| 39 | Productivity analysis | AI analytics, Productivity |
| 40 | Task delay prediction | Project, AI insights |
| 41 | Resource optimization | Project, AI insights, Resource suggestions |
| 42 | Meeting summary | Meetings, Notes, Summarize |
| 43 | AI report generation | Project, AI insights, Write status report |
| 44 | Natural language task creation | New task, Describe the task in a sentence |
| 45 | Project recommendations | Project, AI insights, Recommended actions |
| 46 | Real-time chat | Project, Chat |
| 47 | Discussion forums | Project, Discussions |
| 48 | Announcements | Announcements |
| 49 | Meeting scheduling | Meetings |
| 50 | Meeting reminders | Sent 30 minutes before the start |
| 51 | Real-time notifications | Bell icon |
| 52 | Email notifications | Needs the SMTP settings in backend/.env |
| 53 | Mentions | Type @ in chat, comments and discussions |
| 54 | Shared documents | Project, Documents |
| 55 | Project performance dashboard | Overview; Reports, Project performance |
| 56 | Productivity dashboard | Overview of a Team Leader; Reports, Employee productivity |
| 57 | Task completion reports | Reports |
| 58 | Progress charts | Project, Overview |
| 59 | Budget utilization reports | Reports |
| 60 | Workload reports | Reports |
| 61 | Risk analytics | AI analytics; Reports, Project risks |
| 62 | PDF and Excel export | Reports |
| 63 | Two-factor login with an authenticator app | Profile, Password and security |
| 64 | Email address confirmation | Link sent after registration |
| 65 | Alert when a new browser logs in | Sent by email |
| 66 | List of devices, with remote sign-out | Profile, Password and security |
| 67 | Invitations by email | Users, Invite by email |
| 68 | Personal API tokens | Profile, Calendar and API |
| 69 | Task labels | Project, Settings; shown on the board and in the task panel |
| 70 | Watching a task | Task panel, Watch |
| 71 | Extra fields for each project | Project, Settings, Extra fields |
| 72 | Changing many tasks at once | Tasks, All tasks: select tasks |
| 73 | CSV import with a check first, and CSV export | Project, Settings, Import and export |
| 74 | AI subtask suggestions | Task panel, Suggest subtasks |
| 75 | History of every change to a task | Task panel, History |
| 76 | Limits for board columns | Project, Settings, Board limits |
| 77 | Voice questions and spoken answers | AI assistant: Speak, Read aloud (Chrome and Edge) |
| 78 | Calendar of tasks, meetings, milestones and leave | Calendar |
| 79 | Subscription for Google Calendar and Outlook | Profile, Calendar and API |
| 80 | Sprints and backlog | Project, Work, Sprints |
| 81 | Sprint burndown and velocity | Project, Work, Sprints |
| 82 | AI sprint planning | Planned sprint, Plan with AI |
| 83 | Critical path | Project, Work, Schedule analysis |
| 84 | Moving dependent tasks together | Task panel, Move dates |
| 85 | Saved plans and comparison | Schedule analysis, Saved plans |
| 86 | Finish forecast by simulation (Monte Carlo) | Schedule analysis, Finish forecast |
| 87 | What-if analysis | Schedule analysis, What if? |
| 88 | Project templates | Project, Settings, Template; Projects, New from template |
| 89 | Goals and key results | Goals |
| 90 | Change requests with approval | Project, Money and changes; Approvals |
| 91 | Weekly timesheets with approval and locking | Time and leave |
| 92 | Leave requests that lower capacity | Time and leave, Leave |
| 93 | Earned value analysis | Schedule analysis, Earned value |
| 94 | Client invoices from logged hours, as PDF | Project, Money and changes, Invoices |
| 95 | Project wiki with versions | Project, Collaborate, Wiki |
| 96 | Who is here, and who is typing | Project header, Chat |
| 97 | Answers from the wiki with AI | Wiki, Ask the wiki |
| 98 | Search across everything | Ctrl+K, or Search at the top |
| 99 | Automation rules | Project, Settings, Automations |
| 100 | Slack, Teams, Discord and JSON webhooks | Project, Settings |
| 101 | Commits from GitHub linked to tasks | Project, Settings, GitHub |
| 102 | Reports by email on a schedule | Reports, Email schedule |

## Email and password reset

| Part | How it works |
|---|---|
| Task activity | Status, dates, priority, people, files, subtasks and comments go to the people on the task, its watchers, its creator and the project manager. The person who made the change gets no email |
| Email switch | At the top of Tasks and of Meetings. It also says why emails cannot arrive, if so |
| Email people | A button on each task and meeting. Choose people, add a message, and see who got it |
| Meeting emails | Invitations with time, place, agenda and a calendar file. Also changes, cancellations, a reminder 30 minutes before, and the notes if you send them |
| Leave out emails once | Untick Send email notifications in the task or meeting form |
| Overdue tasks | Reminders the day before, on the due date, on the first three days late and then weekly. Managers and team leaders get one list a day. Sent once a day, also when the server starts after 9:00 |
| Overdue tab | Tasks, Overdue. Leaders choose Remind everyone now; each person gets one email with their late tasks |
| Explain the delay | On a late task. The reason and a suggested date go to the manager by email and are saved as a comment |
| Email notifications | Sent within seconds of the event. Each person chooses the kinds under Profile, Email notifications |
| Delivery | Messages wait in a queue. A failed one is tried again after 2, 4, 8 and 16 minutes |
| Email log | Administrators see every email, its status and the error, and can send a test |
| Daily summary | At 8:30, for people who switch it on |
| Password reset | A link and a 6-digit code by email. Valid for 30 minutes, for one use, with five tries. All devices are signed out |
| Help for locked-out people | Users, Send password email |

## Screens added with the IPM Platform design

| Screen | What it does |
|---|---|
| Overview | Two weeks of work at a glance, hours behind or ahead of plan, one colored tile for each active project |
| Board | Tasks of all active projects. Group by status, person or priority, and drag cards |
| Timeline | All active projects. Drag a bar, or use the arrow keys, to change dates |
| Calendar | Drag a task to another day to change its due date |
| Team | Work of the next two weeks next to the hours each person has |
| Balance the workload | Suggests a colleague with the right skills and enough time, and reassigns with one click |
| Reports, Plan | Open hours compared with an even pace, hours by project and by priority |
| Undo | After moving, dragging or reassigning a task |
| Light and dark look | Account menu at the bottom left |
