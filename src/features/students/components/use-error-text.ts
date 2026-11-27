"use client";

import { useLocale, useTranslations } from "next-intl";
import { localizedTitle } from "@/domain/catalog";
import type { ScheduleConflictInfo } from "@/features/registration/errors";

/**
 * Turns an error code from an action into text in the current language. A code with no message (it should not happen:
 * a test checks that every code has one) reads as the general "something went wrong", never as a raw code.
 *
 * A schedule conflict also carries WHICH section it clashes with and when; that is what the sentence is made of ("overlaps with
 * CS101 Databases (section A) on Monday, 09:00–10:30"). Without those facts the sentence cannot be written, so it reads as
 * the general message.
 */
export function useErrorText(): (code: string, conflict?: ScheduleConflictInfo | undefined) => string {
  const te = useTranslations("errors");
  const tDay = useTranslations("schedule.days");
  const locale = useLocale();
  return (code, conflict) => {
    if (code === "SCHEDULE_CONFLICT") {
      if (!conflict) return te("UNKNOWN");
      return te("SCHEDULE_CONFLICT", {
        course: `${conflict.courseCode} ${localizedTitle(conflict.courseTitleEn, conflict.courseTitleKm, locale)}`,
        section: conflict.sectionCode,
        day: tDay(String(conflict.day) as never),
        start: conflict.startTime,
        end: conflict.endTime,
      });
    }
    return te.has(code as never) ? te(code as never) : te("UNKNOWN");
  };
}
