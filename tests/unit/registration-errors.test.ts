import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  ACTIVE_COURSE_TERM_INDEX,
  ACTIVE_SECTION_INDEX,
  classifyPersistenceError,
  RegistrationError,
  toRegistrationErrorCode,
  type PersistenceFailure,
} from "@/features/registration/errors";
import { MAX_ID_LENGTH, parseRegisterInput, parseRegistrationId } from "@/features/registration/schemas";

// These build REAL Prisma error objects with the codes and messages Prisma 7.10 and @prisma/adapter-pg
// are expected to produce (read from their source). The first integration run confirms the live shapes.

function prismaError(message: string, code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: "test", ...(meta ? { meta } : {}) });
}

/** meta as the driver-adapter layer attaches it. */
function adapterMeta(cause: Record<string, unknown>) {
  return { driverAdapterError: { cause } };
}

const RAW_LOCK_TIMEOUT = prismaError(
  "Raw query failed. Code: `55P03`. Message: `canceling statement due to lock timeout`",
  "P2010",
  adapterMeta({ kind: "postgres", code: "55P03", originalCode: "55P03", originalMessage: "canceling statement due to lock timeout" }),
);

describe("classifyPersistenceError: lock timeout (PostgreSQL 55P03)", () => {
  it("recognises it in a raw statement (P2010), from the adapter's original code", () => {
    expect(classifyPersistenceError(RAW_LOCK_TIMEOUT)).toBe("LOCK_TIMEOUT");
  });

  it("recognises it in an ORM statement (P2039)", () => {
    const error = prismaError(
      "Database error. Code: `55P03`. Message: `canceling statement due to lock timeout`",
      "P2039",
      adapterMeta({ kind: "postgres", code: "55P03", originalCode: "55P03", originalMessage: "canceling statement due to lock timeout" }),
    );
    expect(classifyPersistenceError(error)).toBe("LOCK_TIMEOUT");
  });

  it("recognises it from the message alone when no adapter details are attached", () => {
    expect(classifyPersistenceError(prismaError("Raw query failed. Code: `55P03`. Message: `x`", "P2010"))).toBe("LOCK_TIMEOUT");
    expect(classifyPersistenceError(new Error("canceling statement due to lock timeout"))).toBe("LOCK_TIMEOUT");
  });
});

describe("classifyPersistenceError: Prisma transaction errors (P2028) are told apart", () => {
  it("transaction start timeout (no pooled connection within maxWait)", () => {
    const error = prismaError("Transaction API error: Unable to start a transaction in the given time.", "P2028");
    expect(classifyPersistenceError(error)).toBe("TX_ACQUISITION_TIMEOUT");
  });

  it("transaction execution timeout (an expired transaction)", () => {
    const error = prismaError(
      "Transaction API error: A query cannot be executed on an expired transaction. The timeout for this transaction was 10000 ms, however 10042 ms passed since the start of the transaction. Consider increasing the interactive transaction timeout or doing less work in the transaction.",
      "P2028",
    );
    expect(classifyPersistenceError(error)).toBe("TX_EXPIRED");
  });

  it("a commit on an expired transaction is also an execution timeout", () => {
    const error = prismaError("Transaction API error: A commit cannot be executed on an expired transaction. The timeout for this transaction was 200 ms, however 650 ms passed.", "P2028");
    expect(classifyPersistenceError(error)).toBe("TX_EXPIRED");
  });

  it.each([
    "Transaction API error: Transaction already closed: A query cannot be executed on a committed transaction.",
    "Transaction API error: Transaction already closed: A query cannot be executed on a transaction that was rolled back.",
    "Transaction API error: Transaction not found. Transaction ID is invalid, refers to an old closed transaction Prisma doesn't have information about anymore, or was obtained before disconnecting.",
    "Transaction API error: something else entirely",
  ])("any other P2028 is an unrelated transaction error: %s", (message) => {
    expect(classifyPersistenceError(prismaError(message, "P2028"))).toBe("TX_CLOSED");
  });

  it("is not fooled by a P2028 whose text mentions a lock", () => {
    const error = prismaError("Transaction API error: Transaction not found. (waited for a lock)", "P2028");
    expect(classifyPersistenceError(error)).toBe("TX_CLOSED");
  });
});

describe("classifyPersistenceError: deadlock and serialization failure", () => {
  it("recognises Prisma's write-conflict code P2034", () => {
    expect(classifyPersistenceError(prismaError("Transaction failed due to a write conflict or a deadlock. Please retry your transaction", "P2034"))).toBe(
      "DEADLOCK",
    );
  });

  it.each(["40P01", "40001"])("recognises PostgreSQL %s from the adapter's original code", (originalCode) => {
    const error = prismaError(`Raw query failed. Code: \`${originalCode}\`. Message: \`x\``, "P2010", adapterMeta({ originalCode }));
    expect(classifyPersistenceError(error)).toBe("DEADLOCK");
  });
});

describe("classifyPersistenceError: unique violations on the two partial indexes", () => {
  const cases: [string, string, PersistenceFailure][] = [
    ["the one-active-registration-per-section index", ACTIVE_SECTION_INDEX, "UNIQUE_SECTION"],
    ["the one-active-registration-per-course-and-term index", ACTIVE_COURSE_TERM_INDEX, "UNIQUE_COURSE_TERM"],
  ];

  it.each(cases)("ORM create (P2002), index name in the adapter details: %s", (_label, index, expected) => {
    const error = prismaError(`Unique constraint failed on the constraint: \`${index}\``, "P2002", {
      ...adapterMeta({ kind: "UniqueConstraintViolation", constraint: { index }, originalCode: "23505" }),
      table: "registration",
    });
    expect(classifyPersistenceError(error)).toBe(expected);
  });

  it.each(cases)("ORM create (P2002), index name only in meta.target: %s", (_label, index, expected) => {
    expect(classifyPersistenceError(prismaError("Unique constraint failed", "P2002", { target: index }))).toBe(expected);
    expect(classifyPersistenceError(prismaError("Unique constraint failed", "P2002", { target: [index] }))).toBe(expected);
  });

  it.each(cases)("raw statement (P2010), index name only in the message: %s", (_label, index, expected) => {
    const error = prismaError(
      `Raw query failed. Code: \`23505\`. Message: \`duplicate key value violates unique constraint "${index}"\``,
      "P2010",
    );
    expect(classifyPersistenceError(error)).toBe(expected);
  });

  it("falls back to the reported columns when no index name is available", () => {
    const fieldsOf = (fields: string[]) =>
      prismaError("Unique constraint failed", "P2002", adapterMeta({ kind: "UniqueConstraintViolation", constraint: { fields } }));
    expect(classifyPersistenceError(fieldsOf(["student_id", "section_id"]))).toBe("UNIQUE_SECTION");
    expect(classifyPersistenceError(fieldsOf(["student_id", "course_id", "term_id"]))).toBe("UNIQUE_COURSE_TERM");
    expect(classifyPersistenceError(fieldsOf(["term_id", "course_id", "student_id"]))).toBe("UNIQUE_COURSE_TERM");
  });

  it("does not mistake another unique violation for one of these", () => {
    const other = prismaError("Unique constraint failed on the constraint: `registration_pkey`", "P2002", {
      ...adapterMeta({ kind: "UniqueConstraintViolation", constraint: { index: "registration_pkey" } }),
    });
    expect(classifyPersistenceError(other)).toBe("OTHER");
    const fields = prismaError("Unique constraint failed", "P2002", adapterMeta({ constraint: { fields: ["email"] } }));
    expect(classifyPersistenceError(fields)).toBe("OTHER");
  });

  it("names the course-and-term index first if a message somehow mentions both", () => {
    const error = prismaError(`x ${ACTIVE_SECTION_INDEX} y ${ACTIVE_COURSE_TERM_INDEX}`, "P2002");
    expect(classifyPersistenceError(error)).toBe("UNIQUE_COURSE_TERM");
  });
});

describe("classifyPersistenceError: everything else", () => {
  it.each([
    ["a CHECK violation", prismaError("Raw query failed. Code: `23514`. Message: `new row violates check constraint`", "P2010")],
    ["a foreign key violation", prismaError("Foreign key constraint violated", "P2003")],
    ["a missing record", prismaError("Record not found", "P2025")],
    ["a plain Error", new Error("boom")],
    ["a string", "boom"],
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
  ])("%s is OTHER", (_label, error) => {
    expect(classifyPersistenceError(error)).toBe("OTHER");
  });

  it("does not throw on odd shapes", () => {
    expect(classifyPersistenceError({ code: 5, message: 7, meta: "x" })).toBe("OTHER");
    expect(classifyPersistenceError({ meta: { driverAdapterError: null } })).toBe("OTHER");
    expect(classifyPersistenceError({ meta: { driverAdapterError: { cause: "x" } } })).toBe("OTHER");
  });
});

describe("toRegistrationErrorCode", () => {
  const expected: Record<PersistenceFailure, string | null> = {
    LOCK_TIMEOUT: "BUSY",
    TX_ACQUISITION_TIMEOUT: "BUSY",
    DEADLOCK: "BUSY",
    UNIQUE_SECTION: "ALREADY_REGISTERED",
    UNIQUE_COURSE_TERM: "SAME_COURSE_REGISTERED",
    TX_EXPIRED: null,
    TX_CLOSED: null,
    OTHER: null,
  };

  for (const [failure, code] of Object.entries(expected)) {
    it(`${failure} -> ${code ?? "not mapped (rethrown, shown as UNKNOWN)"}`, () => {
      expect(toRegistrationErrorCode(failure as PersistenceFailure)).toBe(code);
    });
  }

  it("never calls an execution timeout BUSY", () => {
    expect(toRegistrationErrorCode("TX_EXPIRED")).not.toBe("BUSY");
  });
});

describe("RegistrationError", () => {
  it("carries its code and optional field errors", () => {
    const plain = new RegistrationError("SECTION_FULL");
    expect(plain).toBeInstanceOf(Error);
    expect(plain.name).toBe("RegistrationError");
    expect(plain.code).toBe("SECTION_FULL");
    expect(plain.fieldErrors).toBeUndefined();

    const withFields = new RegistrationError("VALIDATION", { fieldErrors: { sectionId: "required" } });
    expect(withFields.fieldErrors).toEqual({ sectionId: "required" });
  });
});

describe("parseRegisterInput", () => {
  it("accepts a section id", () => {
    expect(parseRegisterInput({ sectionId: "abc-123" })).toEqual({ sectionId: "abc-123" });
  });

  it("trims the id", () => {
    expect(parseRegisterInput({ sectionId: "  abc-123  " })).toEqual({ sectionId: "abc-123" });
  });

  it("ignores extra fields: who is registering can never come from the client", () => {
    expect(parseRegisterInput({ sectionId: "abc", studentId: "someone-else", source: "ADMIN" })).toEqual({ sectionId: "abc" });
  });

  function fieldErrorsOfInvalid(raw: unknown) {
    try {
      parseRegisterInput(raw);
    } catch (error) {
      expect(error).toBeInstanceOf(RegistrationError);
      expect((error as RegistrationError).code).toBe("VALIDATION");
      return (error as RegistrationError).fieldErrors;
    }
    throw new Error("expected a validation error");
  }

  it.each([
    ["a missing id", {}],
    ["a blank id", { sectionId: "" }],
    ["a whitespace id", { sectionId: "   " }],
    ["a number", { sectionId: 7 }],
    ["null", { sectionId: null }],
    ["an array", { sectionId: ["a"] }],
  ])("rejects %s with the 'required' key, never Zod's English text", (_label, raw) => {
    expect(fieldErrorsOfInvalid(raw)).toEqual({ sectionId: "required" });
  });

  it("rejects an over-long id with the 'tooLong' key", () => {
    expect(fieldErrorsOfInvalid({ sectionId: "x".repeat(MAX_ID_LENGTH + 1) })).toEqual({ sectionId: "tooLong" });
    expect(parseRegisterInput({ sectionId: "x".repeat(MAX_ID_LENGTH) }).sectionId).toHaveLength(MAX_ID_LENGTH);
  });

  it.each([["null", null], ["a string", "abc"], ["undefined", undefined], ["a number", 5]])(
    "rejects input that is %s with the 'required' key",
    (_label, raw) => {
      expect(fieldErrorsOfInvalid(raw)).toEqual({ form: "required" });
    },
  );
});

describe("parseRegistrationId", () => {
  it("accepts and trims an id", () => {
    expect(parseRegistrationId("abc")).toBe("abc");
    expect(parseRegistrationId("  abc ")).toBe("abc");
  });

  it.each([["a number", 5], ["null", null], ["undefined", undefined], ["an empty string", ""], ["whitespace", "  "], ["an object", {}], ["an over-long id", "x".repeat(MAX_ID_LENGTH + 1)]])(
    "treats %s as 'not found', revealing nothing else",
    (_label, raw) => {
      try {
        parseRegistrationId(raw);
        throw new Error("expected NOT_FOUND");
      } catch (error) {
        expect(error).toBeInstanceOf(RegistrationError);
        expect((error as RegistrationError).code).toBe("NOT_FOUND");
      }
    },
  );
});
