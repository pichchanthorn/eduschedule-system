/** The select that reads who teaches a section. */
export const instructorNameSelect = { instructorName: true, instructor: { select: { name: true } } } as const;

/** Who teaches a section, as it is shown: the instructor's current name, or else the name typed for it, or null. */
export function shownInstructorName(row: { instructorName: string | null; instructor: { name: string } | null }): string | null {
  return row.instructor?.name ?? row.instructorName;
}
