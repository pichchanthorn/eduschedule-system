"use client";

import { ErrorPage } from "@/components/error-panel";

/** What a student sees when their timetable page fails unexpectedly. */
export default function TimetableError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage retry={retry} testId="timetable-error" />;
}
