import { localizedTitle } from "@/domain/catalog";
import type { ClassroomDto } from "./classrooms";
import type { CourseDto } from "./courses";
import type { InstructorDto } from "./instructors";
import type { TermDto } from "./terms";

/** One choice in a course, term, classroom or instructor list. The label is built on the server, in the admin's language. */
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

/** What the course photo is drawn from, for the panel beside the section form. */
export interface CoursePhoto {
  code: string;
  imageKey: CourseDto["imageKey"];
  posterUploadId: string | null;
}

/** The photo of each course, by course id. */
export function coursePhotos(courses: readonly CourseDto[]): Record<string, CoursePhoto> {
  return Object.fromEntries(courses.map(({ id, code, imageKey, posterUploadId }) => [id, { code, imageKey, posterUploadId }]));
}

export function termOptions(terms: readonly TermDto[], locale: string): SectionOption[] {
  return terms.map((term) => ({
    id: term.id,
    label: `${term.code} — ${localizedTitle(term.nameEn, term.nameKm, locale)}`,
  }));
}

/**
 * The classrooms a section may choose: the active ones, and any it already uses even if that one has become inactive (otherwise the
 * form would silently drop it). `labels` holds the translated pieces: the page knows the language, this function does not.
 */
export function classroomOptions(
  classrooms: readonly ClassroomDto[],
  usedIds: readonly (string | null)[],
  labels: { building: (building: string) => string; room: (room: string) => string; seats: (seats: number) => string; inactive: string },
): SectionOption[] {
  return classrooms
    .filter((classroom) => classroom.isActive || usedIds.includes(classroom.id))
    .map((classroom) => {
      const place = [classroom.building ? labels.building(classroom.building) : null, labels.room(classroom.name)].filter(Boolean).join(", ");
      const notes = [classroom.capacity === null ? null : labels.seats(classroom.capacity), classroom.isActive ? null : labels.inactive].filter(Boolean).join(", ");
      return { id: classroom.id, label: notes ? `${place} (${notes})` : place };
    });
}

/**
 * The instructors a section may choose: the active ones, and the one it already has even if that one has become inactive. The email
 * address is added only where two choices would otherwise read the same.
 */
export function instructorOptions(instructors: readonly InstructorDto[], usedId: string | null, labels: { inactive: string }): SectionOption[] {
  const offered = instructors.filter((instructor) => instructor.isActive || instructor.id === usedId);
  const key = (name: string) => name.toLowerCase();
  return offered.map((instructor) => {
    const sharesName = offered.some((other) => other.id !== instructor.id && key(other.name) === key(instructor.name));
    const notes = [sharesName ? instructor.email : null, instructor.isActive ? null : labels.inactive].filter(Boolean).join(", ");
    return { id: instructor.id, label: notes ? `${instructor.name} (${notes})` : instructor.name };
  });
}
