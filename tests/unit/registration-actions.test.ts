import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegistrationError, type RegistrationErrorCode } from "@/features/registration/errors";

// No database: the session and the data layer are replaced, so these tests are about the WRAPPER only: who may
// reach the data layer, what is passed to it, and what comes back. The real data layer is exercised, through the
// real actions, in tests/integration/registration-actions.test.ts.
const session = vi.hoisted(() => ({ current: null as { id: string; mustChangePassword: boolean } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));

const student = vi.hoisted(() => ({ registerForSection: vi.fn(), checkRegistration: vi.fn(), cancelMyRegistration: vi.fn() }));
vi.mock("@/features/registration/registrations", () => student);

const admin = vi.hoisted(() => ({ adminRegisterStudent: vi.fn(), adminCancelRegistration: vi.fn(), findStudents: vi.fn() }));
vi.mock("@/features/registration/admin", () => admin);

const actions = await import("@/features/registration/actions");

const CASES = [
  { name: "registerForSectionAction", call: (input: unknown) => actions.registerForSectionAction(input), mock: student.registerForSection },
  { name: "checkRegistrationAction", call: (input: unknown) => actions.checkRegistrationAction(input), mock: student.checkRegistration },
  { name: "cancelMyRegistrationAction", call: (input: unknown) => actions.cancelMyRegistrationAction(input), mock: student.cancelMyRegistration },
  { name: "adminRegisterStudentAction", call: (input: unknown) => actions.adminRegisterStudentAction(input), mock: admin.adminRegisterStudent },
  { name: "adminCancelRegistrationAction", call: (input: unknown) => actions.adminCancelRegistrationAction(input), mock: admin.adminCancelRegistration },
  { name: "findStudentsAction", call: (input: unknown) => actions.findStudentsAction(input), mock: admin.findStudents },
] as const;

const ALL_MOCKS = [...Object.values(student), ...Object.values(admin)];

beforeEach(() => {
  session.current = null;
  for (const mock of ALL_MOCKS) mock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const signedIn = (id = "user-1") => {
  session.current = { id, mustChangePassword: false };
};

describe("the module", () => {
  it("exports exactly the six approved actions, and nothing else", () => {
    expect(Object.keys(actions).sort()).toEqual(
      [
        "adminCancelRegistrationAction",
        "adminRegisterStudentAction",
        "cancelMyRegistrationAction",
        "checkRegistrationAction",
        "findStudentsAction",
        "registerForSectionAction",
      ].sort(),
    );
    for (const value of Object.values(actions)) expect(typeof value).toBe("function");
  });
});

describe.each(CASES)("$name", ({ call, mock }) => {
  it("is UNAUTHENTICATED when nobody is signed in, whatever the input, and never reaches the data layer", async () => {
    for (const input of [undefined, null, {}, "x", 5, { sectionId: "s", studentId: "t" }, ["a"]]) {
      expect(await call(input)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    }
    expect(mock).not.toHaveBeenCalled();
  });

  it("is FORBIDDEN while the user still has a temporary password, and never reaches the data layer", async () => {
    session.current = { id: "user-1", mustChangePassword: true };
    expect(await call({ any: "thing" })).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(mock).not.toHaveBeenCalled();
  });

  it("passes the signed-in user's id and the client's input to the data function, and nothing else", async () => {
    signedIn("user-42");
    mock.mockResolvedValueOnce("RESULT");
    // Things a hostile client might try to smuggle in: an actor, a role, the source, the registrar, and the options
    // the data layer accepts (a clock, lock and transaction timeouts).
    const input = {
      sectionId: "s1",
      studentId: "s2",
      actorId: "someone-else",
      role: "ADMIN",
      source: "ADMIN",
      registeredById: "admin-1",
      clock: () => new Date(0),
      lockTimeoutMs: 1,
      transactionTimeoutMs: 1,
    };
    await call(input);

    expect(mock).toHaveBeenCalledTimes(1);
    const args = mock.mock.calls[0]!;
    expect(args).toHaveLength(2); // (actorId, input): there is no third argument for options
    expect(args[0]).toBe("user-42"); // from the session, never from the input
    expect(args[1]).toBe(input);
  });

  it("returns { ok: true, data } and only that", async () => {
    signedIn();
    const data = { id: "r1" };
    mock.mockResolvedValueOnce(data);
    const result = await call("input");
    expect(result).toEqual({ ok: true, data });
    expect(Object.keys(result).sort()).toEqual(["data", "ok"]);
  });

  it("turns a RegistrationError into its code, with no other keys when there are no field errors", async () => {
    signedIn();
    mock.mockRejectedValueOnce(new RegistrationError("SECTION_FULL"));
    const result = await call("input");
    expect(result).toEqual({ ok: false, error: { code: "SECTION_FULL" } });
    expect(Object.keys((result as { error: object }).error)).toEqual(["code"]);
  });

  it("keeps field errors, which are translation keys", async () => {
    signedIn();
    mock.mockRejectedValueOnce(new RegistrationError("VALIDATION", { fieldErrors: { sectionId: "required" } }));
    expect(await call({})).toEqual({ ok: false, error: { code: "VALIDATION", fieldErrors: { sectionId: "required" } } });
  });

  it("reports an unexpected error as UNKNOWN and logs only its type, never its message", async () => {
    signedIn("secret-user-id");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mock.mockRejectedValueOnce(new Error("connection details: secret-host password=hunter2 SELECT * FROM user"));

    expect(await call({ sectionId: "secret-section" })).toEqual({ ok: false, error: { code: "UNKNOWN" } });

    expect(log).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(log.mock.calls);
    for (const secret of ["secret-host", "hunter2", "SELECT", "secret-user-id", "secret-section"]) expect(logged).not.toContain(secret);
    expect(log.mock.calls[0]![1]).toBe("Error");
  });

  it("logs 'unknown' for a thrown value that is not an Error, and still reports UNKNOWN", async () => {
    signedIn();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mock.mockRejectedValueOnce("a string with secret-host in it");
    expect(await call("input")).toEqual({ ok: false, error: { code: "UNKNOWN" } });
    expect(log.mock.calls[0]![1]).toBe("unknown");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-host");
  });

  it("does not leak an error's own extra properties (a code, a cause, a stack) into the result", async () => {
    signedIn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("boom"), { code: "P2002", meta: { target: "secret" }, cause: "secret-cause" });
    mock.mockRejectedValueOnce(error);
    const result = await call("input");
    expect(result).toEqual({ ok: false, error: { code: "UNKNOWN" } });
    expect(JSON.stringify(result)).not.toMatch(/P2002|secret|boom|stack/);
  });
});

describe("every registration error code travels unchanged to the caller", () => {
  // A full record, so adding a code without deciding how it travels is a compile error.
  const codes: Record<RegistrationErrorCode, true> = {
    UNAUTHENTICATED: true,
    FORBIDDEN: true,
    VALIDATION: true,
    NOT_FOUND: true,
    SECTION_NOT_OPEN: true,
    REGISTRATION_NOT_OPEN_YET: true,
    REGISTRATION_CLOSED: true,
    ALREADY_REGISTERED: true,
    SAME_COURSE_REGISTERED: true,
    SECTION_FULL: true,
    REGISTRATION_NOT_ACTIVE: true,
    CANCELLATION_CLOSED: true,
    STUDENT_SUSPENDED: true,
    SAME_SECTION: true,
    SCHEDULE_CONFLICT: true,
    BUSY: true,
    UNKNOWN: true,
  };

  it.each(Object.keys(codes) as RegistrationErrorCode[])("%s", async (code) => {
    signedIn();
    student.registerForSection.mockRejectedValueOnce(new RegistrationError(code));
    expect(await actions.registerForSectionAction({ sectionId: "s" })).toEqual({ ok: false, error: { code } });
  });
});

describe("the two kinds of action stay apart", () => {
  it("a student action never calls an administrator function, and the other way round", async () => {
    signedIn();
    student.registerForSection.mockResolvedValue({});
    student.cancelMyRegistration.mockResolvedValue({});
    admin.adminRegisterStudent.mockResolvedValue({});
    admin.adminCancelRegistration.mockResolvedValue({});
    admin.findStudents.mockResolvedValue([]);

    await actions.registerForSectionAction({});
    await actions.cancelMyRegistrationAction("r");
    expect(admin.adminRegisterStudent).not.toHaveBeenCalled();
    expect(admin.adminCancelRegistration).not.toHaveBeenCalled();
    expect(admin.findStudents).not.toHaveBeenCalled();

    await actions.adminRegisterStudentAction({});
    await actions.adminCancelRegistrationAction("r");
    await actions.findStudentsAction("q");
    expect(student.registerForSection).toHaveBeenCalledTimes(1);
    expect(student.cancelMyRegistration).toHaveBeenCalledTimes(1);
  });
});
