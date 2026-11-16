import "server-only";
import { selfRegistrationEligibility } from "@/domain/registration";
import { prisma } from "@/server/db";
import { RegistrationError } from "./errors";

/**
 * Re-checks, against the database, that the actor is a student who may register themself: a STUDENT
 * account that has already replaced any temporary password (rule from src/domain/registration.ts).
 * BBU and external students are treated alike; an unverified email address does not matter.
 *
 * Every student-facing registration function calls this first, so authorization never depends on the
 * caller (a page, a server action, or a future caller) remembering to check. Call it BEFORE opening a
 * transaction: it uses the global client, and a transaction callback must only use its own `tx`.
 */
export async function assertStudent(actorId: string): Promise<void> {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { role: true, mustChangePassword: true, accountStatus: true },
  });
  // A missing user, an administrator, or a student who has not yet replaced a temporary password.
  if (!actor || !selfRegistrationEligibility(actor).eligible) {
    throw new RegistrationError("FORBIDDEN");
  }
  // A suspended student can do nothing here (their sessions are revoked too; this is the check behind that one).
  if (actor.accountStatus === "SUSPENDED") throw new RegistrationError("STUDENT_SUSPENDED");
}
