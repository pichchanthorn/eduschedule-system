import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconTile } from "@/components/admin/icon-tile";

/** What a panel shows when it has nothing in it. */
export function PanelEmpty({ icon, tone = "bg-tone-1", children }: { icon: LucideIcon; tone?: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
      <IconTile icon={icon} tone={tone} />
      <p className="max-w-xs text-sm text-balance text-muted-foreground">{children}</p>
    </div>
  );
}
