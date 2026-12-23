import { useTranslations } from "next-intl";
import { ATTENDANCE_CODES, CODE_SYMBOL } from "@/domain/gradebook";
import { cn } from "@/lib/utils";
import { CODE_STYLE } from "./code-style";

/** What the six codes mean. */
export function CodeLegend() {
  const t = useTranslations("gradebook");
  return (
    <ul aria-label={t("legend")} className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground" data-testid="code-legend">
      {ATTENDANCE_CODES.map((code) => (
        <li key={code} className="flex items-center gap-1.5">
          <span className={cn("grid size-6 place-items-center rounded-md border text-xs font-semibold", CODE_STYLE[code])}>{CODE_SYMBOL[code]}</span>
          {t(`codes.${code}`)}
        </li>
      ))}
    </ul>
  );
}
