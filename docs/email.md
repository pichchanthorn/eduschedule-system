# Email

EduSchedule sends **two security emails**, both to the student, both in Khmer and English together:

| Email | Sent when | Says |
| --- | --- | --- |
| **Account suspended** | An administrator suspends the account | Name, EduSchedule student ID, status "Suspended", the reason, date and time (Cambodia time), whom to contact |
| **Password reset** | An administrator resets the password | That the password was reset, that all devices were signed out, to use the temporary password the administrator gives **in person**, and whom to contact if it was not expected |

A third email exists only while [school email verification](student-management.md#verifying-a-bbu-student-by-school-email) is on: the
6-digit code. It is sent once, at once, and is never stored, queued, retried or listed in the email records.

Nothing else is emailed: the Notification Center stays in-app only, and there is no marketing or other mail.

**The password-reset email never contains the new password, a link or a token.** The temporary password is shown once to the administrator and is never stored, so it cannot be sent. Nothing in an email, an email record, an activity record, a notification or a log holds a password, a hash, a token or the API key.

## Settings

Set these in `.env` (never commit real values) or in your host's secret store. See `.env.example`.

| Variable | Required | Meaning |
| --- | --- | --- |
| `EMAIL_PROVIDER` | **Production: yes.** Development: no | `resend` sends through Resend. `none` sends nothing, on purpose. |
| `EMAIL_FROM` | With `resend` | Sender: `no-reply@your-domain.example` or `EduSchedule <no-reply@your-domain.example>`. The domain must be verified in Resend. |
| `RESEND_API_KEY` | With `resend` | The Resend API key. |
| `SUPPORT_CONTACT` | With `resend` | One line printed in the emails: an address, a phone number or an office. |
| `JOBS_SECRET` | For retries | At least 32 characters. Turns on the scheduler endpoint (below). |

The settings are checked when the server **starts**:

| Situation | Result |
| --- | --- |
| Production, `EMAIL_PROVIDER` not set | The server **refuses to start** (exit code 1) with a clear message. Choose `resend`, or `none` on purpose. |
| `EMAIL_PROVIDER=resend` with a missing or malformed `EMAIL_FROM`, `RESEND_API_KEY` or `SUPPORT_CONTACT` | The server **refuses to start** (production) or shows the error (development). The message names the setting, never its value. |
| `EMAIL_PROVIDER=none` | Starts. The log says `[email] WARNING: Email is OFF on purpose … NOT delivered`, and the student's **Security** tab shows a warning banner. Emails are recorded as **Failed**, never as sent. A suspension or a reset still works exactly as usual. |
| Development, `EMAIL_PROVIDER` not set | Same as `none`, but the warning says email is not set up. |
| `resend` complete | Starts. The log says `[email] Email is on`. |

`next build` does not need any email setting (the production rule is applied when the server starts, not while it is built).

## Setting up Resend

1. Create a Resend account and **add and verify your sending domain** (Resend shows the DNS records to add).
2. Create an **API key** in the Resend dashboard (sending access is enough).
3. Put the three values in your environment, with your own real values:

   ```
   EMAIL_PROVIDER=resend
   EMAIL_FROM="EduSchedule <no-reply@your-domain.example>"
   RESEND_API_KEY=<the key from the dashboard>
   SUPPORT_CONTACT="administration@your-domain.example"
   ```

4. Start the server and look for `[email] Email is on` in its log.
5. Try it with a **test student whose address you control**: suspend the student, then open the student's **Security** tab. The email should show **Sent**. Resend's own dashboard shows the message.

"Sent" means Resend **accepted** the message. It does not mean the student's mailbox received it (see Limitations). A real delivery has not been verified from this repository's tests: they use a mocked provider and never send a real email. Do step 5 with your own authorized account before relying on it.

## The scheduler (needed for retries)

The first attempt is made right after the suspension or reset. **Retries are made by a scheduler, not by the app itself.** Without one, a failed first attempt stays "Will be retried" and nothing happens until a scheduler runs.

1. Create a secret: at least 32 random characters, for example `node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"`. Set it as `JOBS_SECRET`.
2. Have a scheduler call this about **once a minute**:

   ```
   POST https://your-site.example/api/jobs/run
   Authorization: Bearer <JOBS_SECRET>
   ```

   For example, `curl -fsS -X POST https://your-site.example/api/jobs/run -H "Authorization: Bearer $JOBS_SECRET"` from cron, your host's cron feature or Windows Task Scheduler. (GitHub Actions' schedule can run at best every 5 minutes, and may be late, so the 1-minute and 5-minute retries then happen at the next run.)
3. The endpoint answers `404` while `JOBS_SECRET` is unset, `401` for a wrong secret, and a short JSON summary otherwise. Calling it more often, or twice at once, is safe.

The same call also publishes due announcements and removes notifications older than 90 days (see [student-management.md](student-management.md)).

## How an email is delivered

- The email is **queued in the same database transaction** as the suspension or the reset, so they succeed or fail together. A failure to send never undoes either.
- Attempts: **now**, **1 minute** after the first failure, **5 minutes** after the second. Then the email is **Failed** and is never retried by itself again.
- Statuses: **Waiting to be sent**, **Sending**, **Will be retried**, **Sent**, **Failed**.
- **Manual retry:** on a **Failed** email, any administrator can press **Retry sending** on the student's **Security** tab, as often as needed, but at least **1 minute** after the last attempt. Every attempt (when, result, who started a manual one) is kept and shown.
- **No duplicates:** each attempt is claimed with one atomic update; one email exists per event; and an attempt that follows one with an unknown outcome (interrupted, timed out, connection dropped) is sent with the **same idempotency key**, so a message Resend already accepted is not sent twice. Keys are never shared between emails.
- A failure is stored and shown only as a **short code**, never the provider's answer (which can echo addresses or details): `EMAIL_NOT_CONFIGURED`, `INVALID_PAYLOAD`, `INVALID_RECIPIENT`, `INTERRUPTED`, `TIMEOUT`, `NETWORK`, `ERROR` or `HTTP_<status>`.

Where to look: the student's profile, **Security** tab (each email with its type, recipient, status, attempts, last attempt, next attempt, last problem, history and the Retry button) and **Activity** tab (the email under the record that caused it).

## Problems

| The Security tab says | Meaning and what to do |
| --- | --- |
| Email sending is turned off (banner) | `EMAIL_PROVIDER` is `none` or unset. Configure Resend (above). |
| Email sending is not set up on the server | The same, seen on one email. |
| The email service answered with an error (HTTP 401 / 403) | The API key is wrong or lacks permission. |
| … (HTTP 422) | Resend refused the message: usually the sender domain is not verified, or the address is not valid. |
| … (HTTP 429) | Too many requests; retry later. |
| The email service did not answer in time / could not be reached | A network problem; retries continue by themselves. |
| Still "Will be retried" long after | The scheduler is not running (above). |

## Limitations

- **Sent is not delivered.** There is no bounce or delivery tracking (it would need Resend webhooks).
- Resend remembers an idempotency key for about 24 hours. A retry after that cannot be recognised as a repeat.
- The scheduler is an outside dependency (see above).
- The Khmer wording of the emails and screens should be reviewed by a native speaker.
- One email address per student; no per-student language choice (every email is bilingual).
- If a manual retry is cut short, its record shows no administrator name (the delivery row does not store it).
