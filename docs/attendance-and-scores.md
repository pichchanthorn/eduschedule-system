# Attendance and scores

Instructors at BBU keep one Excel sheet for each subject: students in rows, class dates in columns, a code in each cell, and the scores beside
them. These pages are that sheet. Its structure was the model; no student data from a real sheet is in this repository, and everybody in the
demo data is invented.

## Who can do what

| Who | What |
|---|---|
| The section's **instructor** | Marks attendance, types scores, changes the section's weights and limits, downloads the CSV file. Only for **published** sections they teach; any other section is a 404. |
| **Administrators** | The same, for every published section (**Sections**, **Roster**, then **Attendance** or **Scores**). |
| A **student** | Reads their own attendance and scores (**Attendance and scores**, a button on **Overview** and on **My registrations**), as soon as they are saved. Never another student's. |

Every function checks this in the database itself (`src/features/gradebook/gradebook.ts`). Names and student IDs are shown to instructors; phone
numbers, dates of birth and email addresses are not, and are not in the CSV file.

## Attendance

| Code | Meaning | ខ្មែរ |
|---|---|---|
| 1 | Present | វត្តមាន |
| A | Absent without permission | ឈប់អត់ច្បាប់ |
| P | Absent with permission | ឈប់មានច្បាប់ |
| L | Late | មកយឺត |
| D | Discipline problem | ខុសវិន័យ |
| Q | Quit | ឈប់រៀន |

- An instructor adds a class for each time the section meets: a day of the term, up to today, at most four on one day. Then they mark the students,
  one class at a time (a phone) or in the whole sheet (a laptop; Enter and the arrow keys move between cells).
- Only the changed cells are sent, and all of them are saved or none is. Two people who fill in different cells do not undo each other's work;
  for the same cell the last save wins. The database keeps who saved a cell last, and when. There is no history of older values.
- Removing a class removes its marks. The page asks first.
- The rows are the students registered now. If a student leaves, their marks and scores are kept but not shown; they are back if the student
  registers again.

## Scores

Scores are typed in points of the final 100, up to two decimals. The usual weights are filled in and can be changed for each section
(**Weights and limits** under the scores). They must add up to 100, and a weight of 0 removes a part.

| Part | Weight |
|---|---|
| Attendance (worked out) | 5 |
| Participation | 5 |
| Quiz | 10 |
| Lab | 10 |
| Mini project | 10 |
| Mid-term exam | 20 |
| **Before the final exam** | **60** |
| Final exam | 40 |

- **Attendance score** = classes with a 1 ÷ planned classes (30) × 5. This is the sheet's own formula: L, P and D earn no attendance points.
- **Total** = everything before the final + the final − 5 for each D, and never below 0.
- An empty field means "not scored yet". It adds nothing to the total, but is not shown as 0.

## Warnings

| Shown | When |
|---|---|
| **No final exam** | 10 late arrivals or more. The final cannot be typed in, and one saved earlier counts as 0. |
| **At risk** | 6 absences without permission or more, or half of the late limit (5). |
| **Quit** | The latest mark is Q. |

## From the sheet, and what we assumed

From the sheet: the codes, the weights, the attendance formula, 5 points off for each discipline problem, and 10 late arrivals barring the final.

Assumed, because the sheet does not say; please check with a lecturer:

- "At risk" starts at 6 absences (a fifth of 30 classes). It can be changed for each section.
- The attendance **percentage** counts 1, L and D as having come, over the classes that have a mark. It is for information; the attendance
  **score** uses the sheet's formula above.
- Two quizzes, or two assignments, are averaged by the instructor and typed as one score.
- Students see a score as soon as it is saved; there is no separate "publish" step.
- On the sheet, a red name (barred from the final for another reason) and an orange name (repeating the subject) are coloured by hand. The
  application has only the automatic warnings above.

Not built: letter grades and GPA, importing an Excel file, notifications about scores, and a history of changes.

## The migration

`20261223180000_attendance_grades` adds four tables (`class_session`, `attendance_mark`, `section_score`, `section_grading`) and two types. It
changes nothing that exists. Before it has run, the attendance and score pages show "the database needs an update" and every other page works.
