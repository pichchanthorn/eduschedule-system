import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { TeachingShell } from "@/components/layout/teaching-shell";
import { GradebookView } from "@/features/gradebook/components/gradebook-view";
import { requireInstructor } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "gradebook" });
  return { title: t("tabs.attendance") };
}

// Rendered on every request: it shows the section's marks and scores as they are now, so it must never come from a cache.
export default async function TeachingAttendancePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireInstructor();
  return (
    <TeachingShell current="teaching" userName={user.name}>
      <GradebookView area="teaching" view="attendance" actorId={user.id} sectionId={id} locale={locale} />
    </TeachingShell>
  );
}
