"use client";

import { LoaderCircle } from "lucide-react";
import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The icon of a menu link. While the page behind the link is loading, a spinner takes the icon's place, so a click always
 * has a visible effect on a slow connection. Render it inside a <Link>. Both share one fixed box, so nothing moves, and
 * the swap waits a moment, so a fast page never flickers. Decoration only: the link keeps its text.
 */
export function LinkPendingIcon({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();

  return (
    <span aria-hidden="true" data-pending={pending || undefined} className="relative grid size-5 shrink-0 place-items-center">
      <span className={cn("transition-opacity", pending && "opacity-0 delay-150")}>{children}</span>
      <LoaderCircle className={cn("absolute inset-0 size-5 opacity-0 transition-opacity", pending && "opacity-100 delay-150 motion-safe:animate-spin")} />
    </span>
  );
}
