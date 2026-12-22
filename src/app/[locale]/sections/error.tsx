"use client";

import { ErrorPage } from "@/components/error-panel";

/** What a student sees when a page under /sections fails unexpectedly. */
export default function SectionsError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage retry={retry} testId="sections-error" />;
}
