# Student course registration: approved decisions (Group 10a)

**Status:** decisions approved by the Project Owner on 2026-11-06, and **implemented** (groups 10b to 10i, with two parts left out, the enrollment overview page and the student picker: see
[Implementation status](#implementation-status)). This file is kept as the record of what was decided; the feature itself is described in the
[README](../README.md). [Later changes](#later-changes) lists what was added after these decisions.

"Project Owner" means the person who makes the final decisions about the requirements.

## Scope

Students can browse published sections, register during the term's registration window, view their registrations and
cancel them. Administrators can register a student, view a section's registrations, review enrollment against capacity,
and cancel registrations. No manual approval is needed for a valid self-registration.

**Out of scope for this feature:** waitlists, payments, pricing, prerequisites, credit limits and timetable conflict checks. (Timetable conflict
checks were added later, in Phase 1: see [Later changes](#later-changes). The others are still not built.)

## Decisions

| # | Topic | Decision |
|---|---|---|
| Q1 | Same course | A student may have **one active registration per course per term**. A second section of the same course in the same term is refused. A student may switch sections by cancelling and registering again. |
| Q2 | History | **All registration history is preserved.** Cancelling changes the registration's status and records who cancelled, when and why. A registration record is never deleted. Registering again after a cancellation creates a new record. |
| Q3 | Window boundaries | Registration is open when `registrationOpensAt <= now < registrationClosesAt` (opens inclusive, closes exclusive). The exact Cambodia times are shown to students. |
| Q4 | Student cancellation | A student may cancel **until the registration window closes** (same exclusive boundary as Q3). After that only an administrator can cancel. |
| Q5 | Capacity below enrollment | Lowering a section's capacity **below its number of active registrations is refused** (new code `CAPACITY_BELOW_ENROLLMENT`). Implemented: this closed the former README limitation about capacity (`CAPACITY_BELOW_ENROLLMENT`, enforced under the section lock). |
| Q6 | Cancelling a section | Cancelling a section **cancels all its active registrations in the same transaction** (reason `SECTION_CANCELLED`) and **preserves their history**. Students see them as "section cancelled" and are notified in the app. There are still no emails for this. |
| Q7 | Administrator powers | An administrator may register a student **outside the registration window**. An administrator may **never bypass capacity or the duplicate-registration rules** (the same section, or the same course in the same term). The section must still be published. An administrator may cancel a registration at any time. The administrator who acts is recorded. |
| Q8 | External students | External students with **unverified email addresses may register for this demo**. The production limitation stays documented (README limitation 1): before production, require a verified email before an external learner can register or pay. |
| Q9 | Browsing | Students see **all published sections** with a registration-window state (not open yet, open, closed). The term filter defaults to the latest open term. Implemented as: the default is the newest term (by start date) whose registration window is open, or every term when none is open; `?term=all` shows every term. |
| Q10 | Out of scope | Waitlists, payments, pricing, prerequisites, credit limits and timetable conflicts. The registration status can gain values later. |
| Q11 | Migration process | The migration SQL is written by hand, in the style of the existing hand-written constraints. It is applied **only** to `eduschedule_test` and `eduschedule_e2e`, and only after the Project Owner's explicit approval. `eduschedule_dev` is never touched. |

## Rules for a registration

A self-registration succeeds only if, checked inside one locked transaction:

1. The actor is a student who has already replaced any temporary password.
2. The section exists and is `PUBLISHED`.
3. The time is inside the term's registration window (Q3).
4. The student has no active registration in this section.
5. The student has no active registration for this course in this term (Q1).
6. The section's active registrations are fewer than its capacity.

An administrator registering a student applies rules 2, 4, 5 and 6 and skips rule 3 (Q7). Both BBU and external students
may register (Q8).

Added later, in the implementation and in Phase 1 (see [Later changes](#later-changes)): a suspended student cannot register, and an
administrator cannot register a suspended student or move them to another section; and the registration is refused when the section's weekly
meetings overlap another active registration of the same student in the same term. This check comes after the rules above and applies to
students and administrators alike.

## Data model and concurrency (design reference)

The details below are the design as approved. It was built as described; the additions are listed under [Later changes](#later-changes).

- A `registration` table with: student, section, a copy of the section's course and term, status (`ACTIVE` or
  `CANCELLED`), source (`STUDENT` or `ADMIN`), who registered and when, and who cancelled, when and why
  (`STUDENT`, `ADMIN` or `SECTION_CANCELLED`). All foreign keys are `RESTRICT`.
- A composite foreign key `(section_id, course_id, term_id)` to the section, so the copies cannot disagree with it.
- Partial unique indexes over active rows only: one per `(student, section)` and one per `(student, course, term)`.
- CHECK constraints: an active registration has no cancellation fields, a cancelled one has all of them, and a
  student-sourced registration was made by that student.
- Capacity cannot be a plain constraint. Every registration change locks the section row (`SELECT ... FOR UPDATE`) in
  one transaction and re-checks status, window, duplicates and the count of active registrations. The same lock covers
  registering against a section cancellation or a capacity change. The unique indexes are the backstop.
- Proven: an interactive transaction with a row lock works through the Prisma `pg` adapter. The concurrency tests on `eduschedule_test`
  (`tests/integration/registration-concurrency.test.ts` and `registration-admin-concurrency.test.ts`) run simultaneous registrations,
  cancellations and section changes against it.

## Groups and their status

Each group was validated, shown for review with its file list and commit message, and committed only after the Project Owner's explicit
approval. Nothing was pushed without a separate approval.

| Group | Content | Database use | Status |
|---|---|---|---|
| 10a | This record of decisions. No code. | None | Done |
| 10b | Pure registration rules in `src/domain` and their unit tests. | None | Done (`src/domain/registration.ts`) |
| 10c | Prisma schema change and the hand-written migration, with constraint tests. | `eduschedule_test` only | Done (migration `20261106042000_course_registration`) |
| 10d | Student data layer, with the concurrency tests. | `eduschedule_test` only | Done (`src/features/registration/registrations.ts`) |
| 10e | Administrator data layer, the section-cancel cascade and the capacity guard. | `eduschedule_test` only | Done (`src/features/registration/admin.ts`; the cascade and the guard are in `src/features/catalog/sections.ts`) |
| 10f | Server actions and English and Khmer messages. | None | Done (`src/features/registration/actions.ts`) |
| 10g | Student pages (browse, my registrations) and navigation. | None | Done (`/sections`, `/sections/<id>`, `/registrations`) |
| 10h | Administrator pages (roster, overview, student picker). | None | **Partly.** Administrators add, cancel and change a student's registrations from the student's profile (**Registrations** tab). The **section roster page is built** (`/admin/sections/<id>/roster`, added later: see [Later changes](#later-changes)). The enrollment overview page and the student picker were **not built as pages**: their data functions (`listEnrollmentOverview` and `findStudents`, with `findStudentsAction`) exist in `src/features/registration/admin.ts` and `src/features/registration/actions.ts` but nothing uses them. Seats and registration counts for every section are in the admin Reports page. |
| 10i | End-to-end tests and the README update. | `eduschedule_e2e` only | Done (`tests/e2e/student-lifecycle.spec.ts` and others); the README was brought up to date later |

## Implementation status

- **Enforced on the server, in one locked transaction:** Q1 (one active registration per course per term), Q2 (history is kept; a registration is
  never deleted), Q3 and Q4 (the window and the cancellation boundary), Q5 (capacity cannot go below the active registrations), Q6 (cancelling a
  section cancels its registrations in the same transaction), Q7 and Q8 (administrator powers and limits; external students may register).
- **Enforced by the database as well:** the two partial unique indexes (one active registration per student and section, and per student, course
  and term), the composite foreign key to the section, and the CHECK constraints on cancellation and on who registered.
- **Built later:** the administrator section roster page (group 10h), described under [Later changes](#later-changes).
- **Not built:** the administrator enrollment-overview page and the student picker (group 10h), waitlists, payments, pricing, prerequisites and credit limits.

## Later changes

- **Student timetable (Phase 1).** Sections can have weekly meetings and an instructor. Registration by a student, registration by an administrator
  and an administrator's section change are all refused when they would put a student in two overlapping classes in one term, with no
  administrator bypass. A published section can be given its first schedule once, after every registered student is checked. There is a student
  timetable page at `/timetable`. See the README, "What exists", item "Schedules, conflicts and the timetable".
- **Reports (Phase 2).** Read-only admin reports and aggregate CSV exports. See [reports.md](reports.md).
- **Admin section roster.** An administrator-only, read-only page at `/admin/sections/<id>/roster` lists the students registered in one section. It is
  opened from the **Roster** button in the sections list or from **View roster** on the section page, and it uses `getSectionRosterView` in
  `src/features/registration/admin.ts`, which checks the administrator role in the database. It shows the section's capacity, active registrations
  and seats left, the active students (student ID, name, type, current department, status, registration date) and, apart, the cancelled
  registrations as history (reason and date); cancelled registrations are never counted as active. It shows no email or other private detail, and it
  has no paging or export. It changes no rule in the table above and needed no database change. See the README, "What exists", item "Student
  registration".
- **Migrations and the development database.** Q11 describes the process for this feature's own migration. Later migrations, such as
  `20261126100000_section_schedule`, were applied to the development database only after a verified backup and the Project Owner's explicit approval.

## Still open

- The Khmer wording for the registration screens is a draft awaiting native-speaker review, like the rest of the Khmer text.
- The decision in Q9 (the default term for browsing) is settled; see the table above.
