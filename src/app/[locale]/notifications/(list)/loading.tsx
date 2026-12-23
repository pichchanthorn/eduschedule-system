import { getTranslations } from "next-intl/server";
import { StudentShell } from "@/components/layout/student-shell";

/** In the (list) group, so it does not cover [id], whose missing notifications must stay a real 404. Shown at once while the notifications load: the page's own frame, a status message for screen readers, and quiet blocks in place of the cards. */
export default async function Loading() {
  const t = await getTranslations("common");

  return (
    <StudentShell current="notifications">
      <div aria-busy="true" className="space-y-6" data-testid="notifications-loading">
        <p role="status" className="text-muted-foreground">
          {t("loading")}
        </p>
        <div aria-hidden="true" className="space-y-3">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="h-28 rounded-3xl border border-border/60 bg-card motion-safe:animate-pulse" />
          ))}
        </div>
      </div>
    </StudentShell>
  );
}
