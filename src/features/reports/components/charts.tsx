import type { ReactNode } from "react";
import type { TrendPoint } from "@/domain/reports";
import { cn } from "@/lib/utils";
import { PhoneCollapse } from "./phone-collapse";
import { axisLabelIndexes, barPercent, columnHeight, columnPath, niceMax } from "./chart-math";

// Hand-built charts (no library): plain HTML and inline SVG, drawn on the server, so they work without scripts, print, and follow the
// page's language. The rules they follow:
//  - colours come from the five chart tokens, in a fixed order, never cycled; they are never the only signal (a legend with values,
//    and a table view of the same numbers, come with every chart);
//  - text uses the text colours; only the marks are coloured;
//  - thin marks (a bar is at most 24px), a 4px rounded data end on a square baseline, a 2px gap between touching segments;
//  - one axis per chart (never two scales on one plot);
//  - the browser's own tooltip (<title>) names a mark; it is never the only way to read a value.

export type ChartSlot = 1 | 2 | 3 | 4 | 5;
// Literal class names, so Tailwind finds them.
const BG: Record<ChartSlot, string> = { 1: "bg-chart-1", 2: "bg-chart-2", 3: "bg-chart-3", 4: "bg-chart-4", 5: "bg-chart-5" };
/** A part of a whole, or "rest": what is left over (free seats), in the bars' own pale track colour, so only what is taken stands out. */
export type SegmentSlot = ChartSlot | "rest";
const SEGMENT_BG: Record<SegmentSlot, string> = { ...BG, rest: "bg-chart-1/20" };
const BG_TRACK: Record<ChartSlot, string> = { 1: "bg-chart-1/15", 2: "bg-chart-2/15", 3: "bg-chart-3/15", 4: "bg-chart-4/15", 5: "bg-chart-5/15" };
const FILL: Record<ChartSlot, string> = { 1: "fill-chart-1", 2: "fill-chart-2", 3: "fill-chart-3", 4: "fill-chart-4", 5: "fill-chart-5" };
const FILL_WASH: Record<ChartSlot, string> = { 1: "fill-chart-1/10", 2: "fill-chart-2/10", 3: "fill-chart-3/10", 4: "fill-chart-4/10", 5: "fill-chart-5/10" };
const STROKE: Record<ChartSlot, string> = { 1: "stroke-chart-1", 2: "stroke-chart-2", 3: "stroke-chart-3", 4: "stroke-chart-4", 5: "stroke-chart-5" };

/**
 * A chart's card: a title, the chart, its legend, and the same numbers as a table (a closed section, readable by anyone). On a phone the
 * card closes to its title; `openOnPhone` is for the one that starts open.
 */
export function ChartFigure({
  title,
  description,
  tableLabel,
  table,
  legend,
  openOnPhone = false,
  children,
  testId,
}: {
  title: string;
  description?: string | undefined;
  tableLabel: string;
  table: ReactNode;
  legend?: ReactNode;
  openOnPhone?: boolean;
  children: ReactNode;
  testId: string;
}) {
  return (
    <figure aria-label={title} className="min-w-0 rounded-xl border border-border bg-card px-4 py-1.5 shadow-[var(--shadow-admin)] md:py-4" data-testid={testId}>
      <PhoneCollapse inCard as="span" title={title} description={description} defaultOpen={openOnPhone} testId={testId}>
        {children}
        {legend}
        <details className="pb-2 text-sm md:pb-0" data-testid={`${testId}-table`}>
          <summary className="cursor-pointer rounded font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{tableLabel}</summary>
          <div className="mt-2 max-h-80 overflow-auto">{table}</div>
        </details>
      </PhoneCollapse>
    </figure>
  );
}

/** A colour key: a swatch, the name and (in muted text) the value. Text is never coloured with the series colour. */
export function Legend({ items, testId }: { items: readonly { id: string; label: string; slot: SegmentSlot; valueText?: string | undefined }[]; testId?: string }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid={testId}>
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-sm", SEGMENT_BG[item.slot])} />
          <span>{item.label}</span>
          {item.valueText ? <span className="text-muted-foreground tabular-nums">{item.valueText}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export interface BarItem {
  id: string;
  label: ReactNode;
  /** The bar's length: a value, or null for "nothing to measure" (no bar is drawn). */
  value: number | null;
  /** What is written at the end of the bar. */
  valueText: string;
  /** The browser tooltip. */
  title: string;
}

/** Ranked horizontal bars, one hue, one scale (0 to `max`). The value is printed at the end of every bar. */
export function RankedBars({ items, max, ariaLabel, testId, slot = 1 }: { items: readonly BarItem[]; max: number; ariaLabel: string; testId?: string; slot?: ChartSlot }) {
  return (
    <ul aria-label={ariaLabel} className="space-y-2.5" data-testid={testId}>
      {items.map((item) => (
        <li key={item.id} title={item.title} className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)_auto] items-center gap-x-3 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]" data-testid="chart-bar">
          <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
          <span aria-hidden="true" className={cn("block h-2.5 rounded-sm", BG_TRACK[slot])}>
            <span className={cn("block h-full rounded-e-[4px]", BG[slot])} style={{ width: `${barPercent(item.value, max)}%`, minWidth: item.value && item.value > 0 ? 3 : 0 }} />
          </span>
          <span className="min-w-12 text-end font-medium tabular-nums">{item.valueText}</span>
        </li>
      ))}
    </ul>
  );
}

export interface Segment {
  id: string;
  label: string;
  value: number;
  slot: SegmentSlot;
  /** For the tooltip and the accessible name ("12 (40%)"). */
  valueText: string;
}

/** One whole split into a few parts: widths are proportional, a part at zero draws nothing, parts are separated by a 2px gap. */
export function SegmentedBar({ segments, ariaLabel, testId }: { segments: readonly Segment[]; ariaLabel: string; testId?: string }) {
  return (
    <div role="img" aria-label={ariaLabel} className="flex h-5 gap-0.5 overflow-hidden rounded-md" data-testid={testId}>
      {segments
        .filter((s) => s.value > 0)
        .map((s) => (
          <span key={s.id} title={`${s.label}: ${s.valueText}`} className={cn("block min-w-1", SEGMENT_BG[s.slot])} style={{ flexGrow: s.value, flexBasis: 0 }} data-testid="chart-segment" />
        ))}
    </div>
  );
}

// --- Trend (two charts, each with its own single axis) -------------------------------------------------------------------

const W = 600;
const H = 160;
const center = (index: number, count: number) => ((index + 0.5) * W) / count;

interface TrendProps {
  points: readonly TrendPoint[];
  /** Vertical lines at a point (for example "registration opens"). */
  markers: readonly { index: number; label: string }[];
  /** The browser tooltip of one point. */
  pointTitle: (point: TrendPoint) => string;
  /** A point's date or week as short text, for the axis. */
  labelOf: (key: string) => string;
  ariaLabel: string;
  testId?: string;
}

function Axis({ max, children, labels }: { max: number; children: ReactNode; labels: ReactNode }) {
  return (
    <div>
      <div className="flex gap-2">
        <div aria-hidden="true" className="flex flex-col justify-between text-xs text-muted-foreground tabular-nums">
          <span>{max}</span>
          <span>0</span>
        </div>
        {children}
      </div>
      {labels}
    </div>
  );
}

function XLabels({ points, labelOf }: Pick<TrendProps, "points" | "labelOf">) {
  const indexes = axisLabelIndexes(points.length);
  return (
    <div aria-hidden="true" className="mt-1 flex justify-between ps-6 text-xs text-muted-foreground">
      {indexes.map((i) => (
        <span key={i}>{labelOf(points[i]!.key)}</span>
      ))}
    </div>
  );
}

function Grid() {
  return (
    <>
      {[0, 0.5, 1].map((t) => (
        <line key={t} x1={0} x2={W} y1={H - 0.5 - t * (H - 1)} y2={H - 0.5 - t * (H - 1)} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
    </>
  );
}

function Markers({ markers, count }: { markers: TrendProps["markers"]; count: number }) {
  return (
    <>
      {markers.map((m) => (
        <line key={m.index} x1={center(m.index, count)} x2={center(m.index, count)} y1={0} y2={H} className="stroke-muted-foreground" strokeWidth={1} vectorEffect="non-scaling-stroke">
          <title>{m.label}</title>
        </line>
      ))}
    </>
  );
}

/** New registrations and cancellations per day (or week): two series side by side, on one axis. */
export function TrendColumns({ points, markers, pointTitle, labelOf, ariaLabel, testId }: TrendProps) {
  const n = points.length;
  const max = niceMax(Math.max(0, ...points.map((p) => Math.max(p.registrations, p.cancellations))));
  const slot = W / n;
  const barW = Math.min(12, Math.max(1.5, slot * 0.36));
  return (
    <Axis max={max} labels={<XLabels points={points} labelOf={labelOf} />}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="h-auto min-w-0 flex-1" data-testid={testId}>
        <Grid />
        {points.map((p, i) => {
          const c = center(i, n);
          const up = columnHeight(p.registrations, max, H - 6);
          const down = columnHeight(p.cancellations, max, H - 6);
          // A day with nothing to draw has no mark at all (not an empty shape).
          return (
            <g key={p.key}>
              {up > 0 ? <path d={columnPath(c - barW - 1, H - 1, barW, up)} className={FILL[1]} /> : null}
              {down > 0 ? <path d={columnPath(c + 1, H - 1, barW, down)} className={FILL[2]} /> : null}
            </g>
          );
        })}
        <Markers markers={markers} count={n} />
        {/* The whole slot is the hover target, much wider than a thin column. */}
        {points.map((p, i) => (
          <rect key={`hit-${p.key}`} x={i * slot} y={0} width={slot} height={H} fill="transparent">
            <title>{pointTitle(p)}</title>
          </rect>
        ))}
      </svg>
    </Axis>
  );
}

/** The running total (the active registrations at the end of each day or week): one line, one axis, an end dot with a 2px ring. */
export function TrendLine({ points, markers, pointTitle, labelOf, ariaLabel, testId }: TrendProps) {
  const n = points.length;
  const max = niceMax(Math.max(0, ...points.map((p) => p.running)));
  const slot = W / n;
  const plot = H - 12;
  const y = (v: number) => H - 4 - (Math.max(0, v) / max) * plot;
  const coords = points.map((p, i) => `${center(i, n).toFixed(2)},${y(p.running).toFixed(2)}`);
  const last = points[n - 1]!;
  return (
    <Axis max={max} labels={<XLabels points={points} labelOf={labelOf} />}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="h-auto min-w-0 flex-1" data-testid={testId}>
        <Grid />
        <path d={`M${center(0, n).toFixed(2)},${H - 1} L${coords.join(" L")} L${center(n - 1, n).toFixed(2)},${H - 1} Z`} className={FILL_WASH[1]} />
        <polyline points={coords.join(" ")} fill="none" className={STROKE[1]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <circle cx={center(n - 1, n)} cy={y(last.running)} r={4} className={cn(FILL[1], "stroke-card")} strokeWidth={2}>
          <title>{pointTitle(last)}</title>
        </circle>
        <Markers markers={markers} count={n} />
        {points.map((p, i) => (
          <rect key={`hit-${p.key}`} x={i * slot} y={0} width={slot} height={H} fill="transparent">
            <title>{pointTitle(p)}</title>
          </rect>
        ))}
      </svg>
    </Axis>
  );
}
