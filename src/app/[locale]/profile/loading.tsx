import { getTranslations } from "next-intl/server";
import { StudentShell } from "@/components/layout/student-shell";

/** Shown at once while the student's profile and account details load: the page's own frame, a status message for screen readers, and quiet blocks in place of the cards. */
export default async function Loading() {
  const t = await getTranslations("common");

  return (
    <StudentShell current="profile">
      <div aria-busy="true" className="space-y-6" data-testid="profile-loading">
        <p role="status" className="text-muted-foreground">
          {t("loading")}
        </p>
        <div aria-hidden="true" className="grid gap-6 xl:grid-cols-2">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="h-48 rounded-3xl border border-border/60 bg-card motion-safe:animate-pulse" />
          ))}
        </div>
      </div>
    </StudentShell>
  );
}
