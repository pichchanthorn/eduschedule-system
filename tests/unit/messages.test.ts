import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Khmer is the default language, so a key missing from km.json would show a raw key (or crash a
// page) for most visitors. These tests keep the two files structurally identical.
type Tree = { [key: string]: string | Tree };

function load(locale: string): Tree {
  return JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../messages/${locale}.json`), "utf8")) as Tree;
}

function flatten(tree: Tree, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[full] = value;
    else Object.assign(out, flatten(value, full));
  }
  return out;
}

const placeholders = (message: string) => [...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const en = flatten(load("en"));
const km = flatten(load("km"));

describe("message files", () => {
  it("have exactly the same keys in English and Khmer", () => {
    expect(Object.keys(km).sort()).toEqual(Object.keys(en).sort());
  });

  it("have no empty or whitespace-only values", () => {
    for (const [locale, messages] of [["en", en], ["km", km]] as const) {
      const empty = Object.entries(messages).filter(([, v]) => v.trim() === "").map(([k]) => k);
      expect(empty, `${locale} has empty values`).toEqual([]);
    }
  });

  it("use the same {placeholders} in both languages", () => {
    const mismatched = Object.keys(en).filter((key) => {
      const khmer = km[key];
      return khmer === undefined || placeholders(en[key]!).join() !== placeholders(khmer).join();
    });
    expect(mismatched).toEqual([]);
  });

  it("include the catalog and admin namespaces added for course management", () => {
    for (const messages of [en, km]) {
      expect(messages["admin.title"]).toBeTruthy();
      expect(messages["catalog.status.PUBLISHED"]).toBeTruthy();
      expect(messages["catalog.status.CANCELLED"]).toBeTruthy();
      expect(messages["errors.PUBLISHED_LOCKED"]).toBeTruthy();
    }
  });
});
