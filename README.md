# IT Hardware Portal — Vercel + PostgreSQL

The IT Hardware Portal from `portal.docx` (the local Express + SQLite
app that runs on `http://127.0.0.1:3000`), converted so it can be
hosted on **Vercel** with its data in **PostgreSQL on Supabase** (free
tier). Same login, same dashboard, same tabs (Dashboard, Hardware
Requests, Deployed Units, Reports, Users, Categories) and the same
Admin / DIT / BIT rules.

- **Login:** `admin` / `admin123`, `dituser` / `admin123`,
  `bituser` / `admin123` — **change all three immediately** (see step 5).
- **Stack:** Express 4 + `pg` + `bcryptjs`, plain HTML/JS frontend
  (the original `views/` + `public/js/`), no build step.
  Vercel hosts the app, Supabase hosts the data — no database runs
  on Vercel.

> ⚠️ **Your local data does not move automatically.** Requests in
> your local `hardware.db` stay on your PC. The Vercel site starts
> empty except for the 3 seed users and the 31 asset categories.
> If you need the old requests carried over, ask and I will write
> a one-time SQLite → PostgreSQL migration — do not copy the
> `.db` file to Vercel, it will not work there.

---

## What changed from the local version (and why)

Vercel runs serverless functions, not a long-running server, so
three things from the local version cannot work there as-is:

| Local version | Vercel version | Why |
|---|---|---|
| SQLite file `hardware.db` | PostgreSQL via `pg` (`lib/db.js`, `supabase/schema.sql`) | Vercel has no persistent local file |
| `express-session` in server memory | HMAC-signed httpOnly cookie, 1-hour expiry (`lib/auth.js`) | Serverless functions share no memory; the cookie carries only the user id, and every request loads the fresh user row from Postgres |
| `multer` disk uploads to `public/uploads/` | `multer` memory storage, photo stored as a data URL in the same `received_photo` / `execution_photo` / `deployment_photo` columns (`lib/upload.js`) | Vercel's disk is ephemeral; "View Receipt" / "View Deployment Photo" links keep working because a data URL opens in the browser |

Other fixes, kept deliberately small:

- **New endpoint `GET /api/branches`** — the local frontend fetched
  `/api/users` to build the branch dropdowns, but that endpoint is
  admin-only, so BIT/DIT users got a 403 and an empty branch list.
  `main.js` and `reports.js` now use `/api/branches` (branch
  code/name only, no user accounts). Admin-only calls to
  `/api/users` are unchanged.
- **`POST /api/logout` now exists** and clears the cookie (the local
  version had no such route, so the frontend's logout POST fell
  through; `GET /logout` still works too).
- **Stats and Deployed Units are now role-scoped.** The local
  version counted / listed *every* branch for every role. Now:
  BIT sees only their own branch, DIT only their assigned
  branches, Admin sees all — same scoping as Hardware Requests.
- **No password in the code.** The old `server.js` had a hardcoded
  session secret; the secret is now the `SESSION_SECRET` env var.
- **Left out on purpose:** the legacy/orphaned files from the local
  project (`public/admin.html`, `depot.html`, `dit.html`,
  `user.html`, `login.html`, `admin.js`, `script.js`,
  `backend/`, `setup-db.js`, `update-db.js`, `Fix-db.js`) are not
  in this project. The live UI is `views/login.html`,
  `views/dashboard.html`, `public/css/style.css` and the 7 live
  JS files, copied verbatim except for the `/api/branches` patch
  above.

Everything else is the same code and the same rules: BIT is
branch-scoped, DIT is view-only within one district and sees only
their assigned branches, Admin creates requests (Ticket No. is
manual, branch comes from BIT accounts), a graded request cannot
be edited, TRF # is required for "For Store Transfer", and a
grade needs timeliness + deployment (1–100) + a comment.

---

## Step-by-step guide: host it on Vercel with a PostgreSQL database

### Step 1 — Create a free Supabase project (the PostgreSQL database)

1. Go to [supabase.com](https://supabase.com) and sign in (or create a free account).
2. Click **New project**, pick a name (e.g. `it-hardware-portal`),
   set a strong **Database Password** — save it somewhere safe —
   and choose a region close to you (e.g. Singapore / Southeast Asia).
3. Wait for the project to finish provisioning (about 1–2 minutes).
   If the dashboard says **Paused**, click **Resume / Restore**
   and wait 1–2 minutes — a paused project is the most common
   reason the connection fails (this happened with the Portfolio
   project on 2026-11-05: the pooler said the tenant was not found).
4. In the Supabase dashboard, go to **Project Settings → Database**.
5. Under **Connection string**, select the **Transaction pooler** tab
   (it uses port **6543** — this is the one to use on Vercel,
   because Vercel is serverless and the pooler handles many short
   connections).
6. Copy the connection string. It looks like:
   `postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`
7. Replace `[YOUR-PASSWORD]` with the database password from step 2.
   This whole string is your `DATABASE_URL`. **Do not paste it in
   chat** — put it straight into Vercel in step 4, or into a local
   `.env` file that is never committed.

You can reuse the Supabase project you already made for the
Portfolio system — the table names do not collide — but a
separate project keeps the two systems' data apart, which is
the safer choice.

### Step 2 — Create the tables (run the schema in Supabase)

1. In the Supabase dashboard, open the **SQL Editor** (left sidebar).
2. Click **New query**.
3. Open `supabase/schema.sql` from this repo, copy its entire contents, and
   paste them into the SQL Editor.
4. Click **Run**. You should see "Success. No rows returned."
5. This creates `users`, `hardware_requests`, `deployed_units`,
   `asset_categories` and `activity_logs`, seeds the 31 asset
   categories, and seeds `admin` / `dituser` / `bituser`
   (all password `admin123` for now).

The app also creates these tables automatically on its first
request, so if you skip this step it still works — but running
the schema is the way to verify the database is reachable
before you deploy.

### Step 3 — Push the code to GitHub

From this project folder, in a terminal:

```bash
git init
git add .
git commit -m "IT Hardware Portal - Vercel + PostgreSQL"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/it-hardware-portal-vercel.git
git push -u origin main
```

(Replace `YOUR-USERNAME` with your GitHub username, and create the
empty repo `it-hardware-portal-vercel` on github.com first.)
Prefer a GUI? Use **GitHub Desktop**: File → Add Local Repository
→ pick this folder → Publish repository.

### Step 4 — Deploy on Vercel

1. Go to [vercel.com](https://vercel.com) and sign in (you can sign in with GitHub).
2. Click **Add New… → Project**.
3. Click **Import** next to your `it-hardware-portal-vercel` GitHub repo.
   (If it is not listed, click **Adjust GitHub App Permissions** and grant
   access to the repo.)
4. **Framework Preset** should show **Other** — leave it. There is
   no build command for this project (no `next build`, no frontend
   build); Vercel runs it as a serverless function via `api/index.js`
   (see `vercel.json`).
5. Expand **Environment Variables** and add these two:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | The Supabase Transaction pooler string from Step 1 |
   | `SESSION_SECRET` | A long random string — generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |

   `SESSION_SECRET` is required in production: if it is missing,
   login returns a 500 error saying so.
6. Click **Deploy**. The first deploy takes 1–2 minutes.
7. When it finishes, Vercel gives you a URL like
   `https://it-hardware-portal-vercel.vercel.app` — that is your live site.
   The URL stays the same across redeploys.

### Step 5 — Test everything, then change the passwords

1. Open your Vercel URL — the login page should appear.
2. Log in as `admin` / `admin123` — the dashboard should load
   with 0 requests and the 31 categories.
3. **Users tab → Add New User → Create BIT User**: branch code
   e.g. `S001`, branch name e.g. `Gentri`. Log out, log in as that
   BIT user — they should see only their own branch.
4. As admin, **Create DIT User**: pick a district (e.g. `South 1`),
   tick the branch you just made. Log in as that DIT user — they
   should see that branch's requests, view-only.
5. As admin, **Hardware Requests → Add New Request**: pick the
   branch, a category, brand/model/serial — submit. The request
   should appear in the branch folder.
6. As the BIT user, open the request → **Received** (upload a
   photo) → **Deploy** (upload a photo). It should move to
   Deployed Units.
7. As admin, **Deployed Units → Add Grade**: timeliness + deployment
   + a comment — the average should calculate, and the request
   should then refuse further edits.
8. **Reports tab**: generate a report and export CSV.
9. **Now change the passwords for real.** Log in as each seed user,
   click the gear icon → change password (8+ characters, no special
   characters — that is the app's own rule). Do the same for any
   BIT/DIT users you created. There is no env-var admin password
   in this project — passwords live in the database, so changing
   them in the app is enough, no redeploy needed.

### Step 6 — Run it locally (optional, for development)

```bash
npm install
cp .env.example .env
# Edit .env and fill in DATABASE_URL and SESSION_SECRET
npm run dev
```

Then open http://localhost:3000 (binds to 127.0.0.1 only, same as
the local version). It uses the **same Supabase database**, so
requests you create locally appear on the live site too. There
is no local SQLite file in this version.

---

## Project structure

```
it-hardware-portal-vercel/
├── README.md
├── package.json                 # scripts: dev / start (no build step)
├── vercel.json                  # rewrites every request to api/index.js
├── .env.example                 # DATABASE_URL, SESSION_SECRET
├── .gitignore
├── server.js                    # local entry point (127.0.0.1:3000)
├── app.js                       # Express app: static files, /api, /, /dashboard, /logout
├── api/index.js                 # Vercel serverless entry point (exports the app)
├── lib/
│   ├── db.js                    # pg Pool (lazy), ensureDb (tables + seeds), logActivity
│   ├── auth.js                  # signed-cookie sessions (10-minute idle timeout), requireAuth / requireAdmin
│   └── upload.js                # multer memory storage, photo → data URL
├── routes/
│   ├── auth.js                  # POST /api/login, POST /api/logout, GET /api/user, GET /api/stats
│   ├── hardware.js              # hardware-requests, deployed-units, dit-branches, reports, bit-stats, grade
│   ├── users.js                 # GET /api/branches, users CRUD (admin), PUT /api/users/profile
│   └── categories.js            # asset-categories CRUD
├── views/
│   ├── login.html               # verbatim from the local version
│   └── dashboard.html           # verbatim from the local version
├── public/
│   ├── css/style.css            # verbatim
│   └── js/                      # main, dashboard, requests, deployed, reports, users, categories
│                                # (verbatim except /api/users → /api/branches in main.js + reports.js)
└── supabase/schema.sql          # tables + 31 categories + 3 seed users (run in Supabase SQL Editor)
```

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Yes | Supabase Transaction pooler string (port 6543). Without it, `/api` calls return 503 with a plain message; the login page still loads. |
| `SESSION_SECRET` | Yes in production | Long random string for signing the login cookie. Required on Vercel; login fails with a clear 500 if it is missing. |

## Notes & limits

- **Tested locally, not yet on live Supabase/Vercel.** The full
  flow (login → create → receive → deploy → grade, plus BIT/DIT
  scoping) was verified against an in-memory PostgreSQL emulation
  (27/27 checks) and the schema was verified the same way. The
  first real test is step 5 above — if the live deploy fails,
  send the exact error message and the step it happened on.
- **Photos are data URLs in the database** (max 5 MB, images only),
  not files. That keeps "View Receipt" / "View Deployment Photo"
  working without a storage service, but photos add to database
  size. For many/large photos, move them to Supabase Storage later
  and store only the URL.
- **Security: 10-minute idle auto-logout, and refresh logs out.**
  If a user does not use the website for 10 minutes, they are
  automatically logged out (warning banner at 9 minutes).
  Activity — mouse, keyboard, click, touch, scroll — slides the
  server-side session expiry forward another 10 minutes, so an
  active user stays logged in. Refreshing the dashboard page
  also automatically logs the user out. Sessions are checked
  against the database on every request, so a changed
  role/branch or a deleted account takes effect immediately.
- **Deployed panel scoping:** BIT users see only deployed items
  they deployed; DIT users see only deployed items of the
  branches they handle; Admin sees all. Enforced server-side in
  `GET /api/deployed-units`.
- **Free tiers:** Vercel Hobby and Supabase Free are enough for
  this app. Supabase free projects pause after inactivity — if
  the site suddenly cannot log in, check the Supabase dashboard
  for "Paused" and resume it (step 1.3).
- **If the pooler says the tenant was not found** (ENOTFOUND, as
  with the Portfolio project): the project is paused, or the
  connection string came from a different project's dashboard
  than the project-ref in the URL. Check the project list in
  Supabase, resume it, and copy the string from that same
  project's Settings → Database.
