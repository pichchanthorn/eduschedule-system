import { describe, expect, it } from "vitest";
import { localizedTitle } from "@/domain/catalog";

describe("localizedTitle", () => {
  it("shows the Khmer title in Khmer when one exists", () => {
    expect(localizedTitle("Systems Analysis", "ការវិភាគប្រព័ន្ធ", "km")).toBe("ការវិភាគប្រព័ន្ធ");
  });

  it.each([null, undefined, "", "   "])("falls back to English in Khmer when the Khmer title is %j", (titleKm) => {
    expect(localizedTitle("Systems Analysis", titleKm, "km")).toBe("Systems Analysis");
  });

  it("always shows the English title in English, even when a Khmer title exists", () => {
    expect(localizedTitle("Systems Analysis", "ការវិភាគប្រព័ន្ធ", "en")).toBe("Systems Analysis");
  });

  it("uses English for any other locale", () => {
    expect(localizedTitle("Systems Analysis", "ការវិភាគប្រព័ន្ធ", "fr")).toBe("Systems Analysis");
  });

  it("trims the Khmer title it returns", () => {
    expect(localizedTitle("T", "  ខ្មែរ  ", "km")).toBe("ខ្មែរ");
  });
});
