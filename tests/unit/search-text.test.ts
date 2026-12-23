import { describe, expect, it } from "vitest";
import { matchesSearch } from "@/lib/search-text";

describe("matchesSearch", () => {
  it("finds every word of the query, in any order and any case", () => {
    expect(matchesSearch("DB201 Database Systems", "systems db2")).toBe(true);
    expect(matchesSearch("DB201 Database Systems", "database networks")).toBe(false);
  });

  it("finds Khmer text", () => {
    expect(matchesSearch("DB201 ប្រព័ន្ធមូលដ្ឋានទិន្នន័យ", "ទិន្នន័យ")).toBe(true);
  });

  it("matches however an accented letter was typed", () => {
    expect(matchesSearch("Ren\u00e9", "rene\u0301")).toBe(true);
  });

  it("an empty query, or only spaces, matches everything", () => {
    expect(matchesSearch("anything", "")).toBe(true);
    expect(matchesSearch("anything", "   ")).toBe(true);
  });
});
