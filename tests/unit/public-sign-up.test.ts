import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

const BASE = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://localhost:5432/unused",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("PUBLIC_SIGN_UP", () => {
  it("is on when unset or empty", () => {
    expect(parseEnv(BASE).PUBLIC_SIGN_UP).toBe("on");
    expect(parseEnv({ ...BASE, PUBLIC_SIGN_UP: "" }).PUBLIC_SIGN_UP).toBe("on");
  });

  it("accepts on and off, whatever the case or the spaces around it", () => {
    expect(parseEnv({ ...BASE, PUBLIC_SIGN_UP: " OFF " }).PUBLIC_SIGN_UP).toBe("off");
    expect(parseEnv({ ...BASE, PUBLIC_SIGN_UP: "On" }).PUBLIC_SIGN_UP).toBe("on");
  });

  it.each(["false", "0", "of", "closed"])("refuses %j instead of leaving sign-up open", (value) => {
    expect(() => parseEnv({ ...BASE, PUBLIC_SIGN_UP: value })).toThrow('PUBLIC_SIGN_UP must be "on" or "off"');
  });
});
