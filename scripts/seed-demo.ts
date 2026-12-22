/**
 * Fill an EMPTY database with demo data (see docs/demo.md):
 *
 *   pnpm demo:seed
 *
 * Environment (read from the process environment or .env):
 *   DATABASE_URL    which database. It must have the migrations and no accounts or courses; otherwise nothing is written.
 *   DEMO_PASSWORD   optional, at least 12 characters. If unset, a random one is generated and printed ONCE. All demo accounts share it.
 *
 * Never point this at a real deployment: the demo administrator has full access.
 */
import "dotenv/config";
import { generateTemporaryPassword } from "../src/features/auth/password";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../src/features/auth/schemas";
import { prisma } from "../src/server/db";
import { DEMO_ADMIN_EMAIL, DEMO_INSTRUCTOR_EMAIL, DEMO_NEW_STUDENT_EMAIL, DEMO_STUDENT_EMAIL, DemoSeedRefused, seedDemoData } from "./demo-data";

async function main() {
  const provided = process.env.DEMO_PASSWORD;
  if (provided && (provided.length < MIN_PASSWORD_LENGTH || provided.length > MAX_PASSWORD_LENGTH)) {
    console.error(`DEMO_PASSWORD must have ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
    process.exitCode = 1;
    return;
  }
  const password = provided || generateTemporaryPassword();

  try {
    console.log("Loading demo data. A database on another continent can take several minutes; please leave this running.");
    await seedDemoData({ password, onStage: (stage) => console.log(`  Saving ${stage}...`) });
    console.log("Demo data loaded.");
    console.log(`  Administrator:            ${DEMO_ADMIN_EMAIL}`);
    console.log(`  Instructor:               ${DEMO_INSTRUCTOR_EMAIL}`);
    console.log(`  Student:                  ${DEMO_STUDENT_EMAIL}`);
    console.log(`  Student, first sign-in:   ${DEMO_NEW_STUDENT_EMAIL}`);
    console.log(provided ? "  Password for all of them: the DEMO_PASSWORD you set" : `  Password for all of them (shown ONCE): ${password}`);
  } catch (error) {
    if (!(error instanceof DemoSeedRefused)) throw error;
    console.error(`${error.message} Nothing was changed.`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
