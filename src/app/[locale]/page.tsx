import { setRequestLocale } from "next-intl/server";
import { homePathFor } from "@/domain/account";
import { redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/server/session";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  redirect({ href: user ? homePathFor(user) : "/login", locale });
}
