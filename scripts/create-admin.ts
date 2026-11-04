/**
 * Create the first (or another) administrator. Run by an operator on the server:
 *
 *   ADMIN_EMAIL=you@example.com pnpm admin:create
 *
 * Environment (read from the process environment or .env):
 *   ADMIN_EMAIL      required
 *   ADMIN_NAME       optional, default "Administrator"
 *   ADMIN_PASSWORD   optional. If unset, a random temporary password is generated, printed
 *                    ONCE, and the admin must change it at first sign-in.
 *
 * No password is hardcoded anywhere. Public sign-up can never create an admin.
 */
import "dotenv/config";
import { AuthFlowError } from "../src/features/auth/errors";
import { createAdminAccount } from "../src/features/auth/bootstrap";
import { generateTemporaryPassword } from "../src/features/auth/password";
import { prisma } from "../src/server/db";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim();
  if (!email) {
    console.error("ADMIN_EMAIL is required. Example: ADMIN_EMAIL=admin@example.com pnpm admin:create");
    process.exitCode = 1;
    return;
  }
  const name = process.env.ADMIN_NAME?.trim() || "Administrator";
  const provided = process.env.ADMIN_PASSWORD;
  const password = provided && provided.length > 0 ? provided : generateTemporaryPassword();
  const generated = !provided;

  try {
    const created = await createAdminAccount({ name, email, password, mustChangePassword: generated });
    console.log(`Administrator created: ${created.email}`);
    if (generated) {
      console.log("");
      console.log("Temporary password (shown ONCE, change it at first sign-in):");
      console.log(password);
    }
  } catch (error) {
    if (error instanceof AuthFlowError) {
      console.error(`Could not create administrator: ${error.code}${error.message !== error.code ? ` (${error.message})` : ""}`);
      process.exitCode = 1;
      return;
    }
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

main();
