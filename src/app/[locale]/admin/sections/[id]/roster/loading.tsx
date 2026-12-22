import { getTranslations } from "next-intl/server";

/**
 * Shown at once while the roster loads. It sits inside the admin frame (the layout above), with a status message for screen readers and
 * quiet blocks where the section summary, the numbers and the table will be.
 */
export default async function Loading() {
  const t = await getTranslations("common");

  return (
    <div aria-busy="true" className="space-y-6" data-testid="roster-loading">
      <p role="status" className="text-muted-foreground">
        {t("loading")}
      </p>
      <div aria-hidden="true" className="space-y-4">
        <div className="h-32 rounded-xl border border-border bg-card motion-safe:animate-pulse md:bg-muted" />
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((n) => (
            <div key={n} className="h-20 rounded-xl border border-border bg-card motion-safe:animate-pulse md:bg-muted" />
          ))}
        </div>
        <div className="h-48 rounded-xl border border-border bg-card motion-safe:animate-pulse md:bg-muted" />
      </div>
    </div>
  );
}
