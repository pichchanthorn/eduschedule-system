"use server";

import { runAsStudent, type ActionResult } from "@/features/students/run";
import { confirmSchoolEmailCode, requestSchoolEmailCode } from "./verification";

/** A signed-in learner asks for a code. The account is the session's; no id is accepted. */
export async function requestSchoolEmailCodeAction(email: unknown): Promise<ActionResult<{ email: string }>> {
  return runAsStudent("requestSchoolEmailCodeAction", (studentId) => requestSchoolEmailCode(studentId, email));
}

export async function confirmSchoolEmailCodeAction(code: unknown): Promise<ActionResult<{ email: string }>> {
  return runAsStudent("confirmSchoolEmailCodeAction", (studentId) => confirmSchoolEmailCode(studentId, code));
}
