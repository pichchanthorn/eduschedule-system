"use client";

import { useState, type PointerEvent } from "react";
import { cn } from "@/lib/utils";

export interface TrendChartPoint {
  id: string;
  value: number;
  /** The day in words (written on the server, where the Khmer month names always exist). */
  label: string;
  /** The lines of the tooltip. */
  rows: readonly { label: string; value: string }[];
}

/**
 * One line over time with a pale fill, drawn as plain SVG that stretches to its box. Pointing at it (or dragging a finger along it)
 * shows that day's numbers. Without scripts the line, the axis and the last value are all there.
 */
export function TrendChart({ points, ticks, ariaLabel, axisLabels, testId }: { points: readonly TrendChartPoint[]; ticks: readonly number[]; ariaLabel: string; axisLabels: readonly string[]; testId: string }) {
  const [active, setActive] = useState<number | null>(null);
  const last = points.length - 1;
  const top = ticks[ticks.length - 1]!;
  const x = (index: number) => (last === 0 ? 100 : (index / last) * 100);
  const y = (value: number) => 100 - (value / top) * 100;
  const line = points.map((point, index) => `${x(index).toFixed(2)},${y(point.value).toFixed(2)}`).join(" L");

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setActive(Math.round(share * last));
  };

  const shown = active ?? last;
  const point = points[shown]!;

  return (
    <div data-testid={testId}>
      <div className="flex gap-3">
        <div aria-hidden="true" className="relative w-6 shrink-0 text-xs text-muted-foreground tabular-nums">
          {ticks.map((tick) => (
            <span key={tick} className="absolute end-0 -translate-y-1/2 leading-none" style={{ top: `${y(tick)}%` }}>
              {tick}
            </span>
          ))}
        </div>
        <div role="img" aria-label={ariaLabel} className="relative h-44 min-w-0 flex-1 touch-pan-y sm:h-52" onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setActive(null)}>
          {ticks.map((tick) => (
            <span key={tick} className="absolute inset-x-0 h-px bg-foreground/8" style={{ top: `${y(tick)}%` }} />
          ))}
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible text-chart-1">
            <defs>
              <linearGradient id="dash-trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={`M${x(0)},100 L${line} L100,100 Z`} fill="url(#dash-trend-fill)" />
            <path d={`M${line}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {active !== null ? <span className="absolute inset-y-0 w-px bg-foreground/25" style={{ left: `${x(active)}%` }} /> : null}
          <span className="absolute size-3 -translate-1/2 rounded-full border-2 border-white bg-chart-1 shadow-sm" style={{ left: `${x(shown)}%`, top: `${y(point.value)}%` }} />
          {active !== null ? (
            <div
              className={cn("pointer-events-none absolute top-0 z-10 w-max rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground shadow-lg", x(active) > 50 ? "-translate-x-[calc(100%+0.625rem)]" : "translate-x-2.5")}
              style={{ left: `${x(active)}%` }}
              data-testid="trend-tooltip"
            >
              <p className="font-medium">{point.label}</p>
              <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4">
                {point.rows.map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="text-white/75">{row.label}</dt>
                    <dd className="text-end font-medium tabular-nums">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>
      <div aria-hidden="true" className="mt-2 flex justify-between ps-9 text-xs text-muted-foreground">
        {axisLabels.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </div>
  );
}
