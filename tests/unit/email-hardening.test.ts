import { describe, expect, it } from "vitest";
import { idempotencyKeyFor, UNKNOWN_OUTCOME_ERRORS } from "@/features/students/email-schedule";
import { EMAIL_ERROR_CODES, isSafeErrorCode, safeErrorCode, safeErrorCodeOrNull } from "@/server/email/errors";

const attempt = (attemptNo: number, error: string | null) => ({ attemptNo, error });

describe("the idempotency key of an attempt", () => {
  it("is one key per attempt, starting with the delivery's own id", () => {
    expect(idempotencyKeyFor("d-aaa", 1, [])).toBe("d-aaa-1");
    expect(idempotencyKeyFor("d-aaa", 2, [attempt(1, "HTTP_500")])).toBe("d-aaa-2");
    expect(idempotencyKeyFor("d-aaa", 3, [attempt(1, "HTTP_500"), attempt(2, "HTTP_422")])).toBe("d-aaa-3");
  });

  it("is reused after an attempt whose outcome is unknown: interrupted, timed out or dropped", () => {
    for (const error of ["INTERRUPTED", "TIMEOUT", "NETWORK"]) {
      expect(idempotencyKeyFor("d-aaa", 2, [attempt(1, error)]), error).toBe("d-aaa-1");
    }
  });

  it("keeps the first key of a run of unknown outcomes, and starts a new one after a definite answer", () => {
    const history = [attempt(1, "TIMEOUT"), attempt(2, "INTERRUPTED"), attempt(3, "NETWORK")];
    expect(idempotencyKeyFor("d", 4, history)).toBe("d-1");
    const afterAnswer = [...history, attempt(4, "HTTP_503")];
    expect(idempotencyKeyFor("d", 5, afterAnswer)).toBe("d-5");
    expect(idempotencyKeyFor("d", 6, [...afterAnswer, attempt(5, "TIMEOUT")])).toBe("d-5");
  });

  it("is never reused after a success-free definite failure, nor after an unreadable or missing earlier attempt", () => {
    expect(idempotencyKeyFor("d", 2, [attempt(1, "EMAIL_NOT_CONFIGURED")])).toBe("d-2");
    expect(idempotencyKeyFor("d", 2, [attempt(1, "ERROR")])).toBe("d-2");
    expect(idempotencyKeyFor("d", 2, [attempt(1, null)])).toBe("d-2");
    expect(idempotencyKeyFor("d", 3, [attempt(1, "TIMEOUT")])).toBe("d-3"); // attempt 2 is missing: the run is broken
    expect(idempotencyKeyFor("d", 2, [])).toBe("d-2");
  });

  it("only looks at attempts BEFORE this one", () => {
    expect(idempotencyKeyFor("d", 1, [attempt(2, "TIMEOUT")])).toBe("d-1");
  });

  it("never gives two deliveries the same key", () => {
    const keys = new Set<string>();
    for (const id of ["d-1", "d-2", "d-3"]) for (let n = 1; n <= 6; n += 1) keys.add(idempotencyKeyFor(id, n, [attempt(n - 1, "TIMEOUT")]));
    expect(keys.size).toBe(3 * 6 - 3); // within a delivery a run shares one key; across deliveries nothing is shared
    for (const key of keys) expect(["d-1", "d-2", "d-3"].some((id) => key.startsWith(`${id}-`))).toBe(true);
    expect([...keys].filter((k) => k.startsWith("d-1-")).every((k) => !k.startsWith("d-2-") && !k.startsWith("d-3-"))).toBe(true);
  });

  it("treats only unknown outcomes as safe to repeat under the same key, and every one of them is a code that can be stored", () => {
    expect([...UNKNOWN_OUTCOME_ERRORS].sort()).toEqual(["INTERRUPTED", "NETWORK", "TIMEOUT"]);
    for (const code of UNKNOWN_OUTCOME_ERRORS) expect(isSafeErrorCode(code)).toBe(true);
    for (const definite of ["EMAIL_NOT_CONFIGURED", "INVALID_PAYLOAD", "INVALID_RECIPIENT", "ERROR", "HTTP_422", "HTTP_500"]) expect(UNKNOWN_OUTCOME_ERRORS.has(definite)).toBe(false);
  });
});

describe("the error codes that may be stored or shown", () => {
  it("allows exactly the codes the system produces, and an HTTP status from 100 to 599", () => {
    for (const code of EMAIL_ERROR_CODES) expect(safeErrorCode(code)).toBe(code);
    for (const status of [100, 200, 404, 422, 429, 500, 503, 599]) expect(safeErrorCode(`HTTP_${status}`)).toBe(`HTTP_${status}`);
  });

  it("turns anything else into ERROR: free text, addresses, keys, markup, other statuses, other types", () => {
    for (const bad of [
      "student@example.org is not allowed",
      "invalid API key re_abcdefghijklmnop",
      "<html>502 Bad Gateway</html>",
      "Error: connect ECONNREFUSED 10.0.0.1:443\n    at stack trace",
      "HTTP_099",
      "HTTP_600",
      "HTTP_42",
      "HTTP_4222",
      "HTTP_422 ",
      "http_422",
      "TIMEOUT\n",
      "timeout",
      "SOME_NEW_CODE",
      "",
      " ",
      "A".repeat(500),
      42,
      {},
      [],
      null,
      undefined,
    ]) {
      expect(safeErrorCode(bad), JSON.stringify(bad)).toBe("ERROR");
    }
  });

  it("keeps an absent error absent", () => {
    expect(safeErrorCodeOrNull(null)).toBeNull();
    expect(safeErrorCodeOrNull(undefined)).toBeNull();
    expect(safeErrorCodeOrNull("HTTP_500")).toBe("HTTP_500");
    expect(safeErrorCodeOrNull("leaked text")).toBe("ERROR");
  });
});
