"use client";

import { useLocale, useTranslations } from "next-intl";
import { localizedTitle } from "@/domain/catalog";
import type { CatalogErrorCode, CatalogErrorDetails, ClashingClass } from "../errors";

/**
 * The sentence for CLASSROOM_CONFLICT and INSTRUCTOR_CONFLICT: who or what is not free, and which class has them when. Null for every
 * other error. Shared by the section and the term form.
 */
export function useClashText(): (error: { code: CatalogErrorCode } & CatalogErrorDetails) => string | null {
  const te = useTranslations("errors");
  const tsc = useTranslations("schedule");
  const locale = useLocale();
  const heldBy = (clash: ClashingClass) => ({
    course: `${clash.courseCode} ${localizedTitle(clash.courseTitleEn, clash.courseTitleKm, locale)}`,
    section: clash.sectionCode,
    term: clash.termCode,
    day: tsc(`days.${clash.day}`),
    start: clash.startTime,
    end: clash.endTime,
  });
  return ({ code, classroomClash, instructorClash }) => {
    if (code === "CLASSROOM_CONFLICT" && classroomClash) {
      const building = classroomClash.classroomBuilding ? tsc("buildingValue", { building: classroomClash.classroomBuilding }) : null;
      return te(code, { classroom: [building, tsc("roomValue", { room: classroomClash.classroomName })].filter(Boolean).join(", "), ...heldBy(classroomClash) });
    }
    if (code === "INSTRUCTOR_CONFLICT" && instructorClash) return te(code, { instructor: instructorClash.instructorName, ...heldBy(instructorClash) });
    return null;
  };
}
