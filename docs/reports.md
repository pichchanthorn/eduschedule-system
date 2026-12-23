# Reports & Analytics (admin)

The Reports page (`/admin/reports`) shows enrollment, seats and registration trends for administrators. It only **counts** what is
already in the database: there is no new table, no schema change and nothing is stored. Every number is counted again on each
visit, so it is never out of date.

## Who can see it

- **Administrators only.** The page checks the sign-in and the role. Every data function re-checks, in the database, that the
  account is an administrator who has replaced a temporary password (so a stale session cannot read a report). The CSV download
  route does the same and answers 401 (signed out), 403 (not an administrator) or 400 (unknown report); it never starts a file it
  is going to refuse.
- Students are sent to their own area; the files answer 403.

## What the numbers mean

| Word | Meaning |
|---|---|
| **Active registration** | A registration with status ACTIVE. The same figure as the dashboard's. An active registration can only be in a published section, because cancelling a section cancels its registrations in the same transaction. |
| **Cancelled** | A registration that a student, an administrator or a section cancellation ended. **The cancelled half of an administrator's Change Section is not a cancellation**; it is shown as "moved". |
| **New registration** | A registration that did not replace another. The registration an administrator's section change creates is not new. So, always: **new registrations - cancelled = active**. |
| **Seats** | Only **published** sections have seats. Draft and cancelled sections are left out of capacity. |
| **Seats used** | Active registrations in the published sections, as a percentage of their capacity. Rounded **down** to one decimal, so a section with 199 of 200 seats never reads 100%. Shown as "—" when there is nothing to divide by (never NaN or a made-up 0%). |
| **Full / Nearly full / Empty / Available** | Decided by exact whole-number comparison: Full = every seat taken; **Nearly full = at least 90%** of the seats, but not all; Empty = nobody registered; Available = anything in between. |
| **Registered students** | Distinct students with at least one active registration in the selection. |
| **Students** | Student accounts that match the student-type and department filters (not narrowed by term or course). |
| **Department** | The student's **current** department. Moving a student moves all their registrations in these reports; history is not reconstructed. |
| **Suspended students** | Their active registrations are counted like everyone's. The KPI shows how many suspended students are among them, as a note. |

## Filters

All filters are in the address bar, so a report can be bookmarked, shared and exported exactly as shown. Unknown values fall back to
"no filter".

- **Term**: a term, or **All terms**. With none chosen: the term running today, otherwise the next one to start, otherwise the
  latest (the same rule as the student timetable).
- **Student type** (BBU / External), **Department** (including "No department") and **Course**.
- A student-type or department filter narrows the *registration counts*. It never changes how full a section is: seats used stays
  the true figure, and the KPI adds "the selected students hold X% of the seats". In the section table, "Registered" counts every
  active registration and "Selected students" counts only the filtered group.
- A breakdown is not filtered by its own dimension: the BBU/External chart ignores the type filter, the department chart ignores the
  department filter, and the term comparison ignores the term filter, so the comparison stays visible.

## Time

- **Days are Cambodia days** (Asia/Phnom_Penh, UTC+7). Registration times are UTC instants stored without a zone, so the queries
  convert them explicitly: `(x AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Phnom_Penh'`. A registration at 16:59:59 UTC is on the 5th, at
  17:00:00 UTC on the 6th.
- Term start and end are date-only; registration windows use exact instants (opens inclusive, closes exclusive).
- The trend is one point per day up to 92 days, then one per week (starting Monday). For a single term it is stretched to the days
  its registration window ran, up to today, and the opening and closing days are marked.

## Charts

Hand-built with plain HTML and inline SVG (no chart library), drawn on the server, so they need no script, print, and follow the
page's language. Colours are five fixed chart colours (a validated categorical palette, in a fixed order, never cycled). They are
never the only signal: every chart has a legend that prints its values, a text title, an accessible name, and the same numbers as a
table ("View as a table"). Each chart uses one axis (the trend is two charts, not one chart with two scales).

## On a phone

Under 768px the page starts short: the filters, the key figures and the first chart are open, and every other chart and table is closed to
its title. Tap a title to open or close it. A link to the section table (a flag, a sort, a page) opens the table. On wider screens
everything is always open, and without scripts nothing is closed (`src/features/reports/components/phone-collapse.tsx`).

## Exports

Three CSV files from the Export section: **sections and seats**, **enrollment by course** and **registration trend**. They use the
filters on screen.

- **Counts only.** No student name, email, ID, phone, address or department-by-person appears in any file, and the builders are
  never given such a field. Headers are fixed English; files are UTF-8 with a byte order mark so Excel reads Khmer; a cell that would
  run as a spreadsheet formula is made harmless.
- Responses are `Cache-Control: no-store`.

## Safety and performance

- **Read-only**: nothing in the reports writes. A test runs every report and checks nothing changed.
- **Parameterised SQL only.** Filter values reach the database as bound parameters. The only SQL text that is not a parameter is a
  fixed column name chosen from a closed list in the code.
- The queries are independent aggregates run in parallel. The existing indexes (`registration(section_id, status)`,
  `registration(student_id, status)`, `section(term_id, status)`) are enough at classroom scale, so **no migration was needed**. If a
  much larger dataset ever makes a report slow, indexes on `registration(term_id, status)` and `registration(registered_at)` are the
  place to start; that would be a separate change.

## Tests

- Unit: the rules (`reports-domain`), filters, chart arithmetic, CSV files, messages in both languages, the admin menu.
- Integration (guarded `_test` database): every report against a scenario built through the real registration functions, with the
  figures worked out by hand; the dashboard totals equal the reports'; authorization; time boundaries; SQL-looking input; the export
  route's status codes, headers and content.
- End to end (guarded `_e2e` database): the figures on screen against the database, filters, charts and table twins, exports, access
  control, empty states, Khmer, and phone / tablet / desktop widths.
