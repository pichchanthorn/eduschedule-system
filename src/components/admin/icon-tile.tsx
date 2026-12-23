import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const SIZES = { sm: "size-8 rounded-[0.7rem] [&>svg]:size-4", md: "size-10 rounded-[0.85rem] [&>svg]:size-5", lg: "size-12 rounded-2xl [&>svg]:size-6" } as const;

/** An icon on one of the soft colours (src/lib/tone.ts): beside a page title, a form section or a list entry. Decoration only. */
export function IconTile({ icon: Icon, tone = "bg-tone-1", size = "md", className }: { icon: LucideIcon; tone?: string; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center text-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.7),0_1px_2px_rgb(30_27_75/0.08)]",
        SIZES[size],
        tone,
        className,
      )}
    >
      <Icon strokeWidth={1.75} />
    </span>
  );
}
