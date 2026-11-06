import "server-only";
import { prisma } from "@/server/db";
import { CatalogError } from "./errors";

/**
 * Re-checks, against the database, that the actor is an administrator who is allowed to act.
 *
 * Every catalog data function calls this first, so authorization never depends on the caller
 * (a page, a server action, or a future caller) remembering to check. A server action can be
 * reached by a direct POST, and a page-level check does not cover it.
 */
export async function assertAdmin(actorId: string): Promise<void> {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { role: true, mustChangePassword: true },
  });
  // A missing user, a non-admin, or an admin who has not yet replaced a temporary password.
  if (!actor || actor.role !== "ADMIN" || actor.mustChangePassword) {
    throw new CatalogError("FORBIDDEN");
  }
}
