import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseIdFilter } from "@/domain/catalog";
import { listCourses } from "@/features/catalog/courses";
import { SectionForm } from "@/features/catalog/components/section-form";
import { courseOptions, termOptions } from "@/features/catalog/section-options";
import { listTerms } from "@/features/catalog/terms";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "sections" });
  return { title: t("createTitle") };
}

export default async function NewSectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("sections");

  const [courses, terms] = await Promise.all([listCourses(admin.id), listTerms(admin.id)]);
  // A pre-selected term must be one that exists; anything else in the URL is ignored.
  const requestedTerm = parseIdFilter((await searchParams).term);
  const defaultTermId = terms.find((term) => term.id === requestedTerm)?.id;

  return (
    <>
      <SiteHeader userName={admin.name} />
      <main id="main" className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>{t("createTitle")}</h1>
            </CardTitle>
            <CardDescription>{t("createDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            {courses.length === 0 || terms.length === 0 ? (
              <div className="space-y-4" data-testid="section-prerequisites">
                <p>{t("needCourseAndTerm")}</p>
                <div className="flex flex-wrap gap-3">
                  <Button asChild>
                    <Link href="/admin/courses">{t("goToCourses")}</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/admin/terms">{t("goToTerms")}</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <SectionForm
                courses={courseOptions(courses, locale)}
                terms={termOptions(terms, locale)}
                {...(defaultTermId ? { defaultTermId } : {})}
              />
            )}
          </CardContent>
        </Card>
      </main>
    </>
  );
}
