"use client";

import { ErrorPage } from "@/components/error-panel";

/** The last resort for a page that fails unexpectedly and has no error page of its own. */
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage retry={retry} testId="page-error" />;
}
