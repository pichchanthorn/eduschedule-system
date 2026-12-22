"use client";

import { ErrorPage } from "@/components/error-panel";

/** What an instructor sees when one of their pages fails unexpectedly. */
export default function TeachingError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage retry={retry} testId="teaching-error" />;
}
