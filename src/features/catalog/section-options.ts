import { localizedTitle } from "@/domain/catalog";
import type { CourseDto } from "./courses";
import type { TermDto } from "./terms";

/** One choice in a course or term list. The label is built on the server, in the admin's language. */
export interface SectionOption {
  id: string;
  label: string;
}

/** "SAD101 — Systems Analysis and Design": the code first, because that is what admins recognise. */
export function courseOptions(courses: readonly CourseDto[], locale: string): SectionOption[] {
  return courses.map((course) => ({
    id: course.id,
    label: `${course.code} — ${localizedTitle(course.titleEn, course.titleKm, locale)}`,
  }));
}

export function termOptions(terms: readonly TermDto[], locale: string): SectionOption[] {
  return terms.map((term) => ({
    id: term.id,
    label: `${term.code} — ${localizedTitle(term.nameEn, term.nameKm, locale)}`,
  }));
}
