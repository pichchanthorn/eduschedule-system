// Runs once when the server starts (Next.js calls register()). It checks the email settings, so that a missing or
// half-finished setup fails at start-up with a clear message, and a server running with email off says so in its log.
// The work is in @/server/email/startup (Node only); see checkEmailConfigurationAtStartup.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { checkEmailConfigurationAtStartup } = await import("@/server/email/startup");
  checkEmailConfigurationAtStartup();
}
