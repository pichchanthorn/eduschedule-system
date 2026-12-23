import type { Metadata } from "next";
import { Armchair, DoorOpen, Pencil, Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { IconTile } from "@/components/admin/icon-tile";
import { FilterItem, ListFilter } from "@/components/admin/list-filter";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listClassrooms } from "@/features/catalog/classrooms";
import { Link } from "@/i18n/navigation";
import { toneAt } from "@/lib/tone";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "classrooms" });
  return { title: t("title") };
}

export default async function ClassroomsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("classrooms");
  const tcat = await getTranslations("catalog");
  const format = await getFormatter();
  const classrooms = await listClassrooms(admin.id);

  // Rooms of one building share a colour.
  const buildings = [...new Set(classrooms.map((classroom) => classroom.building))];
  const newClassroom = (
    <Button asChild>
      <Link href="/admin/classrooms/new">
        <Plus aria-hidden="true" />
        {t("new")}
      </Link>
    </Button>
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={DoorOpen}
        tone="bg-tone-2"
        title={t("title")}
        count={classrooms.length > 0 ? format.number(classrooms.length) : undefined}
        description={t("description")}
        action={classrooms.length > 0 ? newClassroom : null}
      />

      {classrooms.length === 0 ? (
        <EmptyState icon={DoorOpen} testId="classrooms-empty" action={newClassroom}>
          {t("empty")}
        </EmptyState>
      ) : (
        <ListFilter
          placeholder={t("searchPlaceholder")}
          chips={(["active", "inactive"] as const).map((value) => ({ value, label: t(value) }))}
          entries={classrooms.map((classroom) => ({ id: classroom.id, text: [classroom.building, classroom.name].filter(Boolean).join(" "), group: classroom.isActive ? "active" : "inactive" }))}
        >
          {/* Below 768px each row becomes a card (see the table component), so nothing scrolls sideways. */}
          <Table stackOnMobile data-testid="classrooms-table">
            <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{t("name")}</TableHead>
                <TableHead>{t("building")}</TableHead>
                <TableHead>{t("seats")}</TableHead>
                <TableHead>{tcat("fields.status")}</TableHead>
                <TableHead>
                  <span className="sr-only">{tcat("list.actionsColumn")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {classrooms.map((classroom) => (
                <FilterItem key={classroom.id} id={classroom.id}>
                  <TableRow>
                    <TableCell className="font-semibold [overflow-wrap:anywhere]">
                      <span className="flex items-center gap-3.5">
                        <IconTile icon={DoorOpen} tone={classroom.isActive ? toneAt(buildings.indexOf(classroom.building)) : "bg-secondary"} />
                        <span className="min-w-0">{classroom.name}</span>
                      </span>
                    </TableCell>
                    <TableCell label={t("building")} className="[overflow-wrap:anywhere]">
                      {classroom.building ?? <span className="text-muted-foreground">{t("notSet")}</span>}
                    </TableCell>
                    <TableCell label={t("seats")}>
                      {classroom.capacity === null ? (
                        <span className="text-muted-foreground">{t("notSet")}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 tabular-nums">
                          <Armchair aria-hidden="true" className="size-4 text-muted-foreground" />
                          {classroom.capacity}
                        </span>
                      )}
                    </TableCell>
                    <TableCell label={tcat("fields.status")}>
                      <Badge variant={classroom.isActive ? "success" : "secondary"}>{t(classroom.isActive ? "active" : "inactive")}</Badge>
                    </TableCell>
                    <TableCell className="text-end max-md:pt-2 max-md:text-start">
                      <Button asChild variant="outline" size="sm" className="max-md:w-full">
                        <Link href={`/admin/classrooms/${classroom.id}`}>
                          <Pencil aria-hidden="true" />
                          {tcat("actions.edit")}
                          <span className="sr-only"> {[classroom.building, classroom.name].filter(Boolean).join(" ")}</span>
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
