import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Every message the section roster screens ask for exists, in both languages (a missing message would break the page at run time), and
// the Khmer is Khmer.

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const messages = {
  en: JSON.parse(read("messages/en.json")) as Record<string, unknown>,
  km: JSON.parse(read("messages/km.json")) as Record<string, unknown>,
};
const lookup = (locale: "en" | "km", key: string) => key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), messages[locale]);

/** The static keys a file asks for, with the translator variable it uses mapped to its namespace. */
function keysIn(file: string, namespaces: Record<string, string>): string[] {
  const out: string[] = [];
  for (const m of read(file).matchAll(/\b([A-Za-z]+)\("([A-Za-z0-9_.]+)"/g)) {
    const ns = namespaces[m[1]!];
    if (ns) out.push(`${ns}.${m[2]}`);
  }
  return out;
}

const PAGE = "src/app/[locale]/admin/sections/[id]/roster";
const used = [
  ...keysIn(`${PAGE}/page.tsx`, { t: "roster", tstu: "students", tcat: "catalog", trep: "reports" }),
  ...keysIn(`${PAGE}/error.tsx`, { t: "roster", tc: "common" }),
  ...keysIn(`${PAGE}/not-found.tsx`, { t: "roster" }),
  ...keysIn(`${PAGE}/loading.tsx`, { t: "common" }),
  ...keysIn("src/app/[locale]/admin/sections/page.tsx", { troster: "roster" }),
  ...keysIn("src/app/[locale]/admin/sections/[id]/page.tsx", { troster: "roster" }),
  // keys built from a value
  ...["BBU", "EXTERNAL"].map((k) => `students.type.${k}`),
  ...["ACTIVE", "CANCELLED"].map((k) => `students.registrations.status.${k}`),
  ...["STUDENT", "ADMIN", "SECTION_CANCELLED"].map((k) => `students.registrations.cancelReason.${k}`),
  ...["DRAFT", "PUBLISHED", "CANCELLED"].map((k) => `catalog.status.${k}`),
  ...["FULL", "NEARLY_FULL", "AVAILABLE", "EMPTY"].map((k) => `reports.seatStatus.${k}`),
];

describe("Roster messages", () => {
  it("finds the keys the screens ask for (a check that the scan itself works)", () => {
    expect(used.filter((k) => k.startsWith("roster.")).length).toBeGreaterThan(30);
  });

  it.each(["en", "km"] as const)("%s: every message the roster screens use exists and is not empty", (locale) => {
    const missing = [...new Set(used)].filter((key) => {
      const value = lookup(locale, key);
      return typeof value !== "string" || value.trim() === "";
    });
    expect(missing).toEqual([]);
  });

  it("the Khmer roster messages are Khmer", () => {
    const flat = (o: unknown, prefix = ""): [string, string][] =>
      o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k)) : typeof o === "string" ? [[prefix, o]] : [];
    expect(flat(messages.km.roster).filter(([, value]) => !/[ក-៿]/.test(value)).map(([key]) => key)).toEqual([]);
  });

  it("no roster message is left unused", () => {
    const flat = (o: unknown, prefix = ""): string[] => (o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k)) : [prefix]);
    const usedSet = new Set(used);
    expect(flat(messages.en.roster).map((k) => `roster.${k}`).filter((k) => !usedSet.has(k))).toEqual([]);
  });

  it("keeps the same placeholders in both languages", () => {
    const placeholders = (m: string) => [...m.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join();
    const flat = (o: unknown, prefix = ""): [string, string][] =>
      o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k)) : typeof o === "string" ? [[prefix, o]] : [];
    const km = Object.fromEntries(flat(messages.km.roster));
    const mismatched = flat(messages.en.roster).filter(([key, value]) => placeholders(value) !== placeholders(km[key] ?? "")).map(([key]) => key);
    expect(mismatched).toEqual([]);
  });
});
