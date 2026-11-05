# EduSchedule

Course registration and class scheduling system (System Analysis and Design project).

**Current scope: account access only.** There is no course registration, scheduling or pricing yet.

## What exists

- Login page with two paths: **Sign in** (BBU-provisioned accounts and returning external learners) and **New external learner** (sign up with name, email, password).
- BBU students **cannot self-register**. An admin provisions them at `/admin/students/new`; they receive a one-time temporary password and must change it at first sign-in.
- Only admin-verified BBU student accounts are eligible for the BBU student discount (`isBbuDiscountEligible` in `src/domain/account.ts`). The email address, including a BBU-looking domain, is never used. No discount is calculated.
- Khmer and English (Khmer is the proposed default; Khmer wording is a draft awaiting native review).
- Rate limiting on sign-in, sign-up and change-password (see [Rate limiting](#rate-limiting)).

## Stack

Next.js 16 · TypeScript · PostgreSQL · Prisma 7 · Better Auth · Tailwind CSS 4 · shadcn/ui-style components · next-intl · pnpm.

## Setup

Requires Node 22.18+, pnpm 10, and a PostgreSQL server (16 recommended). Run the commands in this order.

1. **Create an empty database.** The app does not create it for you:

   ```bash
   createdb eduschedule
   ```

2. **Install dependencies.** This also generates the Prisma client automatically (see the note below):

   ```bash
   pnpm install
   ```

3. **Create your env file**, then edit it. Set `DATABASE_URL` to the database from step 1 and set `BETTER_AUTH_SECRET` to the output of `openssl rand -base64 32`. Leave `BETTER_AUTH_URL` as `http://localhost:3000` for local work:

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

6. **Start the app**, then open <http://localhost:3000> (it redirects to `/km`):

   ```bash
   pnpm dev
   ```

`admin:create` reads `ADMIN_PASSWORD` (at least 12 characters) from the environment, or generates a random
temporary password, prints it once, and forces a change at first sign-in. No password is hardcoded anywhere.

**About the Prisma client.** The generated client is gitignored, so `pnpm install` runs `scripts/generate-prisma-client.mjs`
(a `postinstall` hook) to create it. Generation never connects to a database, but Prisma's config needs `DATABASE_URL` to be *set*,
so the script supplies a placeholder for that one command when none exists; a fresh checkout or CI job without a `.env` installs fine.
It does nothing, and does not fail the install, if the `prisma` CLI is absent (a production-only install) or if
`PRISMA_SKIP_POSTINSTALL_GENERATE=1` is set. If you install with `--ignore-scripts`, or change `prisma/schema.prisma`, run
`pnpm db:generate` yourself.

### Optional settings

| Variable | Purpose |
|---|---|
| `TRUSTED_PROXY_HEADER` | A header your platform **sets and overwrites** with the real client IP (single value). Used only for per-IP rate limits. **Unset by default.** See [Rate limiting](#rate-limiting). |
| `TRUSTED_PROXY_HOPS` | How many of **your own** proxies append to `x-forwarded-for`; the Nth entry from the right is used. **Unset by default.** Set at most one of the two settings; setting both stops the app at startup. |
| `BBU_STUDENT_ID_PATTERN` | Regular expression a BBU student ID must match **in full** (do not write `^` or `$`). **Unset by default: no BBU ID format is assumed** until the Project Owner confirms the real format. An invalid expression stops the app at startup. |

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
6. **Rate-limiting residual risks.** (a) Anyone who can guess an email can lock that account for up to 15 minutes; that is the usual cost of
   account lockout. (b) With no `TRUSTED_PROXY_*` setting, one attempt per account across many accounts (password spraying) is not limited
   per IP, so configure the trust setting for any real deployment. (c) Other Better Auth endpoints are not rate limited by the app.
7. **Temporary passwords do not expire**, and there is no admin "re-issue" action yet. Accounts cannot be deactivated and there is no audit log.

## Security notes

- Passwords are hashed by Better Auth (scrypt, per-password salt); plaintext is never stored or logged.
- A client can never set its own role, student type, BBU student ID or verification time.
- The database enforces the same rules with `CHECK` constraints (see the migration).
- Rate limiting is the app's own shared, PostgreSQL-backed limiter (see [Rate limiting](#rate-limiting)). Better Auth's built-in limiter is
  turned off: it is in-memory and per-instance, and it trusted a client-supplied `x-forwarded-for`.
- Minimum password length is 12 (one constant, `MIN_PASSWORD_LENGTH` in `src/features/auth/schemas.ts`, used by the forms, the server actions and Better Auth).
