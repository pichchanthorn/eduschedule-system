import { describe, expect, it } from "vitest";
import { escapeLike } from "@/lib/like";

describe("escapeLike", () => {
  it("makes %, _ and the backslash mean themselves", () => {
    expect(escapeLike("100%")).toBe("100\\%");
    expect(escapeLike("a_b")).toBe("a\\_b");
    expect(escapeLike("a\\b")).toBe("a\\\\b");
    expect(escapeLike("%_\\")).toBe("\\%\\_\\\\");
  });

  it("leaves ordinary text, Khmer text and the empty string alone", () => {
    expect(escapeLike("Sok Dara")).toBe("Sok Dara");
    expect(escapeLike("សុខ ដារ៉ា")).toBe("សុខ ដារ៉ា");
    expect(escapeLike("")).toBe("");
  });
});
