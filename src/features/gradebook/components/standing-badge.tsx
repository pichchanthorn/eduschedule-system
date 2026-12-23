import { Ban, LogOut, TriangleAlert, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { Standing } from "@/domain/gradebook";

const LOOK: Record<Exclude<Standing, "OK">, { variant: "warning" | "destructive" | "secondary"; icon: LucideIcon }> = {
  AT_RISK: { variant: "warning", icon: TriangleAlert },
  NO_FINAL: { variant: "destructive", icon: Ban },
  QUIT: { variant: "secondary", icon: LogOut },
};

/** A warning beside a student's name. Nothing for a student without one. */
export function StandingBadge({ standing }: { standing: Standing }) {
  const t = useTranslations("gradebook.standing");
  if (standing === "OK") return null;
  const { variant, icon: Icon } = LOOK[standing];
  return (
    <Badge variant={variant} data-testid="standing" data-standing={standing}>
      <Icon aria-hidden="true" />
      {t(standing)}
    </Badge>
  );
}
