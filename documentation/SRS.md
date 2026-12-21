# Software requirements

## Roles and permissions

Two checks apply to every request: the permissions of the role, and the part the person has in the project.

| Permission | Administrator | Project Manager | Team Leader | Employee | Client |
|---|---|---|---|---|---|
| Manage users and roles | Yes | | | | |
| See the activity log | Yes | | | | |
| Open and manage every project | Yes | | | | |
| Approve projects | Yes | | | | |
| Create projects | Yes | Yes | | | |
| See budgets | Yes | Yes | | | |
| Reports | Yes | Yes | Yes | | |
| Use the AI assistant | Yes | Yes | Yes | Yes | |
| See AI analysis of teams | Yes | Yes | Yes | | |
| Post to the whole organization | Yes | | | | |
| Create and edit goals | Yes | Yes | | | |
| Email log | Yes | | | | |

These are the starting values. An administrator can change them.

| Part in a project | Can do |
|---|---|
| Manager | Everything in the project |
| Team Leader | Manage and review tasks, sprints, milestones, risks, labels, automations and shared files. Approve time and leave |
| Member | Work on assigned tasks, create tasks for themselves, chat, comment, upload |
| Client | See sent invoices, progress, approved milestones, shared files and updates, and send feedback |

## Functional requirements

| No. | Requirement | Rule used in the application |
|---|---|---|
| 1 | Register and log in | New accounts are Employee or Client. Other roles come from an administrator |
| 2 | Multiple roles | Five roles with editable permissions |
| 3 | Manage user accounts | At least one active administrator must remain |
| 4 | Create and manage projects | A project needs approval before it becomes Active |
| 5 | Assign team members | Removing a person unassigns their open tasks and keeps their completed work |
| 6 | Create and update tasks | Members create tasks only for themselves |
| 7 | Track deadlines | Overdue means past the due date and not completed |
| 8 | Update progress | Members can move work up to In Review |
| 9 | Milestones | Pending, then Completed, then Approved |
| 10 | Reports | Cover only projects the person manages or leads |
| 11 | Real-time notifications | Saved as well, so they are there after a new login |
| 12 | AI predictions | Saved with their date |
| 13 | Project risks | Low, Medium or High, with the figures behind the result |
| 14 | Project analytics | Dashboards, AI analytics and reports |
| 15 | Communication | Chat, discussions, comments and announcements |

## Non-functional requirements

| Area | How it is met |
|---|---|
| Performance | Indexed columns, one query per list, pages loaded when needed |
| Security | See architecture.md |
| Reliability | Transactions, foreign keys, and rules that replace the language model when it fails |
| Usability | Works on phones, with a keyboard and with reduced motion |
| Maintainability | Separate routes, controllers, services and models |

Load with many simultaneous users has not been measured.
