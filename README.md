# EduSchedule

Course registration and class scheduling system (System Analysis and Design project).

**Current scope: account access, plus the admin course catalog (Courses, Terms and Sections).** Students cannot register for
sections yet, and there are no rooms, instructors, timetables, conflict checks or pricing.

## What exists

- Login page with two paths: **Sign in** (BBU-provisioned accounts and returning external learners) and **New external learner** (sign up with name, email, password).
- BBU students **cannot self-register**. An admin provisions them at `/admin/students/new`; they receive a one-time temporary password and must change it at first sign-in.
- Only admin-verified BBU student accounts are eligible for the BBU student discount (`isBbuDiscountEligible` in `src/domain/account.ts`). The email address, including a BBU-looking domain, is never used. No discount is calculated.
- **Admin course catalog** (administrators only; start at `/admin`, see [First sign-in as the administrator](#first-sign-in-as-the-administrator)).
  Each list has create and edit pages. Nothing can be deleted.
  - **Courses** (`/admin/courses`): code, English title, optional Khmer title, description and credits (a whole number, 1 or more).
  - **Terms** (`/admin/terms`): code, English name, optional Khmer name, start and end dates (date-only), and a registration window.
    Admins enter the registration times in Cambodia time (`Asia/Phnom_Penh`); they are stored in UTC and shown in Cambodia time.
    Terms may overlap, and the registration window is not tied to the term dates.
  - **Sections** (`/admin/sections`): a course offered in a term, with a section code and a capacity (1 or more). A section starts as a
    **draft** and can be **published** or **cancelled**; a published section can still be **cancelled**. Cancelled is final, and there is no unpublish.
    A draft can change every field; a published section can change its **capacity only** (course, term and section code are locked);
    a cancelled section is read-only. Publishing and cancelling each ask for a second, explicit confirmation. The list can be filtered by term.
- **Student management** (administrators only): a student directory with search, filters and paging, student profiles, department management,
  registration management (add, cancel, change section), a **roster** for every section (`/admin/sections/<id>/roster`, opened from the
  **Roster** button in the sections list: the students registered, with their ID, type and department, and the seats taken), password reset, suspend and reactivate (with a bilingual email that retries and
  is never shown as sent unless it was), an activity log with CSV export, announcements, and a student Notification Center.
  See [docs/student-management.md](docs/student-management.md) for how it works, the settings it needs (email, scheduler, photo
  storage), backups and deployment notes.
- Khmer and English. Khmer is the default language for every visitor (the Project Owner's decision); the Khmer wording is a draft
  awaiting native-speaker review.
- Rate limiting on sign-in, sign-up and change-password (see [Rate limiting](#rate-limiting)).

## Stack

Next.js 16 · TypeScript · PostgreSQL · Prisma 7 · Better Auth · Tailwind CSS 4 · shadcn/ui-style components · next-intl · pnpm.

## Setup

Requires Node 22.18+, pnpm 10, and a PostgreSQL server (16 recommended). Run the commands in this order.

The commands below are written for a POSIX shell (Linux, macOS, WSL). On Windows PowerShell a few of them differ: see
[Windows (PowerShell)](#windows-powershell). Already have the project set up and want the newest commits? See
[Updating an existing checkout](#updating-an-existing-checkout).

1. **Create an empty database.** The app does not create it for you:

   ```bash
   createdb eduschedule
   ```

2. **Install dependencies.** This also generates the Prisma client automatically (see the note below):

   ```bash
   pnpm install
   ```

3. **Create your env file**, then edit it. Set `DATABASE_URL` to the database from step 1 and set `BETTER_AUTH_SECRET` to the output of `openssl rand -base64 32`. Leave `BETTER_AUTH_URL` as `http://localhost:3000` for local work (if the database password contains characters such as `@`, `:`, `/` or `#`,
   write them percent-encoded in `DATABASE_URL`):

   ```bash
   cp .env.example .env
   ```

4. **Apply the migrations:**

   ```bash
   pnpm db:deploy
   ```

5. **Create the first admin.** It prints a temporary password once, so copy it:

   ```bash
   ADMIN_EMAIL=you@example.com pnpm admin:create
   ```

6. **Start the app**, then open exactly <http://localhost:3000> (it redirects to `/km`). Read [Opening the app](#opening-the-app) before using any
   other address:

   ```bash
   pnpm dev
   ```

`admin:create` reads `ADMIN_PASSWORD` (at least 12 characters) from the environment, or generates a random
temporary password, prints it once, and forces a change at first sign-in. No password is hardcoded anywhere.

**About the Prisma client.** The generated client is gitignored, so `pnpm install` runs `scripts/generate-prisma-client.mjs`
(a `postinstall` hook) to create it. Generation never connects to a database, but Prisma's config needs `DATABASE_URL` to be *set*,
so the script supplies a placeholder for that one command when none exists; a fresh checkout or CI job without a `.env` installs fine.
It does nothing, and does not fail the install, if the `prisma` CLI is absent (a production-only install) or if
`PRISMA_SKIP_POSTINSTALL_GENERATE=1` is set. If you install with `--ignore-scripts`, change `prisma/schema.prisma`, or pull a commit that changes
it without running `pnpm install`, run `pnpm db:generate` yourself.

### Opening the app

Open the app at exactly **<http://localhost:3000>**. That address has to match `BETTER_AUTH_URL` in your `.env` (its default is
`http://localhost:3000`).

- **Do not use another address**: not `http://127.0.0.1:3000`, not your computer's network address, and not a forwarded or tunnel URL. The page
  may load, but sign-in and sign-up fail (the server rejects the request as coming from an invalid origin), and the development server also
  refuses to hand its scripts to other host names, so tabs and buttons do nothing. Using another address would need a code change in
  `next.config.ts` (`allowedDevOrigins`) as well as a matching `BETTER_AUTH_URL`, which this README does not cover.
- **Port 3000 must be free.** If another program already uses port 3000, `pnpm dev` normally moves to the next free port (for example 3001) and
  prints that address, and then sign-in fails because `BETTER_AUTH_URL` still names port 3000. Check the address `pnpm dev` prints. Either stop the
  program that uses port 3000 (in PowerShell, `Get-NetTCPConnection -LocalPort 3000` shows the process; `netstat -ano | findstr :3000` is another
  way), or change both together: start with `pnpm dev -p 3001`, set `BETTER_AUTH_URL=http://localhost:3001` in `.env`, and open that address.
- **Restart after changing `.env`.** Stop `pnpm dev` with Ctrl+C and start it again.

### First sign-in as the administrator

1. Run `pnpm admin:create` (step 5 above). If the script generated the password, it prints it **once**: copy it. If you set `ADMIN_PASSWORD`
   yourself, no password is printed, you sign in with the password you chose, and you are not asked to change it.
2. Start the app and open <http://localhost:3000>. It opens in Khmer; use the language buttons in the header (ខ្មែរ / English) or open `/en` for English.
3. On the **Sign in** tab, enter the administrator's email and the password.
4. If the password was generated, the app takes you straight to **Set a new password**. Enter the temporary password as the current password,
   choose a new password of at least 12 characters, confirm it and save. You land on the **Administration** dashboard (administrators always do after signing in; students land on **My account**).
5. The dashboard shows counts of students, courses, sections, registrations and seats, quick actions for adding a student, course, term or section,
   and the most recent sections. The menu on the left leads to Courses, Terms, Sections and Students (add a BBU student); **My account** is at the
   foot of the menu.
6. Fill in the catalog in this order: at least one **Course**, then one **Term**, then a **Section**. The section form picks a course and a term,
   so it cannot be used until both exist. A new section is a draft; choose **Publish** when it is ready.

### Updating an existing checkout

Use this when the project is already set up and new commits have arrived (for example, to get the admin catalog).

Before you start, `git status` should show no uncommitted edits to files that Git tracks. Untracked files of your own do not block a pull. If you
edited a tracked file such as `prisma/schema.prisma`, `git pull` stops and says so: keep a copy of your change, then commit or discard it before
pulling. Also make sure you are on the branch that has the new commits (`git checkout <branch-name>` switches to it).

> **Safety warning: check `DATABASE_URL` before `pnpm db:deploy`.** `pnpm db:deploy` changes the database that `DATABASE_URL` points to. Before you
> run it, open `.env` and confirm that `DATABASE_URL` names the local database you intend to update (the database name is the last part of the
> URL, after the final `/`). Do not run it if that URL points to a database you do not recognise or one that belongs to someone else. Also check
> that your shell has no `DATABASE_URL` of its own: an environment variable that is already set takes precedence over `.env`.

Then run these in order. Stop a running `pnpm dev` with Ctrl+C first. The git and pnpm commands are the same in PowerShell, cmd and a POSIX shell:

```bash
git fetch origin
git pull
pnpm install
pnpm db:deploy
pnpm dev
```

| Step | Why it comes in this order |
|---|---|
| `git pull` | Brings the new code, the new schema and the new migration. |
| `pnpm install` | Regenerates the Prisma client from the new schema (through the `postinstall` hook). The generated client is not in Git, so without this step the app does not know the new tables and fails. If you skip installing, run `pnpm db:generate` instead. |
| `pnpm db:deploy` | Run it only after you have checked `DATABASE_URL` (see the warning above). Creates the new tables in your database. It applies only the migrations your database does not have yet and does not touch existing rows. |
| `pnpm dev` | Restart it. A server that was already running keeps the old client in memory. |

New commits can also add settings: compare your `.env` with `.env.example`.

If `pnpm db:deploy` reports that your database's migration history differs from the project's, or that a migration failed, stop. Do not run
`prisma migrate reset` (it erases the data in that database), and do not use `pnpm db:migrate` on a database whose data you want to keep. Ask
whoever maintains the project.

### Windows (PowerShell)

> **Not verified on Windows.** Everything in this README was run on Linux. The Windows alternatives below come from the documented behaviour of
> each tool; they have not been run on Windows, nor on a project folder whose path contains a space (such as `C:\Users\Your Name\...`). The
> `postinstall` script starts Node without a shell, so a space in the path is not expected to break it.

| In this README (POSIX shell) | In PowerShell |
|---|---|
| `createdb eduschedule` | See "Creating the database" below. |
| `cp .env.example .env` | `Copy-Item .env.example .env` |
| `openssl rand -base64 32` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` (works wherever Node is installed; paste the output as `BETTER_AUTH_SECRET`) |
| `ADMIN_EMAIL=you@example.com pnpm admin:create` | `$env:ADMIN_EMAIL = "you@example.com"` and then `pnpm admin:create`. The variable lasts for that PowerShell window only. Alternatively put `ADMIN_EMAIL=you@example.com` in `.env`: the script reads `.env` too, on every system. |
| `TEST_DATABASE_URL=postgresql://... pnpm test:integration` | `$env:TEST_DATABASE_URL = "postgresql://..."` and then `pnpm test:integration` |

**Creating the database.** `createdb` works as written only if PostgreSQL's `bin` folder is on your `PATH`, which is often not the case on Windows.
Otherwise call `psql` by its full path (adjust the version number and user to your installation):

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE eduschedule;"
```

or create it in pgAdmin (right-click **Databases**, then **Create**, then **Database...**) with the name `eduschedule`.

**Tools.** You need Node 22.18 or newer and pnpm 10 (for example `npm install -g pnpm@10`; `corepack enable` is another route and may need an
administrator terminal).

### Optional settings

| Variable | Purpose |
|---|---|
| `TRUSTED_PROXY_HEADER` | A header your platform **sets and overwrites** with the real client IP (single value). Used only for per-IP rate limits. **Unset by default.** See [Rate limiting](#rate-limiting). |
| `TRUSTED_PROXY_HOPS` | How many of **your own** proxies append to `x-forwarded-for`; the Nth entry from the right is used. **Unset by default.** Set at most one of the two settings; setting both stops the app at startup. |
| `BBU_STUDENT_ID_PATTERN` | Regular expression a BBU student ID must match **in full** (do not write `^` or `$`). **Unset by default: no BBU ID format is assumed** until the Project Owner confirms the real format. An invalid expression stops the app at startup. |
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `RESEND_API_KEY`, `SUPPORT_CONTACT` | The suspension and password-reset emails. **Production must set `EMAIL_PROVIDER` explicitly** (`resend`, or `none` on purpose); `resend` also needs `EMAIL_FROM`, `RESEND_API_KEY` and `SUPPORT_CONTACT`, or the server will not start. With `none` nothing is sent and each email is recorded as failed, never as sent, with a warning in the log and on the admin screen. See [docs/email.md](docs/email.md). |
| `JOBS_SECRET` | At least 32 characters. Turns on `POST /api/jobs/run` for a scheduler (retry emails, publish and expire announcements, remove notifications older than 90 days). **Unset by default: the endpoint is off.** |
| `STUDENT_PHOTO_DIR` | Where student profile photos are stored. Default `./storage/student-photos`. **Must be persistent storage in production** and part of the backups. |

Khmer is the default language for **all** visitors, regardless of browser language. English is always one click away
(language switcher, or `/en/...` URLs). Configured in `src/i18n/routing.ts`.

## Rate limiting

Guesses against sign-in, sign-up and change-password are limited. The implementation is in `src/server/rate-limit/`; the limits are in
one documented file, `src/server/rate-limit/policy.ts`.

| Bucket | Default limit | Notes |
|---|---|---|
| Sign-in, per account (email) | 10 failures / 15 min | Strict. Header spoofing cannot bypass it. A locked account also refuses the correct password until the window ends. |
| Sign-in, per trusted client IP | 200 failures / 10 min | Generous on purpose, so many students on one campus Wi-Fi are not locked out together. |
| Sign-up, per trusted client IP | 20 / hour | One shared bucket of 100 / hour when the IP is unknown. |
| Change password, per signed-in user | 5 failures / 15 min | Covers both the HTTP route and the in-app form. |

How it works:

- **Failures are counted, not requests.** Each attempt is counted atomically *before* it runs, so parallel guesses cannot slip past a
  check, and a successful sign-in hands its count back. Students signing in correctly consume no budget.
- **Counters are shared.** They live in PostgreSQL and are updated with a single atomic statement, so they are correct across any number of
  app instances and survive restarts. (They reuse the existing `verification` table, keyed by `rate-limit:` ids, to avoid a schema change;
  a dedicated table is a possible follow-up.) Ids are keyed hashes: no email address or IP address is stored.
- **A client IP is used only if you say where it comes from.** Nothing is trusted by default, because anyone can send their own
  `x-forwarded-for`, and Next.js fills that header from the socket only when it is *absent*. With no setting, IP limits are off and
  only the per-account limits apply. Choose one, according to how requests really reach the app:
  - `TRUSTED_PROXY_HEADER=<name>` when your platform sets a header and overwrites any client-supplied value. Check your platform's
    documentation for the header name (for example, Cloudflare documents `CF-Connecting-IP`).
  - `TRUSTED_PROXY_HOPS=<n>` when you run `n` proxies of your own that each append to `x-forwarded-for`.

  Addresses are validated, IPv4-mapped IPv6 is folded to IPv4, and IPv6 is grouped by its /64 prefix. The deployment target is not decided yet,
  so no default is assumed.
- **Fails closed.** If the counter store is unreachable, the request fails instead of skipping the limit.

## Checks

```bash
pnpm lint && pnpm typecheck
pnpm test                                                        # unit tests: no database needed
TEST_DATABASE_URL=postgresql://.../eduschedule_test pnpm test:integration
E2E_DATABASE_URL=postgresql://.../eduschedule_e2e pnpm test:e2e
```

Integration and E2E tests need their own **empty databases**, created beforehand, because the suites wipe them. They refuse to run
unless the database name ends in `_test` / `_e2e`:

```bash
createdb eduschedule_test
createdb eduschedule_e2e
```

The integration suite and the E2E setup also apply the migrations (`prisma migrate deploy`) to those databases.

**Playwright browser.** E2E tests need Chromium. Either download the one Playwright expects (needs network access):

```bash
pnpm exec playwright install chromium
```

or point the tests at a Chromium you already have, with `PW_CHROMIUM_PATH=/path/to/chromium`.

E2E runs against `next dev` only; a browser login against a production build (`next start`, which uses `Secure` cookies) is not covered by the tests.

**Windows.** Set the variable first in PowerShell (see [Windows (PowerShell)](#windows-powershell)), then run the command. Lint, typecheck and the
unit tests are expected to work unchanged, but **none of the checks has been run on Windows, and the E2E tests in particular are unverified there**:
their setup (`tests/e2e/global-setup.ts`) starts `pnpm` as a child process without a shell, which may fail on Windows, where `pnpm` is usually
`pnpm.cmd`. If `pnpm test:e2e` fails at startup on Windows, run it in WSL. Running the app (`pnpm dev`) is not affected.

## Known limitations and production follow-ups

These are deliberate scope decisions for the demo, not oversights. "Project Owner" means the person who makes the final decisions about the
requirements.

1. **External learners' email addresses are not verified** (the Project Owner deferred this for the demo). Anyone can register an
   address they do not own. Before production: add email verification (Better Auth supports it; an email
   provider is needed) and require a verified email before an external learner can register for or pay for anything.
2. **No admin "upgrade to BBU" flow yet** (the Project Owner deferred this for the demo). If an external learner already registered an
   email, provisioning a BBU account for that email fails with "an account with this email already exists", and the
   admin must use a different email. A future upgrade action must, because external emails are unverified,
   revoke the account's sessions and force a password reset (or require a verified email), otherwise someone who
   registered another person's address would keep access to a verified BBU account. It must run in one
   transaction, be written to an audit log, and rely on the existing database `CHECK`s.
3. **BBU student ID format is not enforced** until the Project Owner provides it (see `BBU_STUDENT_ID_PATTERN`).
   **No case-normalization rule is assumed** until the Project Owner provides the official one: IDs are stored exactly as
   entered (surrounding spaces trimmed) and compared exactly, so `bbu-1` and `BBU-1` would currently be two different IDs.
4. **Forgotten-password reset is not built.** Passwords are changed only while signed in.
5. The Khmer wording is a draft awaiting native-speaker review.
6. **Rate-limiting residual risks.** (a) Anyone who can guess an email can lock that account for up to 15 minutes; that is the usual cost of
   account lockout. (b) With no `TRUSTED_PROXY_*` setting, one attempt per account across many accounts (password spraying) is not limited
   per IP, so configure the trust setting for any real deployment. (c) Other Better Auth endpoints are not rate limited by the app.
7. **Temporary passwords do not expire**, and there is no admin "re-issue" action yet. Accounts cannot be deactivated and there is no audit log.
8. **Section capacity is not checked against enrollment (future work).** There is no enrollment yet, so an admin can lower a
   published section's capacity to any value of 1 or more. Whether an admin may lower it below the number of students already
   enrolled is an open decision for the Project Owner; the recommended rule, still to be confirmed, is to refuse it. The check
   has to be added when enrollment is built.
9. **The section lifecycle rules live in application code, not in the database.** The allowed status changes (draft to published or
   cancelled, published to cancelled; cancelled is final; no unpublish) and the lock on a published section's course, term and code
   are enforced by `src/features/catalog/sections.ts` and pinned by tests. Of these lifecycle rules the database enforces only one:
   a published section must have a publish time (`section_published_at_chk`). The database still enforces its other rules for
   sections, as for every table (capacity of at least 1, non-blank codes, a unique section code per course and term, and foreign
   keys). A direct write to the database can bypass the lifecycle rules; a trigger would close that gap but needs a migration.
10. **A cancelled section records no cancellation time or reason.** Only the last-updated time hints at when. Adding either needs a migration.
11. **Courses, terms and sections cannot be deleted** (cancel a section instead), and a course cannot be archived or retired.
    The admin lists are not paginated.

## Security notes

- Passwords are hashed by Better Auth (scrypt, per-password salt); plaintext is never stored or logged.
- A client can never set its own role, student type, BBU student ID or verification time.
- The database enforces the same rules with `CHECK` constraints (see the migration).
- Rate limiting is the app's own shared, PostgreSQL-backed limiter (see [Rate limiting](#rate-limiting)). Better Auth's built-in limiter is
  turned off: it is in-memory and per-instance, and it trusted a client-supplied `x-forwarded-for`.
- Minimum password length is 12 (one constant, `MIN_PASSWORD_LENGTH` in `src/features/auth/schemas.ts`, used by the forms, the server actions and Better Auth).
