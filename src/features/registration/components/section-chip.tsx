import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * "Section A", next to a course's code. One course can have several sections in a term, and the letter is the only thing that
 * tells them apart in a list, so it is a label of its own rather than one more line of grey text.
 */
export function SectionChip({ code, className }: { code: string; className?: string }) {
  const t = useTranslations("timetable");
  return (
    <span
      className={cn("inline-block rounded-lg border border-border-strong bg-white px-2 text-sm font-semibold text-foreground [overflow-wrap:anywhere]", className)}
      data-testid="section-chip"
    >
      {t("section", { code })}
    </span>
  );
}
