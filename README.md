# EduSchedule

Course registration and class scheduling system (System Analysis and Design project).

**Current scope:** account access; the admin course catalog (courses, terms, classrooms, instructors and sections, with optional weekly meetings);
student management; student course registration and cancellation; schedule-conflict detection; a student timetable;
class materials (links); notifications and announcements; and admin reports and analytics. Khmer and English throughout.

**Not built, on purpose:** waitlists, payments or prices (a student's account shows whether they are eligible for the BBU discount,
but no price or discount is calculated), prerequisites and credit limits. What is deferred or still missing is listed under
[Known limitations](#known-limitations-and-production-follow-ups); read it before treating any part of this project as
production-ready.

## Documentation

| Document | What it covers |
|---|---|
| [docs/registration-decisions.md](docs/registration-decisions.md) | The approved registration rules (one active registration per course per term, windows, cancellation, capacity) and where each one is implemented |
| [docs/student-management.md](docs/student-management.md) | Student directory and profiles, suspension, password reset, the activity log, announcements and notifications, photos, the scheduler, backups |
| [docs/email.md](docs/email.md) | The two security emails, Resend setup, retries |
| [docs/demo.md](docs/demo.md) | Showing the system: loading demo data into an empty database, and a ten-minute script (Khmer and English) |
| [docs/attendance-and-scores.md](docs/attendance-and-scores.md) | Attendance codes, score weights, every calculation, who sees what, and what we assumed |
| [docs/reports.md](docs/reports.md) | The admin reports: what every number means, filters, charts and the CSV exports |

## What exists

- Login page with two paths: **Sign in** (BBU-provisioned accounts and returning external learners) and **New external learner** (sign up with name, email, password).
  `PUBLIC_SIGN_UP="off"` closes the second one: the form is hidden and the server refuses the request. Administrators can still add external learners.
- BBU students **cannot self-register**. An admin provisions them at `/admin/students/new`; they receive a one-time temporary password and must change it at first sign-in.
- Only students verified as BBU students are eligible for the BBU student discount (`isBbuDiscountEligible` in `src/domain/account.ts`): verified by an administrator, or, when it is turned on, by a code sent to their school email. An address that only looks like a BBU address never counts. No discount is calculated.
- **School email verification** is off until `BBU_EMAIL_VERIFICATION="on"` is set: see [docs/student-management.md](docs/student-management.md#verifying-a-bbu-student-by-school-email).
- Three roles: **administrator**, **student** (a BBU student or an external learner) and **instructor**. An account has one role. All administrators have the same permissions. Every
  administrator page, action and export re-checks the role in the database; the redirect for signed-out visitors is only a first layer.
- **Instructors who have an account** land on **My teaching** (`/teaching`): their weekly timetable, their sections and, for each section, the
  students registered in it now (name, student ID and department; no contact details and no photos). From **My account** they manage their own
  profile photo and password. They see only **published** sections that
  have them as the instructor; anyone else's section is a 404. On a section they keep the **attendance and scores**
  and the **class materials** (next items); they can change nothing else, and the pages open nothing that belongs to administrators or students. The rules are in `src/features/teaching/teaching.ts`.
- **Attendance and scores** (`/teaching/sections/<id>/attendance` and `/grades`; the same for administrators under `/admin/sections/<id>`): the BBU
  attendance sheet (codes 1, A, P, L, D, Q for each class), scores with weights that can be changed for each section, totals, warnings for
  students at risk, and a CSV file. A student sees only their own at `/registrations/results`. The rules and what we assumed are in
  [docs/attendance-and-scores.md](docs/attendance-and-scores.md). It needs its migration (`20261223180000_attendance_grades`); until
  `pnpm db:deploy` has run, these pages say so and every other page works as before.
- **Class materials**: links (title, `https://` address, type, optional note; at most 30 per section) that the section's instructor adds, edits
  and removes on its class page, and administrators on the section's edit page. A student sees them on the section's page only while they have
  an active registration in it. The server checks this on every request (`src/features/materials/materials.ts`). They are links, not files:
  who can open the file itself is set where it is stored, for example in Google Drive. The feature needs its migration
  (`20261223150000_section_materials`); until `pnpm db:deploy` has run, nothing of it is shown to students and instructors and every page works as before.
- **Admin course catalog** (administrators only; start at `/admin`, see [First sign-in as the administrator](#first-sign-in-as-the-administrator)).
  Each list has create and edit pages. Nothing can be deleted.
  - **Courses** (`/admin/courses`): code, English title, optional Khmer title, description and credits (a whole number, 1 or more), and an
    optional poster (one of the built-in photos, or an uploaded picture that is converted before it is stored).
  - **Terms** (`/admin/terms`): code, English name, optional Khmer name, start and end dates (date-only), and a registration window.
    Admins enter the registration times in Cambodia time (`Asia/Phnom_Penh`); they are stored in UTC and shown in Cambodia time.
    Terms may overlap, and the registration window is not tied to the term dates.
  - **Classrooms** (`/admin/classrooms`): a room name or number, an optional building and an optional number of seats (for information only: it
    does not limit a section's capacity). The same name cannot be used twice in one building. A classroom that is no longer used is made
    **inactive**: classes that have it keep it, and no other class can choose it.
  - **Instructors** (`/admin/instructors`): a name as students should see it, and an optional email address that students do not see. The
    same name can be used twice only when the email addresses differ. An instructor who no longer teaches is made **inactive**: sections that
    have them keep them, and no other section can choose them. An instructor with an email address can be given an **account** on the same
    page: a one-time temporary password, a reset, and sign-in turned off (every device is signed out) or on again.
  - **Sections** (`/admin/sections`): a course offered in a term, with a section code, a capacity (1 or more), an optional instructor (from
    the list, or a name typed by hand) and optional weekly meetings (see the "Schedules, conflicts and the timetable" item below).
    A section starts as a **draft** and can be **published** or **cancelled**; a published section can still be **cancelled**. Cancelled is final,
    and there is no unpublish. A draft can change every field. A published section can change its **capacity**, its **instructor** and the
    **room and building** of its meetings; its course, term and section code are locked, and so are its meeting days and times, except that a
    published section with **no meetings yet** can be given its first schedule once. A capacity can never be set below the number of active
    registrations. A cancelled section is read-only. Publishing and cancelling each ask for a second, explicit confirmation. The list can be
    filtered by term.
- **Student management** (administrators only): a student directory with search, filters and paging, student profiles, department management,
  registration management (add, cancel, change section), a **roster** for every section (see "Student registration" below), a system-generated, unchangeable **student ID** for every student (`EDU-BBU-YYYY-NNNNNN` or `EDU-EXT-YYYY-NNNNNN`) with an optional separate University ID, password reset, suspend and reactivate (with a bilingual email that retries and
  is never shown as sent unless it was), an activity log with CSV export, announcements, and a student Notification Center. Students, instructors and administrators manage their own **profile photo** (students from **Profile**, the others from **My account**) (upload with a preview, change, remove; JPG, PNG or WebP up to 4 MB, no approval needed), and the photo shows in the top bar and wherever the person is listed.
  See [docs/student-management.md](docs/student-management.md) for how it works, the settings it needs (email,
  scheduler), backups and deployment notes.
- **Student registration** (students; administrators can act for them):
  - **Browsing** (`/sections`, `/sections/<id>`): published sections only, grouped by term, each with its seats left and the term's registration
    state (not open yet, open, closed). The page opens on the newest term whose registration window is open (all terms when none is open); the
    term filter picks one term or all of them. A search box finds a course code, a title (either language) or an
    instructor's name, and the list can be filtered by day, part of the day (by when a class starts) and instructor. Courses have no department, so
    there is no department filter.
  - **Registering** has three visible steps on the section's page: the chosen class, a check (seats, dates and clashes; it writes nothing), and the
    confirmation. Confirming applies every rule again, so the check is only a preview. A student registers themself while the term's
    registration window is open (opens inclusive, closes exclusive; the exact Cambodia times are shown). The server checks everything in one locked transaction: the account is a student who has replaced any temporary
    password and is not suspended; the section is published; the window is open; the student is not already in this section or in another
    section of the same course in the same term; a seat is free; and the section does not overlap another of the student's classes. No approval
    step is needed.
  - **Cancelling.** A student can cancel until the registration window closes; after that only an administrator can. A cancelled registration is kept
    as history (who cancelled, when and why) and is never deleted; registering again creates a new record. Students see their registrations at
    `/registrations`.
  - **Administrators** add, cancel and change a student's section from the student's profile (the **Registrations** tab). They may register a student
    after the window has closed, but they can never bypass the capacity, duplicate-registration or schedule-conflict rules, and the section must be
    published. A section change cancels the old registration and creates the new one in a single transaction.
  - **Section roster** (`/admin/sections/<id>/roster`, administrators only). It is opened from the **Roster** button on each section in the sections
    list, or from **View roster** on the section's own page; **Section settings** on the roster leads back to the section. It shows the course, term,
    section code, instructor and status, the capacity, the active registrations and the seats left, and a table of the students registered in the section:
    student ID, name (a link to the student's profile), student type, department (the student's current one), status and the registration date. Cancelled
    registrations are listed separately below, as history with the reason and the date, and are never counted as active. A draft or cancelled section
    shows no seats left, because it has no seats to fill. The page shows no email address or other private detail, is read-only, and has no paging or
    export. A section that does not exist gets a "not found" page.
  - **Cancelling a section** cancels all of its active registrations in the same transaction (the history is kept, with the reason "section
    cancelled") and notifies those students in the app.
  - Section locks and a per-student lock make simultaneous requests safe: two students cannot take the last seat, and one student cannot end up
    in two overlapping classes. The rules are in [docs/registration-decisions.md](docs/registration-decisions.md).
- **Schedules, conflicts and the timetable.**
  - A section can have up to 14 weekly **meetings**: a day (Monday to Sunday), a start and an end time (Cambodia time, no dates), and an optional
    place: a **classroom** from the list, or a room and building typed by hand. A section with no meetings has "no fixed time". Administrators set them in the section form.
  - **Conflict detection.** Registering is refused when the section's meetings overlap one of the student's other active registrations in the same
    term. Classes that only touch (09:00 to 10:30 and 10:30 to 12:00) are fine, and a section with no meetings never conflicts. The rule applies to a
    student's own registration, to an administrator's registration and to an administrator's section change; an administrator cannot bypass it.
    When a published section is given its first schedule, every student already registered in it is checked too, and the save is refused if
    anyone would be in two places at once. The message names the course and the time that clash.
  - **One classroom, one class at a time.** Saving a section is refused when one of its classrooms is already used by another section at an
    overlapping time on the same day, while both terms are running (terms may overlap, so their dates are compared). The message names the class
    that has the classroom. Drafts hold their classrooms too, and cancelling a section frees them. Changing a term's dates is refused when it would
    cause such a clash. Simultaneous saves are safe: the classroom is locked while it is checked. A place **typed by hand is never checked**, because
    two spellings can mean one room. The rule is in `src/features/catalog/classroom-booking.ts`.
  - **One instructor, one class at a time.** The same rule for people: saving a section, or changing a term's dates, is refused when its
    instructor already teaches another section at an overlapping time while both terms are running. The message names that class. A name **typed
    by hand is never checked**, because two spellings can mean one person. The rule is in `src/features/catalog/instructor-booking.ts`, and what
    both rules share (who must check, and the order of the locks) is in `src/features/catalog/booking.ts`.
  - **Timetable** (`/timetable`): a student's own active registrations in published sections, as a Monday-to-Sunday week, with term and week
    navigation; sections with no fixed time are listed apart. It shows the weekly pattern only: there are no one-off dates or exceptions.
- **Notifications and announcements.** Students have a Notification Center (`/notifications`, with a bell and unread count, in the app only, kept 90
  days). Registration events (registered, cancelled, section changed, section cancelled) and account events create notifications. Administrators
  can also publish announcements (draft, scheduled, published, archived) to all students, BBU students, external learners and/or departments.
  Only two emails exist, account suspension and password reset: see [docs/email.md](docs/email.md). Scheduled announcements, email retries and
  the 90-day clean-up need a scheduler: see [docs/student-management.md](docs/student-management.md).
- **Reports and analytics** (`/admin/reports`, administrators only): enrollment, seat utilization and registration trends for a term or all terms,
  filtered by student type, department and course. KPI tiles, charts (each with a table view), terms compared, enrollment by course, a section
  table, and three CSV exports that hold counts only. Read-only. What every number means is in [docs/reports.md](docs/reports.md).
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

To look around with sample data instead of an empty catalog, use `pnpm demo:seed` on a separate, empty database: see [docs/demo.md](docs/demo.md).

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
   choose a new password of at least 12 characters, confirm it and save. You land on the **Administration** dashboard (administrators always do after signing in; students land on **My account** and instructors on **My teaching**).
5. The dashboard shows counts of students, courses, published sections, active registrations, seats and terms, a link to **Reports**, quick actions for
   adding a student, course, term or section, and the most recent sections. The menu on the left leads to Dashboard, Reports, Courses, Terms,
   Classrooms, Sections, Students, Instructors, Departments, Announcements and Activity; **My account** is at the foot of the menu.
6. Fill in the catalog in this order: at least one **Course**, then one **Term**, then a **Section**. The section form picks a course and a term,
   so it cannot be used until both exist. A new section is a draft; add its weekly days and times if it has a fixed schedule, and choose **Publish** when it is ready. Then add
   students (**Students**, add a BBU student; external learners sign up themselves). They can register once the section is published and the
   term's registration window is open.

### Updating an existing checkout

Use this when the project is already set up and new commits have arrived (for example, to get a new feature).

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

> **Verified on Windows 11 (PowerShell).** The project has been developed and tested on Windows 11, in a project folder whose path contains a space
> (such as `C:\Users\Your Name\...`): `pnpm dev`, the migrations, lint (`eslint .`), typecheck (`tsc --noEmit`) and the unit, integration and E2E tests
> all run there. The shell alternatives in the table below were not each run separately; they come from the documented behaviour of each tool.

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
| `BBU_STUDENT_ID_PATTERN` | Regular expression a BBU student's official University ID must match **in full** when one is entered (the field is optional) (do not write `^` or `$`). **Unset by default: no BBU ID format is assumed** until the Project Owner confirms the real format. An invalid expression stops the app at startup. |
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `RESEND_API_KEY`, `SUPPORT_CONTACT` | The suspension and password-reset emails. **Production must set `EMAIL_PROVIDER` explicitly** (`resend`, or `none` on purpose); `resend` also needs `EMAIL_FROM`, `RESEND_API_KEY` and `SUPPORT_CONTACT`, or the server will not start. With `none` nothing is sent and each email is recorded as failed, never as sent, with a warning in the log and on the admin screen. See [docs/email.md](docs/email.md). |
| `JOBS_SECRET` | At least 32 characters. Turns on `POST /api/jobs/run` for a scheduler (retry emails, publish and expire announcements, remove notifications older than 90 days). **Unset by default: the endpoint is off.** |

Khmer is the default language for **all** visitors, regardless of browser language. English is always available
(the language buttons on the sign-in page, the profile menu in the top bar once signed in, or `/en/...` URLs). Configured in `src/i18n/routing.ts`.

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
pnpm build                                                       # production build: needs the same .env values, but no running database
```

What the three test suites cover:

| Suite | Needs a database | Covers |
|---|---|---|
| Unit (`tests/unit`) | No | The pure rules (registration, schedules and conflicts, reports), input validation, and that every message exists in both Khmer and English |
| Integration (`tests/integration`) | `eduschedule_test` | The data layer on real PostgreSQL: constraints, the registration rules, concurrent requests, authorization, section and term rules, the section roster, the reports and the CSV export route |
| End-to-end (`tests/e2e`) | `eduschedule_e2e` | Real browser flows in English and Khmer at phone, tablet and desktop widths: sign-in, the catalog, registration, the timetable, student management, the section roster, access control, reports and exports |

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

E2E runs against `next dev` only (on port 3100); a browser login against a production build (`next start`, which uses `Secure` cookies) is not
covered by the tests. **Stop `pnpm dev` before running the E2E tests**: the suite starts its own Next.js dev server in this project folder, and Next.js
refuses to start a second one there. Start `pnpm dev` again afterwards.

**Windows.** Set the variable first in PowerShell (see [Windows (PowerShell)](#windows-powershell)), then run the command. The lint, typecheck, unit,
integration and E2E checks have all been run on Windows 11 (see the note there). The E2E setup (`tests/e2e/global-setup.ts`) starts `pnpm` through
`cmd.exe` on Windows, because `pnpm` is a `pnpm.cmd` shim there. If `pnpm test:e2e` still fails at startup, run it in WSL. Running the app
(`pnpm dev`) is not affected.

## Known limitations and production follow-ups

These are deliberate scope decisions for the demo, not oversights. "Project Owner" means the person who makes the final decisions about the
requirements. Not built, on purpose: waitlists, payments or prices, prerequisites and credit limits.

1. **External learners' email addresses are not verified** (the Project Owner deferred this for the demo). Anyone can register an
   address they do not own. On a public site, close sign-up with `PUBLIC_SIGN_UP="off"` until this is solved. Before production: add email verification (Better Auth supports it; an email
   provider is needed) and require a verified email before an external learner can register for or pay for anything.
2. **No admin "upgrade to BBU" flow yet** (the Project Owner deferred this for the demo). If an external learner already registered an
   email, provisioning a BBU account for that email fails with "an account with this email already exists", and the
   admin must use a different email. A future upgrade action must, because external emails are unverified,
   revoke the account's sessions and force a password reset (or require a verified email), otherwise someone who
   registered another person's address would keep access to a verified BBU account. It must run in one
   transaction, be written to an audit log, and rely on the existing database `CHECK`s.
3. **The University ID (the official BBU student ID) format is not enforced** until the Project Owner provides it (see `BBU_STUDENT_ID_PATTERN`).
   **No case-normalization rule is assumed** until the Project Owner provides the official one: IDs are stored exactly as
   entered (surrounding spaces trimmed) and compared exactly, so `bbu-1` and `BBU-1` would currently be two different IDs.
4. **Passwords are reset by an administrator only.** An administrator can reset a student's password: a one-time temporary password is shown once,
   the student's sessions are ended, the student must change it at the next sign-in, and a bilingual email is queued (see
   [docs/email.md](docs/email.md)). There is **no self-service "forgotten password"** (the sign-in page says to contact an administrator), and no menu link to change a password later; a signed-in
   user can open `/change-password` directly.
5. The Khmer wording is a draft awaiting native-speaker review.
6. **Rate-limiting residual risks.** (a) Anyone who can guess an email can lock that account for up to 15 minutes; that is the usual cost of
   account lockout. (b) With no `TRUSTED_PROXY_*` setting, one attempt per account across many accounts (password spraying) is not limited
   per IP, so configure the trust setting for any real deployment. (c) Other Better Auth endpoints are not rate limited by the app.
7. **Temporary passwords do not expire.** An administrator can reset a password again at any time. Student accounts can be suspended and
   reactivated but not deleted, and what administrators do to students (including registrations) is in the activity log. **Changes to courses,
   terms, classrooms, instructors and sections (publishing, cancelling, editing) are not logged.**
8. **Some rules live in application code, not in the database.** The section lifecycle (draft to published or cancelled; cancelled is final; no
   unpublish), the lock on a published section's course, term, code and meeting days and times, the registration rules for the window, capacity
   and schedule conflicts, the rules that a classroom holds, and an instructor teaches, one class at a time, and the rule that a section's own meetings do not overlap are enforced by the application and pinned by tests.
   The database enforces its other rules (for example a published section must have a publish time, capacity of at least 1, a day from 1 to 7, an
   end time after the start time, one active registration per student per course per term and per section, and foreign keys). A direct write to the database can
   bypass the rules that live in code; triggers would close that gap but need a migration.
9. **A cancelled section records no cancellation time or reason** on the section itself. Each registration it cancelled does record when, with the
   reason "section cancelled". Adding the section's own record needs a migration.
10. **Courses, terms, classrooms, instructors and sections cannot be deleted** (cancel a section, make a classroom or an instructor inactive), and a course cannot be archived or retired. The admin lists for
    courses, terms, classrooms, instructors and sections are not paginated or searchable (the student directory, the activity log, announcements and reports are).
11. **Rooms and instructor names typed before the lists existed stay as text** and are not checked for double booking until an administrator
    picks the classroom or the instructor in the section form. **An instructor cannot plan classes**: apart from attendance, scores and
    materials they cannot change anything about a class, and they receive no notifications. Creating, resetting and turning off their accounts is not logged.
12. **Timetable and schedules are weekly patterns.** There are no one-off dates, holidays or per-date exceptions, and no calendar or print export.
    Student browsing has a term filter only.
13. **Email and scheduling depend on outside services.** Real email delivery has not been verified (the tests use a mocked provider), and nothing runs
    in the background without a scheduler calling `POST /api/jobs/run` (see [docs/student-management.md](docs/student-management.md) and
    [docs/email.md](docs/email.md)).
14. **The reports show the current state**: a student's department is the one they have now (history is not reconstructed), and a section change
    counts as a move, not a cancellation. See [docs/reports.md](docs/reports.md).
15. **There is no automated pipeline** (no CI configuration, accessibility test or load test). The checks above are run by hand.

## Security notes

- Passwords are hashed by Better Auth (scrypt, per-password salt); plaintext is never stored or logged.
- A client can never set its own role, student type, University ID, EduSchedule student ID or verification time. The EduSchedule ID is assigned by the database and the database refuses any change to it.
- The database enforces the same rules with `CHECK` constraints (see the migration).
- Rate limiting is the app's own shared, PostgreSQL-backed limiter (see [Rate limiting](#rate-limiting)). Better Auth's built-in limiter is
  turned off: it is in-memory and per-instance, and it trusted a client-supplied `x-forwarded-for`.
- Minimum password length is 12 (one constant, `MIN_PASSWORD_LENGTH` in `src/features/auth/schemas.ts`, used by the forms, the server actions and Better Auth).
- Every administrator page, server action and API route (including the CSV exports) checks the session and then re-checks the ADMIN role in the
  database. The report exports hold counts only; the activity-log export (`/api/admin/activity/export`) does contain student names and IDs, and is
  for administrators only.
- Registration rules are enforced on the server in locked transactions, so the window, capacity, duplicate and schedule-conflict rules cannot be
  bypassed from the browser.
