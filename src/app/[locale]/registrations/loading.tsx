import { getTranslations } from "next-intl/server";
import { StudentShell } from "@/components/layout/student-shell";

/**
 * Shown at once while the student's registrations load. It draws the same student frame the page will use
 * (the name and Sign out appear when the page arrives), with a status message for screen readers and quiet
 * blocks that stand in for the cards.
 */
export default async function Loading() {
  const t = await getTranslations("common");

  return (
    <StudentShell current="registrations">
      <div aria-busy="true" className="space-y-6" data-testid="registrations-loading">
        <p role="status" className="text-muted-foreground">
          {t("loading")}
        </p>
        <div aria-hidden="true" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="h-44 rounded-2xl border border-border/60 bg-card motion-safe:animate-pulse md:bg-muted" />
          ))}
        </div>
      </div>
    </StudentShell>
  );
}
