# Student management

How the student-management module is built, what to configure, and what to look after in production.

## What it does

Administrators (all administrators have the same permissions) can:

- search, filter, sort and page the **student directory** (`/admin/students`);
- add a student (`/admin/students/new`): every student gets an **EduSchedule student ID** from the database (`EDU-BBU-YYYY-NNNNNN` or `EDU-EXT-YYYY-NNNNNN`, see [Student IDs](#student-ids)); nothing the administrator types can set it. For a BBU student the official **University ID** may be typed, and may be left empty;
- open a **profile** (`/admin/students/<id>`) with the tabs Overview, Personal information, Academic information, Registrations, Security and Activity, and **edit** it (`/admin/students/<id>/edit`);
- manage **departments** (`/admin/departments`): add, rename, activate or deactivate. A department is never deleted. A BBU student must have a department; an external learner may have none; a department change keeps its history (from, to, who, when, reason);
- manage a student's **registrations** from the profile: add, cancel, and change section. An administrator may act after the registration window closes, but a section must be published, must have a free seat, and a duplicate registration is refused. A section change cancels the old registration and creates the new one in one transaction under both section locks, so it either happens completely or not at all; the history is kept and linked;
- registrations follow the same schedule rule as a student's own: an administrator cannot add a student to, or move them into, a section whose weekly meetings overlap another of the student's active registrations in the same term (see the README, "What exists", item "Schedules, conflicts and the timetable");
- **reset a password** (a secure temporary password is shown once and is never stored or logged in plain text; the student must change it and every session is revoked);
- **suspend** and **reactivate** a student, each with a reason (and an optional private note);
- open a section's **roster** (`/admin/sections/<id>/roster`, from the **Roster** button in the sections list, or **View roster** on the section page): the section's capacity, active registrations and seats left, and the students registered in it (student ID, name, student type, department, status). Cancelled registrations are listed apart as history and are never counted as active. It shows no email or other private detail;
- read the **activity log** per student and globally (`/admin/activity`): each record says who did it and their role (an administrator, or the student for their own registrations); and export the filtered log as CSV (`/api/admin/activity/export`);
- write, schedule, publish, edit and archive **announcements** (`/admin/announcements`), to All students, BBU students, external learners and/or departments. A student who matches several audiences is notified once. Editing a published announcement keeps a numbered revision and notifies the original recipients only (in the app, no email).

Students get a **Notification Center** (`/notifications`, with a bell and unread count in the top bar) and a **Profile** page (`/profile`): there they change their own photo, phone number, address and password, and see the rest of what the administration holds about them, read-only. Notifications are mandatory and in-app only, are shown High, then Medium, then Low priority and newest first, are kept 90 days, and opening one does not mark it as read.

## Suspension

A suspended account:

- cannot sign in (checked inside Better Auth when a session would be created, so no route can bypass it, and again on every request in `getCurrentUser`);
- has all its sessions deleted at the moment of suspension;
- cannot register, cancel for itself, or have a section change (an administrator may still cancel a registration);
- keeps its registrations and seat counts untouched.

### Emails

A suspension and a password reset each queue a bilingual (Khmer and English) email to the student, in the same transaction, and send it after the reply, so a failure to send never blocks or undoes either. The suspension email carries the student's name, ID, status, reason, date and time (Cambodia time) and the contact; the password-reset email says the password was reset and the devices were signed out. **Neither contains a password, a token or the administrator's private note.** Attempts: now, one minute after the first failure, five minutes after the second; then **Failed**, and any administrator can press **Retry sending** (at least a minute apart). Every attempt is recorded and shown on the student's Security and Activity tabs.

With `EMAIL_PROVIDER=none` (or unset in development) nothing is sent: every email is recorded as **Failed**, the Security tab shows a warning, and the server logs one at start-up. Production must choose `resend` or `none` explicitly.

**Setting up Resend, the settings, the scheduler and troubleshooting are in [email.md](email.md).**

## The scheduler (required for retries, scheduled announcements and clean-up)

Nothing runs by itself in the background. Set `JOBS_SECRET` (at least 32 random characters) and have a scheduler (cron, a hosting cron feature, GitHub Actions) call this about **once a minute**:

```
POST /api/jobs/run
Authorization: Bearer <JOBS_SECRET>
```

It publishes announcements that are due, archives announcements that expired, retries emails that are due (see [email.md](email.md)) and removes notifications older than 90 days (only the notification table is touched: never registrations, the activity log, emails or announcements). Every step takes a lock or an atomic claim first, so calling it more often, or twice at once, is safe. With `JOBS_SECRET` unset the endpoint answers 404. Without a scheduler: scheduled announcements are not published, email retries after the first attempt do not happen, and old notifications are not removed (they are still hidden after 90 days).

## Profile photos

**Who can change a photo.** Each person manages their **own** photo from the **Profile photo** card (a student on `/profile`; an instructor or administrator on `/account`): choose a picture, see a preview, save it, change it or remove it. No administrator approval is needed. The picture is sent to `POST /api/account/photo`, which has no id in the address or the body: the account it changes is always the signed-in one, read again from the database, so it cannot be used for anyone else's photo. It needs an active account that has replaced any temporary password. An administrator can still set, replace and remove a **student's** photo from that student's profile (Personal information tab; `POST /api/admin/students/<id>/photo`), and those changes are recorded in the student's activity history. A person's own change is not recorded there, because that history lists what administrators did.

**Where it shows.** The same avatar (the photo, or the person's initials) appears in the top bar of the student and administrator pages next to the name (it opens the profile menu: their own page, the language, Sign out), on My account, on the student's profile and in the student list for administrators, and next to each student's name in a section roster. A photo's file name changes with every new photo and is part of the picture's address, so after a save or a removal the page refreshes and the new picture shows at once, with no need to sign out.

**The file.** JPEG, PNG or WebP up to 4 MB, checked in the browser and again on the server by reading the real bytes. The server re-encodes every photo to a 512 x 512 WebP, so metadata and anything hidden in the file are dropped. The picture is stored in the database, one row per account in the table `user_photo`, so it needs no disk on the server and works on a serverless host. `user.photo_file` holds only the photo's name, which is new for every picture. The picture, the name and the activity record are saved in one transaction: if anything fails, the old photo stays.

The limit is 4 MB because Vercel refuses a request over 4.5 MB by default, before the application can explain why. Photos uploaded by a version that kept them on disk (`./storage/student-photos`) are not copied: upload them again. Photos are only served to signed-in users through `GET /api/students/<id>/photo` (the route's name dates from when only students had photos): everyone may see their own, and an administrator may also see any student's. An administrator's photo is visible to that administrator only, and to nobody else.

## Student IDs

Every student has one **EduSchedule student ID**, because EduSchedule is its own course registration system and not the university's official student information system.

| ID | Format | Rules |
|---|---|---|
| **EduSchedule student ID** (`system_student_id`) | `EDU-BBU-YYYY-NNNNNN` for a BBU student, `EDU-EXT-YYYY-NNNNNN` for an external learner | Assigned by the database when the account is created, whichever way it is created (the administrator's form, self sign-up, provisioning). **Never an input and never editable**, by students or administrators. **Never changes** when the name, email, department or any other profile detail changes, and suspending, reactivating or deactivating an account never touches it. **Never reused.** Administrators have none. |
| **University ID** (`university_student_id`) | The official BBU student ID, free text (the optional `BBU_STUDENT_ID_PATTERN` applies when one is entered) | **Optional** (it may be empty), BBU students only, **editable** by an administrator, unique when present. It is never used as the EduSchedule ID. A BBU student is verified by an administrator whether or not they have one. |
| **Legacy ID** (`student_code`) | What a student had **before** system IDs existed: their BBU ID, or `EXT-YYYY-NNNN` | Kept exactly as it was (frozen: the database refuses any change), shown on the student's profile as the "Previous ID" and still found by every search. Students created since have none. |

**The number.** `YYYY` is the year the account was created, in Cambodia time (`Asia/Phnom_Penh`), and `NNNNNN` is a six-digit sequence number (it simply gets longer past 999999). Each type and each year has its own counter, which restarts at `000001` every year. The counter row is locked while an account is being created, so accounts created at the same moment never receive the same number, a creation that is rolled back never uses a number up (there are no gaps), and a number that was issued is never issued again.

**Existing students** were given a system ID by the migration, by the year of their original `created_at` (converted to Cambodia time), oldest first, separately for BBU and external students. Their legacy IDs, registrations and history were not changed.

**Where they show.** The EduSchedule ID is the student ID everywhere: the directory, the profile, the section roster, the activity log and its CSV export, the student's own pages and the emails. The University ID is shown under it in the directory, on the profile and on the student's own pages. The legacy ID is shown only on the profile and in the last column (`Legacy ID`) of the activity CSV. The directory search finds a student by any of the three IDs, by name or by email; the directory can be sorted by the EduSchedule ID.

**Emails.** New emails carry the EduSchedule ID. An email that was queued before this change still shows the ID the student had then.

There is no "archive" state for a student: a student is active or suspended.

## Verifying a BBU student by school email

**Off by default.** Unless `BBU_EMAIL_VERIFICATION` is `"on"`, nothing of this is shown and its table is never read.

An external learner can prove that they study at BBU: on **My profile** they enter their BBU school email, get a 6-digit code there, and
type it in. The profile then shows "BBU student, verified" and discount eligibility "Eligible". An administrator sees the address and
the date under the student's **Academic information**. No price or discount is calculated anywhere yet.

It does **not** turn the account into a BBU account: the type stays External and the `EDU-EXT-...` ID stays, because only an administrator
decides those. Students an administrator added as BBU students are already verified and are not asked.

| Rule | Value |
| --- | --- |
| A code works for | 10 minutes, once; a new code replaces it |
| Wrong tries at one code | 5 |
| Next code | after 1 minute; at most 5 an hour for one account, and 5 an hour to one address |
| One school address | verifies one account |
| Accepted addresses | exactly the listed domains; no subdomains, no `+` addresses |

Only a keyed hash of a code is stored. The email names nobody.

**To turn it on** (in this order):

1. Check the domains. The default is `pp.bbu.edu.kh`, the students' domain in Phnom Penh. Any other domain is refused, also another part
   of `bbu.edu.kh`. To accept more, set `BBU_EMAIL_DOMAINS` to the whole list, for example `"pp.bbu.edu.kh, other.bbu.edu.kh"`. Ask BBU
   whether staff or graduates have addresses on the same domain: they would count as well.
2. Run `pnpm db:deploy` on the database (it adds the table `bbu_email_verification`).
3. Set up sending email: `EMAIL_PROVIDER="resend"` and its settings ([email.md](email.md)). Without it, a production server keeps the
   feature off and says so in its log. In development the code is printed in the server's log instead.
4. Set `BBU_EMAIL_VERIFICATION="on"` and restart (on Vercel: redeploy).

With `PUBLIC_SIGN_UP="off"`, only external learners that an administrator added can use it.

## Database

Migration `20261115090000_student_management` is **additive**: it adds columns to `user` and `registration`, new tables and enums, a trigger and counter table for external IDs, a generated `student_code` column, CHECK constraints, and append-only triggers on the activity log, department history, email attempts and announcement revisions. It drops nothing, rewrites no existing row except filling `external_student_id` for existing external students, and each undo step is noted in comments in the SQL. Apply it with `pnpm exec prisma migrate deploy` (take a backup first).

Migration `20261128120000_system_student_id` adds the EduSchedule student ID. It adds `system_student_id` (unique), the counter table `student_system_id_counter` and the functions and triggers that issue and protect the IDs; it gives every existing student an ID (see above); it keeps `student_code` and `external_student_id` with all their values (`student_code` stops being computed and becomes a frozen ordinary column); it renames `bbu_student_id` to `university_student_id` (a rename moves no data) and makes it optional; and it stops issuing `EXT-YYYY-NNNN` to new students. Apply it, like every migration, only after a verified backup (`pnpm db:deploy`). Once the code of this release runs, the database must have this migration: the application reads `system_student_id` and `university_student_id`.

The activity log, department-change history, email attempts and announcement revisions are append-only (the database refuses UPDATE and DELETE on them). Students and departments are never deleted (foreign keys use RESTRICT).

## Backups

Back up the PostgreSQL database (for example `pg_dump` on a schedule, and before every migration). It holds everything, including the profile photos and course posters. Test a restore from time to time. The `.env` file (secrets) is not in the repository and must be backed up separately and securely.

## Search

Searches match text literally and ignore letter case. The student directory and the activity log find a student by name, email, EduSchedule ID, University ID or legacy ID (a part of any of them is enough). `%` and `_` are ordinary characters (they are escaped before they reach the database).

## Known limits

- One email provider (Resend) is supported; others can be added behind `src/server/email/provider.ts`.
- Announcements have one title and text (not separate Khmer and English versions): the text is shown as written.
- Audience is decided once, when an announcement is published, and is then fixed.
- There is no crop or rotate tool: a photo is cut to a square, from the top when it is tall (so a portrait keeps the head) and from the middle when it is wide. Uploads are not rate-limited beyond the 4 MB and 25-megapixel limits.
- Passwords are reset by an administrator only; there is no self-service "forgotten password".
- The section roster is a read-only page without paging or export, and lists one section at a time. There is no page that compares enrollment across sections (the Reports page does that) and no student picker for adding a student from a section.

For the registration rules, see [registration-decisions.md](registration-decisions.md); for the admin reports, see [reports.md](reports.md).
