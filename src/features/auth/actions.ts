"use server";

import { headers } from "next/headers";
import { getCurrentUser } from "@/server/session";
import { AuthFlowError, type ActionResult } from "./errors";
import { changeOwnPassword } from "./password-change";
import { provisionBbuStudent } from "./provisioning";
import { changePasswordSchema, provisionBbuStudentSchema } from "./schemas";

function fieldErrorsOf(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

export interface ProvisionResultData {
  name: string;
  email: string;
  bbuStudentId: string;
  temporaryPassword: string;
}

/** Admin-only: provision a verified BBU student account. */
export async function provisionBbuStudentAction(
  input: unknown,
): Promise<ActionResult<ProvisionResultData>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: { code: "UNAUTHENTICATED" } };
  if (user.mustChangePassword) return { ok: false, error: { code: "FORBIDDEN" } };

  const parsed = provisionBbuStudentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION", fieldErrors: fieldErrorsOf(parsed.error.issues) } };
  }

  try {
    const created = await provisionBbuStudent(user.id, parsed.data);
    return {
      ok: true,
      data: {
        name: created.name,
        email: created.email,
        bbuStudentId: created.bbuStudentId,
        temporaryPassword: created.temporaryPassword,
      },
    };
  } catch (error) {
    if (error instanceof AuthFlowError) return { ok: false, error: { code: error.code } };
    console.error("provisionBbuStudentAction failed", error instanceof Error ? error.name : "unknown");
    return { ok: false, error: { code: "UNKNOWN" } };
  }
}

/** Change the signed-in user's password (also clears the forced-change flag). */
export async function changePasswordAction(input: unknown): Promise<ActionResult<null>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: { code: "UNAUTHENTICATED" } };

  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION", fieldErrors: fieldErrorsOf(parsed.error.issues) } };
  }

  try {
    await changeOwnPassword({
      requestHeaders: await headers(),
      userId: user.id,
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.newPassword,
    });
    return { ok: true, data: null };
  } catch (error) {
    if (error instanceof AuthFlowError) return { ok: false, error: { code: error.code } };
    console.error("changePasswordAction failed", error instanceof Error ? error.name : "unknown");
    return { ok: false, error: { code: "UNKNOWN" } };
  }
}
