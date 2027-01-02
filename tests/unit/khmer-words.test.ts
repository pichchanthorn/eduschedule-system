import { describe, expect, it } from "vitest";
import { keepKhmerWords, keepKhmerWordsIn } from "@/i18n/khmer-words";
import km from "../../messages/km.json";

const plain = (text: string) => text.replaceAll("\u2060", "");

describe("Khmer words that a line must not break", () => {
  it("joins the parts of a listed word, and nothing else", () => {
    expect(keepKhmerWords("មើលរបាយការណ៍ថ្មី")).toBe("មើលរបាយ\u2060ការណ៍ថ្មី");
    expect(keepKhmerWords("គ្រប់ដេប៉ាតឺម៉ង់")).toBe("គ្រប់ដេ\u2060ប៉ាតឺ\u2060ម៉ង់");
    expect(keepKhmerWords("Reports {count}")).toBe("Reports {count}");
  });

  it("changes nothing a reader can see: without the joiners every message is the one in the file", () => {
    const joined = keepKhmerWordsIn(km);
    expect(JSON.parse(plain(JSON.stringify(joined)))).toEqual(km);
    expect(joined).not.toEqual(km);
  });

  it("keeps the shape of the messages", () => {
    expect(keepKhmerWordsIn({ a: ["ឆមាស", 1, null], b: { c: true } })).toEqual({ a: ["ឆមាស", 1, null], b: { c: true } });
  });
});
