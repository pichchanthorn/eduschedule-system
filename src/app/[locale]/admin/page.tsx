import type { Metadata } from "next";
import { BookOpen, CalendarRange, Layers, UserPlus, type LucideIcon } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

// One entry per admin tool. A tool is only linked once its pages exist; until then its card says
// "Coming soon" rather than pointing at a route that would 404. Each slice flips one `available`.
const ADMIN_TOOLS: readonly {
  key: "students" | "courses" | "terms" | "sections";
  href: string;
  icon: LucideIcon;
  available: boolean;
}[] = [
  { key: "students", href: "/admin/students/new", icon: UserPlus, available: true },
  { key: "courses", href: "/admin/courses", icon: BookOpen, available: true },
  { key: "terms", href: "/admin/terms", icon: CalendarRange, available: true },
  { key: "sections", href: "/admin/sections", icon: Layers, available: true },
];

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "admin" });
  return { title: t("title") };
}

export default async function AdminHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("admin");
  const tc = await getTranslations("common");

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader userName={admin.name} />
      <main id="main" className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>

        <ul className="grid gap-4 sm:grid-cols-2">
          {ADMIN_TOOLS.map(({ key, href, icon: Icon, available }) => (
            <li key={key} data-testid={`admin-tool-${key}`}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Icon aria-hidden="true" className="size-5 text-primary" />
                    <h2>{t(`tools.${key}.title`)}</h2>
                  </CardTitle>
                  <CardDescription>{t(`tools.${key}.description`)}</CardDescription>
                </CardHeader>
                <CardContent className="mt-auto">
                  {available ? (
                    <Button asChild>
                      <Link href={href}>{t("open")}</Link>
                    </Button>
                  ) : (
                    <Badge variant="secondary">{t("comingSoon")}</Badge>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>

        <Button asChild variant="outline">
          <Link href="/account">{t("back")}</Link>
        </Button>
      </main>
    </>
  );
}
