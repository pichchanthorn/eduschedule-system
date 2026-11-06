# Student course registration: approved decisions (Group 10a)

**Status:** decisions approved by the Project Owner on 2026-11-06. **Nothing described here is implemented yet.**
This file records what was decided so that the later groups (10b to 10i) can be built and reviewed against it.
The README describes only what exists today and is not changed by this group.

"Project Owner" means the person who makes the final decisions about the requirements.

## Scope

Students can browse published sections, register during the term's registration window, view their registrations and
cancel them. Administrators can register a student, view a section's registrations, review enrollment against capacity,
and cancel registrations. No manual approval is needed for a valid self-registration.

**Out of scope for this feature:** waitlists, payments, pricing, prerequisites, credit limits and timetable conflict checks.

## Decisions

| # | Topic | Decision |
|---|---|---|
| Q1 | Same course | A student may have **one active registration per course per term**. A second section of the same course in the same term is refused. A student may switch sections by cancelling and registering again. |
| Q2 | History | **All registration history is preserved.** Cancelling changes the registration's status and records who cancelled, when and why. A registration record is never deleted. Registering again after a cancellation creates a new record. |
| Q3 | Window boundaries | Registration is open when `registrationOpensAt <= now < registrationClosesAt` (opens inclusive, closes exclusive). The exact Cambodia times are shown to students. |
| Q4 | Student cancellation | A student may cancel **until the registration window closes** (same exclusive boundary as Q3). After that only an administrator can cancel. |
| Q5 | Capacity below enrollment | Lowering a section's capacity **below its number of active registrations is refused** (new code `CAPACITY_BELOW_ENROLLMENT`). This closes README limitation 8 once implemented. |
| Q6 | Cancelling a section | Cancelling a section **cancels all its active registrations in the same transaction** (reason `SECTION_CANCELLED`) and **preserves their history**. Students see them as "section cancelled". There are no emails yet. |
| Q7 | Administrator powers | An administrator may register a student **outside the registration window**. An administrator may **never bypass capacity or the duplicate-registration rules** (the same section, or the same course in the same term). The section must still be published. An administrator may cancel a registration at any time. The administrator who acts is recorded. |
| Q8 | External students | External students with **unverified email addresses may register for this demo**. The production limitation stays documented (README limitation 1): before production, require a verified email before an external learner can register or pay. |
| Q9 | Browsing | Students see **all published sections** with a registration-window state (not open yet, open, closed). The term filter defaults to the latest open term. The exact default rule is finalised in group 10g. |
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

## Data model and concurrency (design reference)

The details below are the approved design and may be refined in the group that builds them.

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
- Whether an interactive transaction with a row lock works through the Prisma `pg` adapter is not yet proven in this
  repository. Group 10d proves it with a concurrency test on `eduschedule_test`.

## Planned groups

Each group is validated, shown for review with its file list and commit message, and committed only after the Project
Owner's explicit approval. Nothing is pushed without a separate approval.

| Group | Content | Database use |
|---|---|---|
| 10a | This record of decisions. No code. | None |
| 10b | Pure registration rules in `src/domain` and their unit tests. | None |
| 10c | Prisma schema change and the hand-written migration, with constraint tests. | `eduschedule_test` only |
| 10d | Student data layer, with the concurrency tests. | `eduschedule_test` only |
| 10e | Administrator data layer, the section-cancel cascade and the capacity guard. | `eduschedule_test` only |
| 10f | Server actions and English and Khmer messages. | None |
| 10g | Student pages (browse, my registrations) and navigation. | None |
| 10h | Administrator pages (roster, overview, student picker). | None |
| 10i | End-to-end tests and the README update. | `eduschedule_e2e` only |

## Still open

- The exact default term for the browse filter (Q9), decided in group 10g.
- Khmer wording for the new screens will be a draft awaiting native-speaker review, like the existing Khmer text.
