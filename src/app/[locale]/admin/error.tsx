"use client";

import { ErrorPanel } from "@/components/error-panel";

/** An administration page that failed unexpectedly. The admin layout still draws the menu around it. */
export default function AdminError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorPanel retry={retry} testId="admin-error" />;
}
