import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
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
  const courses = await listCourses(admin.id);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild>
            <Link href="/admin/courses/new">
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        }
      />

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
              <TableHead className="sticky end-0 bg-secondary">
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
                <TableCell className="sticky end-0 bg-card text-end shadow-[-8px_0_8px_-8px_rgb(15_23_42/0.18)]">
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
    </div>
  );
}
