import { getTranslations } from "next-intl/server";

/**
 * Shown at once while the student's pages under /sections load. It sits inside the page layout and has no
 * header of its own (the header belongs to each page), so it is just a labelled placeholder: a status
 * message for screen readers, and quiet grey blocks that stand in for the cards.
 */
export default async function Loading() {
  const t = await getTranslations("common");

  return (
    <main id="main" aria-busy="true" className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8" data-testid="sections-loading">
      <p role="status" className="text-muted-foreground">
        {t("loading")}
      </p>
      <div aria-hidden="true" className="grid gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map((n) => (
          <div key={n} className="h-36 rounded-xl border bg-card motion-safe:animate-pulse" />
        ))}
      </div>
    </main>
  );
}
