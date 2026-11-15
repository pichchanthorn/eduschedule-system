import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { AdminShell } from "@/components/layout/admin-shell";
import { requireAdmin } from "@/server/session";

/**
 * The frame for every page under /admin. The check here is an extra layer: a layout is not run again when the admin
 * moves between pages, so each page still checks the sign-in and the ADMIN role itself, and the data functions check
 * the role in the database.
 */
export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  return <AdminShell userName={admin.name}>{children}</AdminShell>;
}
