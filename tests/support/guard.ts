/** Refuse to run destructive tests against anything that is not clearly a test database. */
export function assertTestDatabase(url: string | undefined): asserts url is string {
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Example: TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/eduschedule_test",
    );
  }
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test")) {
    throw new Error(`Refusing to run integration tests: database "${dbName}" does not end in "_test".`);
  }
}
