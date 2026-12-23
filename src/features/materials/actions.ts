"use server";

import { getCurrentUser } from "@/server/session";
import { MaterialError, type MaterialActionResult } from "./errors";
import { addMaterial, removeMaterial, updateMaterial } from "./materials";

// Server actions can be called by a direct POST, so each one checks the session itself; the data functions then check in the database
// that this account looks after this section.

async function run(label: string, work: (actorId: string) => Promise<unknown>): Promise<MaterialActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: { code: "UNAUTHENTICATED" } };
  try {
    await work(user.id);
    return { ok: true };
  } catch (error) {
    if (error instanceof MaterialError) return { ok: false, error: { code: error.code, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) } };
    // Log only the error type: messages can contain submitted values.
    console.error(`${label} failed`, error instanceof Error ? error.name : "unknown");
    return { ok: false, error: { code: "UNKNOWN" } };
  }
}

/** An id from the client is untrusted: anything that does not look like one of ours cannot name anything. */
function idOf(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new MaterialError("NOT_FOUND");
  return value;
}

export async function addMaterialAction(sectionId: unknown, input: unknown): Promise<MaterialActionResult> {
  return run("addMaterialAction", (actorId) => addMaterial(actorId, idOf(sectionId), input));
}

export async function updateMaterialAction(sectionId: unknown, id: unknown, input: unknown): Promise<MaterialActionResult> {
  return run("updateMaterialAction", (actorId) => updateMaterial(actorId, idOf(sectionId), idOf(id), input));
}

export async function removeMaterialAction(sectionId: unknown, id: unknown): Promise<MaterialActionResult> {
  return run("removeMaterialAction", (actorId) => removeMaterial(actorId, idOf(sectionId), idOf(id)));
}
