import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { courseTone, toneAt, TONES } from "@/lib/tone";

const css = readFileSync(path.resolve(import.meta.dirname, "../../src/app/globals.css"), "utf8");
const token = (name: string) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))![1]!;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

describe("soft tones", () => {
  it("gives a course the same tone every time, always one of the six", () => {
    for (const code of ["SAD301", "db-201", "គណិត១", "", "X"]) {
      expect(TONES).toContain(courseTone(code));
      expect(courseTone(code)).toBe(courseTone(code));
    }
  });

  it("gives the six demo courses six different tones", () => {
    expect(new Set(["SAD301", "DB201", "NET203", "WEB202", "ENG101", "PRG102"].map(courseTone)).size).toBe(6);
  });

  it("repeats the tones along a long row", () => {
    expect(toneAt(0)).toBe(TONES[0]);
    expect(toneAt(TONES.length)).toBe(TONES[0]);
  });
});

describe("theme contrast (WCAG AA)", () => {
  const surfaces = ["background", "card", "secondary", "accent", "tone-1", "tone-2", "tone-3", "tone-4", "tone-5", "tone-6"];

  it.each(surfaces)("text and quiet text are readable on --%s", (surface) => {
    expect(contrast(token("foreground"), token(surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("muted-foreground"), token(surface))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["background", "card", "secondary"])("status text is readable and form borders are visible on --%s", (surface) => {
    for (const status of ["success", "warning", "info", "destructive"]) expect(contrast(token(status), token(surface)), status).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("input"), token(surface))).toBeGreaterThanOrEqual(3);
  });

  it("white is readable on the primary colour", () => {
    expect(contrast(token("primary-foreground"), token("primary"))).toBeGreaterThanOrEqual(4.5);
  });
});
