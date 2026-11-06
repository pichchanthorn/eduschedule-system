import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localizedTitle } from "@/domain/catalog";
import { listCourses } from "@/features/catalog/courses";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "courses" });
  return { title: t("title") };
}

export default async function CoursesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("courses");
  const tcat = await getTranslations("catalog");
  const tc = await getTranslations("common");
  const courses = await listCourses(admin.id);

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader userName={admin.name} />
      <main id="main" className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>
            <p className="text-muted-foreground">{t("description")}</p>
          </div>
          <Button asChild>
            <Link href="/admin/courses/new">
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        </div>

        {courses.length === 0 ? (
          <p data-testid="courses-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <Table data-testid="courses-table">
            <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{tcat("fields.code")}</TableHead>
                <TableHead>{t("titleColumn")}</TableHead>
                <TableHead>{tcat("fields.credits")}</TableHead>
                <TableHead>
                  <span className="sr-only">{tcat("list.actionsColumn")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {courses.map((course) => (
                <TableRow key={course.id}>
                  <TableCell className="font-medium">{course.code}</TableCell>
                  <TableCell>{localizedTitle(course.titleEn, course.titleKm, locale)}</TableCell>
                  <TableCell>{course.credits}</TableCell>
                  <TableCell className="text-end">
                    <Button asChild variant="outline">
                      <Link href={`/admin/courses/${course.id}`}>
                        {tcat("actions.edit")}
                        <span className="sr-only"> {course.code}</span>
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <Button asChild variant="outline">
          <Link href="/admin">{t("backToAdmin")}</Link>
        </Button>
      </main>
    </>
  );
}
