"use client";

import { ErrorPage } from "@/components/error-panel";

/** What a student sees when their registrations page fails unexpectedly. */
export default function RegistrationsError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage retry={retry} testId="registrations-error" />;
}
