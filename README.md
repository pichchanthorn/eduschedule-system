# EduSchedule

Course registration and class scheduling system (System Analysis and Design project).

**Current scope: account access only.** There is no course registration, scheduling or pricing yet.

## What exists

- Login page with two paths: **Sign in** (BBU-provisioned accounts and returning external learners) and **New external learner** (sign up with name, email, password).
- BBU students **cannot self-register**. An admin provisions them at `/admin/students/new`; they receive a one-time temporary password and must change it at first sign-in.
- Only admin-verified BBU student accounts are eligible for the BBU student discount (`isBbuDiscountEligible` in `src/domain/account.ts`). The email address, including a BBU-looking domain, is never used. No discount is calculated.
- Khmer and English (Khmer is the proposed default; Khmer wording is a draft awaiting native review).

## Stack

Next.js 16 · TypeScript · PostgreSQL · Prisma 7 · Better Auth · Tailwind CSS 4 · shadcn/ui-style components · next-intl · pnpm.

## Setup

Requires Node 22.18+, pnpm, and a PostgreSQL 16 server.

```bash
pnpm install
cp .env.example .env        # then fill in DATABASE_URL and BETTER_AUTH_SECRET
pnpm db:deploy              # apply migrations
pnpm db:generate            # generate the Prisma client
ADMIN_EMAIL=you@example.com pnpm admin:create   # create the first admin
pnpm dev
```

`admin:create` reads `ADMIN_PASSWORD` (at least 12 characters) from the environment, or generates a random
temporary password, prints it once, and forces a change at first sign-in. No password is hardcoded anywhere.

### Optional settings

| Variable | Purpose |
|---|---|
| `BBU_STUDENT_ID_PATTERN` | Regular expression a BBU student ID must match **in full** (do not write `^` or `$`). **Unset by default: no BBU ID format is assumed** until the Project Owner confirms the real format. An invalid expression stops the app at startup. |

Khmer is the default language for **all** visitors, regardless of browser language. English is always one click away
(language switcher, or `/en/...` URLs). Configured in `src/i18n/routing.ts`.

## Checks

```bash
pnpm lint && pnpm typecheck
pnpm test                                                        # unit tests
TEST_DATABASE_URL=postgresql://.../eduschedule_test pnpm test:integration
E2E_DATABASE_URL=postgresql://.../eduschedule_e2e pnpm test:e2e
```

Integration and E2E suites **wipe** their database, so they refuse to run unless the database name ends in `_test` / `_e2e`.
If Playwright's Chromium is not installed, set `PW_CHROMIUM_PATH` to an existing Chromium binary.

## Known limitations and production follow-ups

These are deliberate scope decisions for the demo, not oversights.

1. **External learners' email addresses are not verified** (decision D5, deferred). Anyone can register an
   address they do not own. Before production: add email verification (Better Auth supports it; an email
   provider is needed) and require a verified email before an external learner can register for or pay for anything.
2. **No admin "upgrade to BBU" flow yet** (decision D6, deferred). If an external learner already registered an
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

## Security notes

- Passwords are hashed by Better Auth (scrypt, per-password salt); plaintext is never stored or logged.
- A client can never set its own role, student type, BBU student ID or verification time.
- The database enforces the same rules with `CHECK` constraints (see the migration).
- Built-in rate limiting is active in production builds only.
- Minimum password length is 12 (one constant, `MIN_PASSWORD_LENGTH` in `src/features/auth/schemas.ts`, used by the forms, the server actions and Better Auth).
