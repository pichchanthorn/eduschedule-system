import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { PeopleTabs } from "@/components/layout/people-tabs";
import { UserAvatar } from "@/components/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listInstructors } from "@/features/catalog/instructors";
import { Link } from "@/i18n/navigation";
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
  const instructors = await listInstructors(admin.id);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild>
            <Link href="/admin/instructors/new">
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        }
      />

      <PeopleTabs current="instructors" />

      {instructors.length === 0 ? (
        <p data-testid="instructors-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        // Below 768px each row becomes a card (see the table component), so nothing scrolls sideways.
        <Table stackOnMobile data-testid="instructors-table">
          <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{t("name")}</TableHead>
              <TableHead>{t("email")}</TableHead>
              <TableHead>{tcat("fields.status")}</TableHead>
              <TableHead>
                <span className="sr-only">{tcat("list.actionsColumn")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {instructors.map((instructor) => (
              <TableRow key={instructor.id}>
                <TableCell label={t("name")} className="font-medium [overflow-wrap:anywhere]">
                  <span className="flex items-center gap-3">
                    <UserAvatar userId={instructor.id} name={instructor.name} size="xs" />
                    <span className="min-w-0">{instructor.name}</span>
                  </span>
                </TableCell>
                <TableCell label={t("email")} className="[overflow-wrap:anywhere]">
                  {instructor.email ?? <span className="text-muted-foreground">{t("notSet")}</span>}
                </TableCell>
                <TableCell label={tcat("fields.status")}>
                  <Badge variant={instructor.isActive ? "success" : "secondary"}>{t(instructor.isActive ? "active" : "inactive")}</Badge>
                </TableCell>
                <TableCell className="text-end max-md:pt-2 max-md:text-start">
                  <Button asChild variant="outline">
                    <Link href={`/admin/instructors/${instructor.id}`}>
                      {tcat("actions.edit")}
                      <span className="sr-only"> {instructor.name}</span>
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
