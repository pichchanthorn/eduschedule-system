import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface DonutPart {
  id: string;
  label: string;
  value: number;
  /** The part's colour, as a text colour class: the ring is drawn in it, and so is its swatch in the key. */
  color: string;
}

const RADIUS = 42;
const LENGTH = 2 * Math.PI * RADIUS;
const GAP = 2.5;

/** A ring split into its parts, with a figure in the middle and a key with every value beside it: the colours are never the only way to read it. */
export function Donut({ parts, ariaLabel, children, testId }: { parts: readonly DonutPart[]; ariaLabel: string; children: ReactNode; testId: string }) {
  const shown = parts.filter((part) => part.value > 0);
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  const starts = shown.map((_, index) => shown.slice(0, index).reduce((sum, part) => sum + part.value, 0));

  return (
    <div className="flex flex-1 flex-wrap items-center justify-center gap-x-6 gap-y-4" data-testid={testId}>
      <div className="relative size-40 shrink-0">
        <svg viewBox="0 0 100 100" role="img" aria-label={ariaLabel} className="size-full -rotate-90">
          {shown.map((part, index) => {
            const length = (part.value / total) * LENGTH;
            return (
              <circle
                key={part.id}
                cx={50}
                cy={50}
                r={RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth={13}
                strokeDasharray={shown.length === 1 ? undefined : `${Math.max(1, length - GAP)} ${LENGTH}`}
                strokeDashoffset={-(starts[index]! / total) * LENGTH}
                className={part.color}
              >
                <title>{`${part.label}: ${part.value}`}</title>
              </circle>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-content-center px-8 text-center">{children}</div>
      </div>
      <ul className="min-w-32 flex-1 space-y-2 text-sm">
        {parts.map((part) => (
          <li key={part.id} className="flex items-center gap-2">
            <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full bg-current", part.color)} />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{part.label}</span>
            <span className="font-semibold tabular-nums">{part.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
