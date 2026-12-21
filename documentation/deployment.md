# Put the project online

| Part | Where |
|---|---|
| React frontend | Vercel |
| Express backend | Render |
| Python AI service | Render |
| Database | TiDB Cloud Starter (works with MySQL programs) |

Vercel and Render do not offer MySQL, so the database needs its own home. Any MySQL 8 server that is reachable over TLS with a public certificate also works.

The browser talks to Vercel. Vercel passes `/api` requests on to Render, so the login cookie belongs to your own site and works in Safari too. Live updates connect straight to Render.

Commands are for Windows Command Prompt. On macOS and Linux, use `export` in place of `set`, and `cp` in place of `copy`.

## 1. Create the database

1. Sign up at <https://tidbcloud.com> and create a **Starter** instance that is MySQL compatible. Choose Singapore if it is offered, because the backend runs there.
2. Choose **Connect**, then generate a password. Note the host, user and password. The user looks like `abc123.root`.
3. In the `backend` folder, run `copy .env .env.online`, then `notepad .env.online`. Set:

```
DB_HOST=the host from TiDB
DB_PORT=4000
DB_USER=the user from TiDB
DB_PASSWORD='the password from TiDB'
DB_SSL=true
```

4. Test the application on this database. The tests use a separate database called `ipm_test`.

```bat
set ENV_FILE=.env.online
npm test
```

Continue only if all 139 tests pass.

5. Create the tables and demo data in the same window. Choose your own password, because the one in the README is public:

```bat
npm run db:setup -- --password=ChooseYourOwn123
set ENV_FILE=
```

To start without demo accounts, use `npm run db:setup -- --no-seed`. Then register in the app, and run this in the SQL Editor of TiDB Cloud: `UPDATE intelligent_project_management.users SET role_id = 1 WHERE email = 'you@example.com';`

**Already online with an older version?** Do not run `db:setup`. Run `npm run db:upgrade` in the same window instead. It keeps your data. Then push the new code, and add `BREVO_API_KEY` and `MAIL_FROM` in Render under ipm-backend, Environment.

## 2. Put the code on GitHub

Create an empty **private** repository. Then, in the project folder (the one that contains `render.yaml`):

```bat
git init
git add .
git status
```

Check that the list has **no** `.env` or `.env.online` file. Then:

```bat
git commit -m "Project platform"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/YOUR-REPOSITORY.git
git push -u origin main
```

## 3. Backend and AI service on Render

1. At <https://dashboard.render.com>, choose **New**, then **Blueprint**, and select your repository. Render reads `render.yaml` and shows two services.
2. Fill in the values it asks for:

| Name | Value |
|---|---|
| `DB_HOST`, `DB_USER`, `DB_PASSWORD` | From TiDB, without quotes |
| `GROQ_API_KEY` | Your Groq key |
| `BREVO_API_KEY` | Your Brevo key. The README shows how to get one |
| `MAIL_FROM` | `IPM Platform <you@gmail.com>`, with the address you confirmed at Brevo |
| `FRONTEND_URL` | `https://example.vercel.app` for now. You change it in step 5 |

3. Apply, and wait until both services are live.
4. Open the backend address with `/health` at the end, for example `https://ipm-backend.onrender.com/health`. You should see `{"status":"ok"}`. Copy the address from Render, because it may have extra letters.

## 4. Frontend on Vercel

1. In `frontend/vercel.json`, replace `YOUR-BACKEND.onrender.com` with the host of your backend. Then run `git commit -am "Set backend address"` and `git push`.
2. At <https://vercel.com/new>, import the repository.
3. Set **Root Directory** to `frontend`. The framework is Vite.
4. Add the environment variable `VITE_SOCKET_URL` with the full backend address, such as `https://ipm-backend.onrender.com`. Leave `VITE_API_URL` out.
5. Deploy, and copy the address of your site.

## 5. Connect the two

In Render, open **ipm-backend**, then **Environment**. Set `FRONTEND_URL` to your Vercel address, with `https://` and without a slash at the end. Save, and let it deploy again.

Open your Vercel address and log in. To test live updates, log in as two people in two browsers, open the same project chat and send a message.

## Limits of the free plans

- **Sleeping:** Render stops a free service after 15 minutes without visitors. The next visit takes about a minute. Before a presentation, open the site and run one AI analysis.
- **Timed jobs:** meeting reminders, deadline reminders, daily summaries, scheduled reports and overdue automations run only while the backend is awake. Emails that waited in the queue are sent when it wakes up.
- **Uploaded files are lost** when the backend sleeps, restarts or is deployed again. The file name stays in the list. Permanent files need a paid disk or a file storage service.
- **Email:** free services cannot use ports 25, 465 and 587, so Gmail SMTP does not work there. Use the Brevo API key, which sends over HTTPS.
- **Hours:** a Render workspace has 750 free hours a month, shared by both services.

## If something goes wrong

| What you see | What to do |
|---|---|
| Nobody can log in, and the address `/api/...` shows a 404 page | Check the backend address in `frontend/vercel.json` and deploy again |
| Pages work, but chat does not update live | `VITE_SOCKET_URL` on Vercel or `FRONTEND_URL` on Render is wrong. After a change on Vercel, deploy again |
| `Could not start` in the Render log | The `DB_` values are wrong. Check for spaces or quotes |
| `The AI service is waking up` | Wait a minute and try again |
| `The AI service refused the request` | `INTERNAL_API_KEY` of the AI service must equal `AI_SERVICE_KEY` of the backend |
