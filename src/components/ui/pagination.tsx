import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PaginationProps {
  page: number;
  pageCount: number;
  /** The address of a page (the filters stay in it). */
  hrefFor: (page: number) => string;
  labels: { navigation: string; previous: string; next: string; position: string };
}

/**
 * Previous / Next with "Page X of Y". Plain links, so it works without scripts and the page is shareable. Nothing is
 * shown when there is only one page. The links that cannot be followed are not links at all (and not focusable).
 */
export function Pagination({ page, pageCount, hrefFor, labels }: PaginationProps) {
  if (pageCount <= 1) return null;
  const control = cn(buttonVariants({ variant: "outline" }));
  const disabled = cn(buttonVariants({ variant: "outline" }), "pointer-events-none opacity-50");
  return (
    <nav aria-label={labels.navigation} className="flex flex-wrap items-center justify-between gap-3">
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} rel="prev" className={control}>
          <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
          {labels.previous}
        </Link>
      ) : (
        <span aria-disabled="true" className={disabled}>
          <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
          {labels.previous}
        </span>
      )}
      <span className="text-sm text-muted-foreground" aria-current="page">
        {labels.position}
      </span>
      {page < pageCount ? (
        <Link href={hrefFor(page + 1)} rel="next" className={control}>
          {labels.next}
          <ChevronRight aria-hidden="true" className="rtl:rotate-180" />
        </Link>
      ) : (
        <span aria-disabled="true" className={disabled}>
          {labels.next}
          <ChevronRight aria-hidden="true" className="rtl:rotate-180" />
        </span>
      )}
    </nav>
  );
}
