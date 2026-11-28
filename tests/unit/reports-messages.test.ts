import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Every message the Reports page and its components ask for exists, in both languages (a missing message would break the page
// at run time), and the Khmer is Khmer.

const root = process.cwd();
const load = (locale: "en" | "km") => JSON.parse(readFileSync(path.join(root, "messages", `${locale}.json`), "utf8")) as Record<string, unknown>;
const messages = { en: load("en"), km: load("km") };
const lookup = (locale: "en" | "km", key: string) => key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), messages[locale]);
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

/** The static keys a file asks for with t("..."), under a namespace. */
function keysIn(file: string, namespace: string): string[] {
  return [...read(file).matchAll(/\bt\("([A-Za-z0-9_.]+)"/g)].map((m) => `${namespace}.${m[1]}`);
}

const used = [
  ...keysIn("src/app/[locale]/admin/reports/page.tsx", "reports"),
  ...keysIn("src/features/reports/components/report-filters.tsx", "reports.filters"),
  // keys built from a value (a window state, a seat status, a flag, an export name)
  ...["OPEN", "NOT_OPEN_YET", "CLOSED"].map((k) => `reports.window.${k}`),
  ...["FULL", "NEARLY_FULL", "AVAILABLE", "EMPTY"].map((k) => `reports.seatStatus.${k}`),
  ...["ALL", "FULL", "NEARLY_FULL", "AVAILABLE", "EMPTY", "UNSCHEDULED"].map((k) => `reports.flags.${k}`),
  ...["sections", "courses", "trend"].map((k) => `reports.export.${k}`),
  "adminNav.items.reports",
  "reports.dashboardLink",
];

describe("Reports messages", () => {
  it("finds the keys the page asks for (a sanity check that the scan itself works)", () => {
    expect(used.length).toBeGreaterThan(100);
  });

  it.each(["en", "km"] as const)("%s: every message the page and its components use exists and is not empty", (locale) => {
    const missing = [...new Set(used)].filter((key) => {
      const value = lookup(locale, key);
      return typeof value !== "string" || value.trim() === "";
    });
    expect(missing).toEqual([]);
  });

  it("the Khmer messages are Khmer (apart from names that stay Latin, like BBU and CSV)", () => {
    const flat = (o: unknown, prefix = ""): [string, string][] =>
      o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k)) : typeof o === "string" ? [[prefix, o]] : [];
    const notKhmer = flat(messages.km.reports)
      .filter(([, value]) => !/[ក-៿]/.test(value))
      .map(([key]) => key)
      .filter((key) => key !== "filters.bbu"); // "BBU" is a name
    expect(notKhmer).toEqual([]);
  });

  it("has no message left over that nothing uses (apart from the strings built from a value)", () => {
    const flat = (o: unknown, prefix = ""): string[] => (o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k)) : [prefix]);
    const all = flat(messages.en.reports).map((k) => `reports.${k}`);
    const usedSet = new Set(used);
    const unused = all.filter((k) => !usedSet.has(k));
    expect(unused).toEqual([]);
  });
});
