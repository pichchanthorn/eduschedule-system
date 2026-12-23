"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";

/** `full` is the row in the profile menu: the whole width, and the words at every size. */
export function SignOutButton({ full = false }: { full?: boolean }) {
  const t = useTranslations("common");
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <Button type="button" variant="outline" size={full ? "default" : "sm"} className={full ? "w-full" : undefined} onClick={onClick} disabled={pending}>
      <LogOut aria-hidden="true" />
      {/* Icon only on phones, so the header fits a narrow screen; the label is still the button's accessible name. */}
      <span className={full ? undefined : "sr-only sm:not-sr-only"}>{t("signOut")}</span>
    </Button>
  );
}
