import { describe, expect, it } from "vitest";
import { fieldErrorsOf } from "@/lib/action-errors";

describe("fieldErrorsOf", () => {
  it("keys each message by the field name", () => {
    expect(
      fieldErrorsOf([
        { path: ["email"], message: "invalidEmail" },
        { path: ["name"], message: "required" },
      ]),
    ).toEqual({ email: "invalidEmail", name: "required" });
  });

  it("keeps only the first message per field", () => {
    expect(
      fieldErrorsOf([
        { path: ["name"], message: "required" },
        { path: ["name"], message: "tooLong" },
      ]),
    ).toEqual({ name: "required" });
  });

  it("uses the first path segment for nested paths", () => {
    expect(fieldErrorsOf([{ path: ["address", "street"], message: "required" }])).toEqual({ address: "required" });
  });

  it("reports an issue without a path under \"form\"", () => {
    expect(fieldErrorsOf([{ path: [], message: "invalid" }])).toEqual({ form: "invalid" });
  });

  it("treats a numeric first segment as a key, not as missing", () => {
    expect(fieldErrorsOf([{ path: [0], message: "required" }])).toEqual({ "0": "required" });
  });

  it("returns an empty object for no issues", () => {
    expect(fieldErrorsOf([])).toEqual({});
  });
});
