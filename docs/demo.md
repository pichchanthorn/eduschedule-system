# Showing the system (demo)

`pnpm demo:seed` fills an **empty** database with invented people, courses, classrooms, instructors, sections and registrations. All dates are worked out
from the day it runs, so the current semester is always running and open for registration. It refuses a database that already holds accounts or
courses, and it never deletes anything. Do not load it into a real deployment: the demo administrator has full access.

## Prepare (the day before, and again if you practised)

Use a database of its own, so your normal one is not touched.

1. Create an empty database called `eduschedule_demo` (`createdb eduschedule_demo`, or in pgAdmin; see the README for Windows).
2. In `.env`, point `DATABASE_URL` at `eduschedule_demo`, and set `EMAIL_PROVIDER="none"`. Keep `BETTER_AUTH_URL="http://localhost:3000"`.
   Optionally set `DEMO_PASSWORD` (at least 12 characters); without it a random password is printed once.
3. Load the data and start the app. The built app answers much faster than `pnpm dev`, which compiles each page the first time it is opened:

   ```bash
   pnpm install
   pnpm db:deploy
   pnpm demo:seed
   pnpm build
   pnpm start
   ```

   `demo:seed` takes under a minute on your own computer, but several minutes on a hosted database far away (about 4 minutes at 200 ms per
   round trip). It names each part as it saves it, so leave it running until it prints "Demo data loaded."

4. Open <http://localhost:3000> in **two browser windows**, one of them private: the student in one, the administrator in the other.

Practising changes the data (a seat is taken, the draft is published). To start again, create another empty database (for example
`eduschedule_demo2`), change `DATABASE_URL`, and repeat step 3 from `pnpm db:deploy`; `pnpm build` is not needed again.

| Account | Email | What it is for |
|---|---|---|
| Administrator | `admin@eduschedule.example` | Everything under Administration |
| Instructor | `vanna@eduschedule.example` | Dr. Sok Vanna, who teaches SAD301 |
| Student | `sophea@eduschedule.example` | Has two classes; registers during the demo |
| New student | `visal@eduschedule.example` | Optional: must replace a temporary password at the first sign-in |

All of them have the same password (`DEMO_PASSWORD`, or the one that was printed).

## Script (about ten minutes)

### 1. The problem (30 seconds)

> **និយាយ៖** ការចុះឈ្មោះដោយក្រដាស ឬ Excel ងាយមានបញ្ហា៖ ម៉ោងជាន់គ្នា ថ្នាក់លើសចំនួន និងបន្ទប់មួយប្រើដោយថ្នាក់ពីរ។ EduSchedule ការពារបញ្ហាទាំងនេះដោយស្វ័យប្រវត្តិ។

### 2. The student (3 minutes): sign in as Sophea

| Do | Expect | និយាយ |
|---|---|---|
| Open **Timetable** | SAD301 on Monday and Thursday, DB201 on Tuesday and Friday | នេះជាកាលវិភាគប្រចាំសប្តាហ៍របស់និស្សិត មានបន្ទប់ និងសាស្ត្រាចារ្យ។ |
| **Browse sections**, open **NET203 A**, press **Register for this section** | Step 2 (the check) stops it: it overlaps SAD301 on Monday, 08:00–09:30 | ប្រព័ន្ធប្រាប់ច្បាស់ថាជាន់ជាមួយមុខវិជ្ជាណា និងម៉ោងណា។ |
| Open **WEB202 A** | Full, 0 of 3 seats left, no register button | ថ្នាក់ពេញ មិនអាចចុះឈ្មោះលើសចំនួនបានទេ។ |
| Go back to **Browse sections**, choose the day **Saturday** (on a phone, open **Filters** first) and press **Apply** | Only NET203 B is left | អាចស្វែងរក និងច្រោះតាមថ្ងៃ ម៉ោង និងសាស្ត្រាចារ្យ។ |
| Open **NET203 B**, press **Register for this section**, then **Confirm registration** | The three steps turn green: registered | ជ្រើសថ្នាក់ម៉ោងផ្សេង ចុះឈ្មោះបានភ្លាម។ |
| Open **Timetable** again, then the **bell** | NET203 is on Saturday; there is a notification | កាលវិភាគ និងការជូនដំណឹងធ្វើបច្ចុប្បន្នភាពភ្លាមៗ។ |

### 3. The administrator (3 minutes): sign in as the administrator

| Do | Expect | និយាយ |
|---|---|---|
| Look at the **Dashboard** | Students, sections, registrations and seats | ទិន្នន័យទាំងនេះរាប់ចេញពី database ផ្ទាល់។ |
| **Sections**, edit **PRG102 A** (a draft), **Add a day**: Monday, 08:00 to 09:30, **Building A, Room 101**, then **Save changes** | Refused: SAD301 already uses that classroom | បន្ទប់មួយមិនអាចប្រើដោយថ្នាក់ពីរក្នុងម៉ោងតែមួយបានទេ។ |
| Change the classroom to **Building B, Room Lab 1**, choose the instructor **Dr. Sok Vanna**, and save | Refused: Dr. Sok Vanna already teaches SAD301 at that time | សាស្ត្រាចារ្យម្នាក់ក៏មិនអាចបង្រៀនថ្នាក់ពីរក្នុងម៉ោងតែមួយបានដែរ។ |
| Change the instructor to **Mr. Keo Samnang** and save | Saved | បន្ទប់ និងសាស្ត្រាចារ្យទំនេរ រក្សាទុកបាន។ |
| Edit it again, **Publish**, **Yes, publish** | Published; students can now see it | ក្រោយផ្សព្វផ្សាយ និស្សិតទើបមើលឃើញ ហើយថ្ងៃម៉ោងត្រូវចាក់សោ។ |
| **Sections**, **Roster** of NET203 B | Sophea is in the list | អ្នកគ្រប់គ្រងឃើញបញ្ជីឈ្មោះនិស្សិតក្នុងថ្នាក់។ |
| **Reports** | Enrollment, seat use and trends, with CSV export | របាយការណ៍សម្រាប់ការសម្រេចចិត្ត អាចទាញយកជា CSV។ |

### 4. The instructor (3 minutes): sign out, then sign in as Dr. Sok Vanna

Sign out and the language are in the menu under your photo or initials, at the top right.

| Do | Expect | និយាយ |
|---|---|---|
| Look at **My teaching** | SAD301 on Monday and Thursday | សាស្ត្រាចារ្យឃើញតែថ្នាក់ដែលខ្លួនបង្រៀនប៉ុណ្ណោះ។ |
| Under **My sections**, open SAD301 | **Class materials** at the top, then four students with their student ID and department | បញ្ជីឈ្មោះនិស្សិតក្នុងថ្នាក់ ដោយគ្មានលេខទូរស័ព្ទ ឬអ៊ីមែល ដើម្បីការពារព័ត៌មានផ្ទាល់ខ្លួន។ |
| In **Class materials**, press **Add a link**. Title `Week 3: Use cases`, link `https://en.wikipedia.org/wiki/Use_case`, then **Save** | The link is in the list | សាស្ត្រាចារ្យចែករំលែកស្លាយ វីដេអូ ឬឯកសារអានជាតំណភ្ជាប់ (ឧទាហរណ៍ Google Drive)។ |
| In Sophea's window: **My registrations**, open **Section details** of SAD301 | The new link is under **Class materials**; pressing it opens a new tab | មានតែនិស្សិតដែលបានចុះឈ្មោះក្នុងថ្នាក់នេះទេដែលមើលឃើញ។ Server ជាអ្នកពិនិត្យសិទ្ធិ។ |
| Press **Attendance**, then **Add class**, mark one student **L**, press **Everyone else present** and **Save** | "Saved." | កត់វត្តមានបានលឿន ប្រើសញ្ញាដូចសន្លឹក Excel របស់ BBU។ |
| Press **Scores** and type a quiz score | The total changes at once | ពិន្ទុសរុប និងពិន្ទុវត្តមានគណនាដោយស្វ័យប្រវត្តិ។ |

Sophea must still be signed in, in the other browser window. **Class materials** needs the latest `pnpm db:deploy`; without it the block is not
shown to instructors and students, and the administrator's section page says what to do. A database that was loaded before this feature
existed has no materials yet: add one or two beforehand.

**Attendance** and **Scores** need the latest `pnpm db:deploy`; without it these two pages say so. For a full sheet, sign in as the administrator:
**Sections**, **Roster** of ENG101 A in SEM-1, then **Attendance**. (A database that was loaded before this feature existed has no marks yet.)

### 5. Close (30 seconds)

> **និយាយ៖** ច្បាប់ទាំងអស់ត្រូវបានពិនិត្យនៅលើ server ក្នុង transaction តែមួយ ដូច្នេះទោះនិស្សិតច្រើននាក់ចុចក្នុងពេលតែមួយ ក៏មិនលើសចំនួន ឬជាន់ម៉ោងដែរ។

### If you are asked

- **Can a lecturer change anything?** The attendance, scores and class materials of the sections they teach, and nothing else. Administrators plan the sections,
  and create a lecturer's account from **Instructors**.
- **Can files be uploaded?** Not in this version: materials are links, so the files stay in Google Drive or YouTube, where the lecturer
  controls who can open them. EduSchedule hides the link from everyone else; it cannot lock the file itself.
- **What if two students take the last seat at once?** One gets it and the other is told that the section is full. Integration tests run this case
  against a real PostgreSQL database.
- **Is the Khmer wording final?** It is a draft that still needs a review by a native speaker.

## If something goes wrong

| Problem | What to do |
|---|---|
| Sign-in fails with the right password | The address must be exactly `http://localhost:3000`, the same as `BETTER_AUTH_URL`. |
| "Too many attempts" | Wait 15 minutes, or start again with a new empty database. |
| `demo:seed` says the database already holds data | `DATABASE_URL` points at a database in use. Create a new empty one; nothing was changed. |
| `demo:seed` was stopped before "Demo data loaded." | The data is incomplete, and running it again is refused. Start again with a new empty database. |
| `pnpm start` stops with an email message | Set `EMAIL_PROVIDER="none"` in `.env`. |
| Pages look unstyled, or buttons do nothing | The app was rebuilt while an old `pnpm start` was still running. Stop it with Ctrl+C and start it again. |
