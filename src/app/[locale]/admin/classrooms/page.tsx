import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listClassrooms } from "@/features/catalog/classrooms";
import { Link } from "@/i18n/navigation";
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
  const classrooms = await listClassrooms(admin.id);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild>
            <Link href="/admin/classrooms/new">
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        }
      />

      {classrooms.length === 0 ? (
        <p data-testid="classrooms-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        // Below 768px each row becomes a card (see the table component), so nothing scrolls sideways.
        <Table stackOnMobile data-testid="classrooms-table">
          <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{t("building")}</TableHead>
              <TableHead>{t("name")}</TableHead>
              <TableHead>{t("seats")}</TableHead>
              <TableHead>{tcat("fields.status")}</TableHead>
              <TableHead>
                <span className="sr-only">{tcat("list.actionsColumn")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {classrooms.map((classroom) => (
              <TableRow key={classroom.id}>
                <TableCell label={t("building")} className="[overflow-wrap:anywhere]">
                  {classroom.building ?? <span className="text-muted-foreground">{t("notSet")}</span>}
                </TableCell>
                <TableCell label={t("name")} className="font-medium [overflow-wrap:anywhere]">
                  {classroom.name}
                </TableCell>
                <TableCell label={t("seats")}>{classroom.capacity ?? <span className="text-muted-foreground">{t("notSet")}</span>}</TableCell>
                <TableCell label={tcat("fields.status")}>
                  <Badge variant={classroom.isActive ? "success" : "secondary"}>{t(classroom.isActive ? "active" : "inactive")}</Badge>
                </TableCell>
                <TableCell className="text-end max-md:pt-2 max-md:text-start">
                  <Button asChild variant="outline">
                    <Link href={`/admin/classrooms/${classroom.id}`}>
                      {tcat("actions.edit")}
                      <span className="sr-only">
                        {" "}
                        {[classroom.building, classroom.name].filter(Boolean).join(" ")}
                      </span>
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
