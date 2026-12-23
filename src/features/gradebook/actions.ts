"use server";

import type { GradingRules } from "@/domain/gradebook";
import { RegistrationError } from "@/features/registration/errors";
import { getCurrentUser } from "@/server/session";
import { GradebookError, type GradebookActionResult, type GradebookErrorCode } from "./errors";
import { addSession, removeSession, saveMarks, saveRules, saveScores, type SessionDto } from "./gradebook";

/**
 * Shared wrapper of these actions, with the same guarantees as the one in features/registration/actions.ts: signed out is UNAUTHENTICATED, the
 * data function gets the signed-in user's id and the raw input and checks both itself, and an unexpected failure is logged by type only.
 */
async function run<T>(label: string, work: (actorId: string) => Promise<T>): Promise<GradebookActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: { code: "UNAUTHENTICATED" } };
  try {
    return { ok: true, data: await work(user.id) };
  } catch (error) {
    if (error instanceof GradebookError) return { ok: false, error: { code: error.code } };
    // From the shared section lock: only these two can come out of it.
    if (error instanceof RegistrationError && (error.code === "BUSY" || error.code === "NOT_FOUND")) return { ok: false, error: { code: error.code satisfies GradebookErrorCode } };
    console.error(`${label} failed`, error instanceof Error ? error.name : "unknown");
    return { ok: false, error: { code: "UNKNOWN" } };
  }
}

export async function addSessionAction(input: unknown): Promise<GradebookActionResult<SessionDto>> {
  return run("addSessionAction", (actorId) => addSession(actorId, input));
}

export async function removeSessionAction(input: unknown): Promise<GradebookActionResult<{ sessionId: string }>> {
  return run("removeSessionAction", (actorId) => removeSession(actorId, input));
}

export async function saveMarksAction(input: unknown): Promise<GradebookActionResult<{ saved: number }>> {
  return run("saveMarksAction", (actorId) => saveMarks(actorId, input));
}

export async function saveScoresAction(input: unknown): Promise<GradebookActionResult<{ saved: number }>> {
  return run("saveScoresAction", (actorId) => saveScores(actorId, input));
}

export async function saveRulesAction(input: unknown): Promise<GradebookActionResult<GradingRules>> {
  return run("saveRulesAction", (actorId) => saveRules(actorId, input));
}
