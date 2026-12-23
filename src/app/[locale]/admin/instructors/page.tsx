import type { Metadata } from "next";
import { Pencil, Plus, Presentation } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { FilterItem, ListFilter } from "@/components/admin/list-filter";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { PeopleTabs } from "@/components/layout/people-tabs";
import { UserAvatar } from "@/components/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listInstructors } from "@/features/catalog/instructors";
import { listSectionUsage } from "@/features/catalog/usage";
import { Link } from "@/i18n/navigation";
import { toneAt } from "@/lib/tone";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "instructors" });
  return { title: t("title") };
}

export default async function InstructorsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("instructors");
  const tcat = await getTranslations("catalog");
  const format = await getFormatter();
  const [instructors, usageOf] = await Promise.all([listInstructors(admin.id), listSectionUsage(admin.id, "instructorId")]);

  const newInstructor = (
    <Button asChild>
      <Link href="/admin/instructors/new">
        <Plus aria-hidden="true" />
        {t("new")}
      </Link>
    </Button>
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Presentation}
        tone="bg-tone-3"
        title={t("title")}
        count={instructors.length > 0 ? format.number(instructors.length) : undefined}
        description={t("description")}
        action={instructors.length > 0 ? newInstructor : null}
      />

      <PeopleTabs current="instructors" />

      {instructors.length === 0 ? (
        <EmptyState icon={Presentation} testId="instructors-empty" action={newInstructor}>
          {t("empty")}
        </EmptyState>
      ) : (
        <ListFilter
          placeholder={t("searchPlaceholder")}
          chips={(["active", "inactive"] as const).map((value) => ({ value, label: t(value) }))}
          entries={instructors.map((instructor) => ({ id: instructor.id, text: [instructor.name, instructor.email].filter(Boolean).join(" "), group: instructor.isActive ? "active" : "inactive" }))}
        >
          {/* Below 768px each row becomes a card (see the table component), so nothing scrolls sideways. */}
          <Table stackOnMobile data-testid="instructors-table">
            <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{t("name")}</TableHead>
                <TableHead>{t("sectionsColumn")}</TableHead>
                <TableHead>{tcat("fields.status")}</TableHead>
                <TableHead>
                  <span className="sr-only">{tcat("list.actionsColumn")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {instructors.map((instructor, index) => (
                <FilterItem key={instructor.id} id={instructor.id}>
                  <TableRow>
                    <TableCell className="[overflow-wrap:anywhere]">
                      <div className="flex items-center gap-3.5">
                        <UserAvatar userId={instructor.id} name={instructor.name} size="sm" className={instructor.isActive ? toneAt(index) : "bg-secondary"} />
                        <div className="min-w-0">
                          <p className="font-semibold">{instructor.name}</p>
                          <p className="text-muted-foreground">{instructor.email ?? t("noEmail")}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell label={t("sectionsColumn")} className="tabular-nums">
                      {usageOf(instructor.id).total}
                    </TableCell>
                    <TableCell label={tcat("fields.status")}>
                      <Badge variant={instructor.isActive ? "success" : "secondary"}>{t(instructor.isActive ? "active" : "inactive")}</Badge>
                    </TableCell>
                    <TableCell className="text-end max-md:pt-2 max-md:text-start">
                      <Button asChild variant="outline" size="sm" className="max-md:w-full">
                        <Link href={`/admin/instructors/${instructor.id}`}>
                          <Pencil aria-hidden="true" />
                          {tcat("actions.edit")}
                          <span className="sr-only"> {instructor.name}</span>
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                </FilterItem>
              ))}
            </TableBody>
          </Table>
        </ListFilter>
      )}
    </div>
  );
}
