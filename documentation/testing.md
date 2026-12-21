# Testing

All results below are from 19 and 20 December 2026, with MySQL 8.0, Node.js 22 and Python 3.13.

| Level | Tool | Result |
|---|---|---|
| API, permissions and real time, with a real database | Jest, Supertest | 139 of 139 passed |
| AI service | pytest | 26 of 26 passed |
| Frontend units | Vitest, React Testing Library | 6 of 6 passed |
| Whole application in Chrome, with five roles and a new user | Playwright | 51 of 51 scenarios passed |

## Sample test cases from Chapter 10

| Test case | Expected | Result |
|---|---|---|
| Valid login | Dashboard opens | Passed |
| Invalid login | Error message | Passed |
| Create project | Project is saved | Passed |
| Assign task | Employee receives the task | Passed, with a live notification |
| Update task | Status is updated | Passed, by drag and drop and in the task panel |
| Add comment | Comment is visible | Passed |
| Upload attachment | File is uploaded | Passed, and the download is identical |
| Generate report | Report is generated | Passed, as PDF and Excel |
| AI deadline prediction | Prediction is displayed | Passed |
| Unauthorized access | Access is denied | Passed, for 22 combinations of role and page |

## Model results on simulated data

| Model | Result on unseen rows | Simple baseline |
|---|---|---|
| Project deadline | Average error of 6.3 days, R² 0.77 | 17.1 days |
| Project risk | Accuracy 78%, F1 0.78 | 44% |
| Task delay | Accuracy 91%, ROC AUC 0.95 | 84% |

These results describe simulated data only. See the README.

## Not tested

- The real Groq service. Its answers, rate limits and bad output were tested with a stand-in server.
- The real Brevo and Gmail services. Sending, retries and reset codes were tested with a stand-in mail server.
- Real Slack, Teams, Discord and GitHub accounts. Message signing and address checks were tested.
- Voice input, which needs a microphone.
- Online hosting. The same layout was tested on one computer: production mode, with the API behind a proxy and live updates on another address. TiDB Cloud itself was not tested, so run `npm test` on it first, as deployment.md says.
- Many simultaneous users. Use k6 or Apache JMeter for this, as planned in Chapter 10.
- User acceptance testing, which needs real users.
