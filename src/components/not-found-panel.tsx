import { SearchX } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/** What a missing page says, inside whichever frame shows it. The front door ("/") sends each person to their own first page. */
export async function NotFoundPanel() {
  const t = await getTranslations("notFound");

  return (
    <div className="mx-auto w-full max-w-lg space-y-4 rounded-2xl border border-border bg-card px-6 py-12 text-center shadow-sm" data-testid="page-not-found">
      <span aria-hidden="true" className="mx-auto grid size-14 place-items-center rounded-2xl bg-accent text-accent-foreground">
        <SearchX className="size-7" />
      </span>
      <h1 className="text-2xl leading-normal font-semibold text-balance">{t("title")}</h1>
      <p className="text-pretty text-muted-foreground">{t("description")}</p>
      <Button asChild>
        <Link href="/">{t("home")}</Link>
      </Button>
    </div>
  );
}
