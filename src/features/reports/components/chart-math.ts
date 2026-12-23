// The small bits of arithmetic behind the SVG charts. Pure, so they are tested without a browser.

/**
 * The top of a y axis for a largest value: the next "clean" number (1, 2, 5 times a power of ten), never below 1, so an axis reads
 * 0 / 5 / 10 and never 0 / 7.3. A value that is not a finite number gives 1.
 */
export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 1) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) {
    if (value <= step * magnitude) return step * magnitude;
  }
  return 10 * magnitude;
}

/**
 * The ticks of a y axis from 0 to at least `value`, two to four of them after the zero, at a clean step (1, 2, 5 times a power of ten):
 * 22 gives 0, 10, 20, 30. Closer to the data than niceMax, for a chart that prints its ticks.
 */
export function axisTicks(value: number): number[] {
  const top = Number.isFinite(value) ? Math.max(1, Math.ceil(value)) : 1;
  const step = Math.max(1, niceMax(top / 4));
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
}

/** The height of a column of `value` on an axis that goes to `max`, in a drawing `height` tall. A value above zero is always visible. */
export function columnHeight(value: number, max: number, height: number): number {
  if (!(value > 0) || !(max > 0) || !(height > 0)) return 0;
  return Math.max(2, Math.min(height, (value / max) * height));
}

/**
 * A column with a 4px rounded top and a square bottom (it grows from a single baseline). The corner is never larger than half the
 * width or the height, so a thin or short column stays a clean shape.
 */
export function columnPath(x: number, baseline: number, width: number, height: number, radius = 4): string {
  if (!(width > 0) || !(height > 0)) return "";
  const r = Math.min(radius, width / 2, height);
  const top = baseline - height;
  const f = (n: number) => Number(n.toFixed(2));
  return `M${f(x)},${f(baseline)} V${f(top + r)} Q${f(x)},${f(top)} ${f(x + r)},${f(top)} H${f(x + width - r)} Q${f(x + width)},${f(top)} ${f(x + width)},${f(top + r)} V${f(baseline)} Z`;
}

/** The share of `value` in `max`, 0 to 100, for a bar's width. */
export function barPercent(value: number | null, max: number): number {
  if (value === null || !(value > 0) || !(max > 0)) return 0;
  return Math.min(100, (value / max) * 100);
}

/** Indexes of the first, middle and last point: the few x-axis labels a chart prints (never one under every point). */
export function axisLabelIndexes(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  if (count === 2) return [0, 1];
  return [0, Math.floor((count - 1) / 2), count - 1];
}
