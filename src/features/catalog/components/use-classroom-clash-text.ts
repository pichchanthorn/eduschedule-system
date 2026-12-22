"use client";

import { useLocale, useTranslations } from "next-intl";
import { localizedTitle } from "@/domain/catalog";
import type { ClassroomClash } from "../errors";

/** The sentence for CLASSROOM_CONFLICT: which classroom, and which class has it when. Shared by the section and the term form. */
export function useClassroomClashText(): (clash: ClassroomClash) => string {
  const te = useTranslations("errors");
  const tsc = useTranslations("schedule");
  const locale = useLocale();
  return (clash) =>
    te("CLASSROOM_CONFLICT", {
      classroom: [clash.classroomBuilding ? tsc("buildingValue", { building: clash.classroomBuilding }) : null, tsc("roomValue", { room: clash.classroomName })].filter(Boolean).join(", "),
      course: `${clash.courseCode} ${localizedTitle(clash.courseTitleEn, clash.courseTitleKm, locale)}`,
      section: clash.sectionCode,
      term: clash.termCode,
      day: tsc(`days.${clash.day}`),
      start: clash.startTime,
      end: clash.endTime,
    });
}
