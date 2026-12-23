import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { GradebookView } from "@/features/gradebook/components/gradebook-view";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "gradebook" });
  return { title: t("tabs.grades") };
}

// Rendered on every request: it shows the section's marks and scores as they are now, so it must never come from a cache.
export default async function AdminGradesPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireAdmin();
  return (
    <div className="space-y-6">
      <GradebookView area="admin" view="grades" actorId={user.id} sectionId={id} locale={locale} />
    </div>
  );
}
