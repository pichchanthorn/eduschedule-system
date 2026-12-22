import { getTranslations } from "next-intl/server";
import { TeachingShell } from "@/components/layout/teaching-shell";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/server/session";

/** A section that does not exist, or that this instructor does not teach: the page never says which. */
export default async function ClassListNotFound() {
  const t = await getTranslations("teaching");
  const user = await getCurrentUser();

  return (
    <TeachingShell current="teaching" userName={user?.name}>
      <div className="student-card space-y-4 rounded-2xl border border-border/60 bg-card px-4 py-10 text-center" data-testid="class-list-not-found">
        <h1 className="text-xl font-semibold">{t("notFoundTitle")}</h1>
        <p className="text-muted-foreground">{t("notFoundDescription")}</p>
        <Button asChild>
          <Link href="/teaching">{t("back")}</Link>
        </Button>
      </div>
    </TeachingShell>
  );
}
