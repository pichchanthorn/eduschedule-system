import "server-only";
import { assertAdmin } from "@/features/catalog/authorization";
import { CatalogError } from "@/features/catalog/errors";
import { StudentError } from "./errors";

/**
 * Re-checks, against the database, that the actor is an administrator who is allowed to act (an ADMIN who has
 * replaced any temporary password). Every student-management function calls this first, so authorization never
 * depends on the caller. All administrators have the same permissions in this version.
 */
export async function requireAdmin(actorId: string): Promise<void> {
  try {
    await assertAdmin(actorId);
  } catch (error) {
    if (error instanceof CatalogError) throw new StudentError("FORBIDDEN");
    throw error;
  }
}
