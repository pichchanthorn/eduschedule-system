import { getTranslations } from "next-intl/server";
import { TeachingShell } from "@/components/layout/teaching-shell";

/**
 * Shown at once while an instructor's timetable loads: the same frame, a status message for screen readers, and quiet blocks. It is in
 * this folder so that it does not cover the class list: a page that starts with a loading screen is sent as 200, never as 404.
 */
export default async function Loading() {
  const t = await getTranslations("common");

  return (
    <TeachingShell current="teaching">
      <div aria-busy="true" className="space-y-6" data-testid="teaching-loading">
        <p role="status" className="text-muted-foreground">
          {t("loading")}
        </p>
        <div aria-hidden="true" className="h-64 rounded-2xl border border-border/60 bg-card motion-safe:animate-pulse md:bg-muted" />
      </div>
    </TeachingShell>
  );
}
