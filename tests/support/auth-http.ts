import { randomBytes } from "node:crypto";
import { auth } from "@/server/auth";

const BASE = "http://localhost:3000";

export interface AuthResponse {
  status: number;
  body: Record<string, unknown> | null;
  cookie: string;
}

/** Calls Better Auth's real HTTP handler, exactly as the browser would via /api/auth/*. */
export async function authPost(path: string, body: unknown, cookie?: string): Promise<AuthResponse> {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  const text = await response.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }
  const setCookies = response.headers.getSetCookie?.() ?? [];
  const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");
  return { status: response.status, body: parsed, cookie: cookieHeader };
}

/** Random per run, so no working password literal lives in the repository. */
export const randomPassword = () => `Tp-${randomBytes(12).toString("base64url")}`;

export const TEST_PASSWORD_A = randomPassword();

/** A request exactly as the browser would send it to the real /api/auth route. */
export function routeRequest(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, ...headers },
    body: JSON.stringify(body),
  });
}
