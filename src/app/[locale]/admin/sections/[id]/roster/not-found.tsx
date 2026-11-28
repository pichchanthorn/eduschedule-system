import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/** An unknown or malformed section id: a plain "not found" in the visitor's language (the default 404 is English only), with the way back. */
export default async function RosterNotFound() {
  const t = await getTranslations("roster");

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 rounded-xl border border-border bg-card px-4 py-10 text-center shadow-[var(--shadow-admin)]" data-testid="roster-not-found">
      <h1 className="text-xl font-semibold">{t("notFoundTitle")}</h1>
      <p className="text-muted-foreground">{t("notFoundDescription")}</p>
      <Button asChild>
        <Link href="/admin/sections">{t("backToSections")}</Link>
      </Button>
    </div>
  );
}
