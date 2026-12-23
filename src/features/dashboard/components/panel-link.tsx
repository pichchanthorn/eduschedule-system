import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

/** The small link in a panel's corner. */
export function PanelLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <Link href={href} data-testid={testId} className="-me-1.5 -mt-1 inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-full px-2.5 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-white hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      {children}
      <ChevronRight aria-hidden="true" className="size-4" />
    </Link>
  );
}
