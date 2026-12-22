import "server-only";
import { getEnv } from "@/lib/env";
import { getEmailStatus, type EmailStatus } from "./status";

/**
 * Called once when the server starts. Invalid email settings throw here (see parseEnv), so a production server with a
 * missing or half-finished email setup does not start quietly. A server that is running with email OFF says so in its log,
 * with the reason, so nobody finds out later from a student. No setting's value is ever printed.
 */
export function reportEmailConfiguration(log: Pick<Console, "info" | "warn"> = console): EmailStatus {
  const status = getEmailStatus();
  if (status.sends) log.info(`[email] ${status.message}`);
  else log.warn(`[email] WARNING: ${status.message}`);
  if (!status.sends && process.env.NODE_ENV === "production" && getEnv().BBU_EMAIL_VERIFICATION === "on") {
    log.warn("[email] WARNING: BBU_EMAIL_VERIFICATION is on, but school email verification stays OFF because this server cannot send its codes.");
  }
  return status;
}

/**
 * What the server runs at start-up. A bad email setting is reported clearly and, in production, stops the process (exit code 1):
 * a deployment with broken email settings must never look "up". In development the error is thrown so it shows on screen.
 * (This lives here, not in instrumentation.ts, because that file is also scanned for the Edge runtime, which has no process.exit.)
 */
export function checkEmailConfigurationAtStartup(): void {
  try {
    reportEmailConfiguration();
  } catch (error) {
    // The message names the setting and what is wrong with it, never a value (see parseEnv).
    console.error(`[email] FATAL: the server cannot start. ${error instanceof Error ? error.message : "Invalid environment configuration."}`);
    if (process.env.NODE_ENV === "production") process.exit(1);
    throw error;
  }
}
