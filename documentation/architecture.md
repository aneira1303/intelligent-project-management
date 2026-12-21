# Architecture

```mermaid
flowchart LR
  UI[React frontend] -- REST --> API[Express API]
  UI <-- Socket.IO --> API
  API --> DB[(MySQL)]
  API -- service key --> AI[FastAPI AI service]
  AI --> ML[Trained models]
  AI --> LLM[Groq]
```

## How a request travels

1. The browser sends the access token.
2. `middleware/auth.js` loads the user and their permissions, then their part in the project.
3. `middleware/validate.js` checks the fields and drops unknown ones.
4. The controller calls services, which use the models.
5. Other people on the page get the change through Socket.IO.

## AI service

The AI service has no database access. The backend collects only what the user may see and sends it.

| Feature | Method |
|---|---|
| Project deadline | Random Forest regression. The date range comes from past errors on unseen rows |
| Project risk | Random Forest classification with calibrated probabilities. Each reason is measured by setting one figure to a healthy value |
| Task delay | Random Forest classification with calibrated probabilities |
| Productivity groups | K-Means. The number of groups is chosen by silhouette score |
| People for a task | Weighted score: skills 40%, workload 25%, past punctuality 15%, experience 10%, availability 10% |
| Task order | Weighted score: urgency 40%, priority 30%, tasks waiting for it 15%, chance of delay 15% |
| Resource suggestions | Hungarian method on the scores above |
| Sprint planning | Highest scores first, within the free hours of each person, always with the tasks it waits for |
| Critical path, finish forecast, earned value | Calculated in `backend/services/planningService.js`. The forecast plays the remaining work 2,000 times |
| Answers from the wiki | TF-IDF finds the best parts, then Groq answers from those parts only |
| Workload forecast, due dates | Calculation from open hours, capacity and past accuracy |
| Text features | Groq language model. Built-in rules take over when it fails |

Answers from the language model are checked before use: names must exist, and dates and priorities must be valid. A drafted task is saved only after the user confirms the form.

## Email

Every email is saved in `email_queue` and sent in the background at once, so nobody waits for the mail server. A failed email is tried again up to five times. The backend sends through the Brevo API over HTTPS, or through SMTP. `services/mailService.js` holds all of this.

## Events

When a task is created, sent for review, completed or becomes overdue, `services/eventService.js` runs the automation rules of the project and calls its webhooks. What a rule does never starts another rule.

## Security

| Risk | Protection |
|---|---|
| Stolen passwords | bcrypt hashes (`bcryptjs`, which installs on Windows without build tools) |
| Stolen tokens | Short access token kept in memory, refresh token in an httpOnly cookie. Changing a password ends all other sessions |
| Password guessing | 20 attempts in 15 minutes, and the same answer for wrong emails and passwords |
| Stolen password | Optional two-factor login, an email when a new browser is used, and a list of devices |
| Guessing reset codes | Five tries for each code, one email a minute and five an hour |
| Reaching the server's own network through webhooks | Only public https addresses, checked again when connecting. No redirects |
| Forged GitHub messages | Every message must carry a correct signature |
| SQL injection | Sequelize and named parameters |
| Seeing other projects | Access check on every request. A hidden project looks like one that does not exist |
| Harmful uploads | Type list, content check, 10 MB limit, random file names, always sent as downloads |
| Instructions hidden in project text | The model gets data only. It has no tools and cannot change anything |
| High AI costs | 60 language model requests per person per hour |

`npm audit` lists moderate findings in `glob`, which ExcelJS and Jest use. The application passes no user input to it.
