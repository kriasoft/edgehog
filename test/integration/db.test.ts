// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import {
  checkSchemaExists,
  dropSchema,
  validateDependencies,
} from "@edgehog/db";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { $ } from "bun";

// Test database URL - uses local PostgreSQL instance
const TEST_DB_URL = process.env.TEST_DATABASE_URL!;

// Project root for test execution
const PROJECT_ROOT = import.meta.dir.split("/test/")[0];

describe("edgehog db integration tests", () => {
  beforeAll(async () => {
    // Validate environment before running tests
    try {
      await validateDependencies();
      console.log("✓ psql is available");
    } catch (error) {
      console.error("✗ psql not found in PATH - skipping integration tests");
      process.exit(0);
    }
  });

  test("schema directory path resolution - should find migration files", async () => {
    // Verify that schema directory is properly resolved for all runtimes
    // This catches issues where compiled (dist/index.js) or source (index.ts)
    // entry points can't find the schema/ directory
    const { getMigrationFiles } = await import("@edgehog/db");

    const files = await getMigrationFiles();
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((f) => f.endsWith(".sql"))).toBe(true);
  });

  afterAll(async () => {
    // Cleanup: drop test schema if it exists
    try {
      await dropSchema({ databaseUrl: TEST_DB_URL });
      console.log("✓ Cleaned up test database");
    } catch (error) {
      // Ignore cleanup errors
      console.log("Note: Test database cleanup skipped");
    }
  });

  test("edgehog db create - should create schema from scratch", async () => {
    // Ensure schema doesn't exist
    try {
      await dropSchema({ databaseUrl: TEST_DB_URL });
    } catch {
      // Schema might not exist yet
    }

    // Run: edgehog db create
    const result = await $`bun run packages/edgehog/cli.ts db create`
      .env({ DATABASE_URL: TEST_DB_URL })
      .cwd(PROJECT_ROOT);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("✔"); // listr2 checkmark

    // Verify schema was created
    const exists = await checkSchemaExists(TEST_DB_URL);
    expect(exists).toBe(true);
  });

  test("edgehog db create - should fail if schema already exists", async () => {
    // Ensure schema exists
    await $`bun run packages/edgehog/cli.ts db create`
      .env({ DATABASE_URL: TEST_DB_URL })
      .cwd(PROJECT_ROOT);

    // Try to create again - should fail
    try {
      await $`bun run packages/edgehog/cli.ts db create`
        .env({ DATABASE_URL: TEST_DB_URL })
        .cwd(PROJECT_ROOT);
      expect(true).toBe(false); // Should have thrown
    } catch (error) {
      expect((error as any).exitCode).toBe(1);
      expect((error as any).stderr.toString()).toContain("already exists");
    }
  });

  test("edgehog db reset - should drop and recreate schema", async () => {
    // Ensure schema exists
    await $`bun run packages/edgehog/cli.ts db create`
      .env({ DATABASE_URL: TEST_DB_URL })
      .cwd(PROJECT_ROOT);

    // Run: edgehog db reset --force
    const result = await $`bun run packages/edgehog/cli.ts db reset --force`
      .env({ DATABASE_URL: TEST_DB_URL })
      .cwd(PROJECT_ROOT);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("✔"); // listr2 checkmark

    // Verify schema was recreated
    const exists = await checkSchemaExists(TEST_DB_URL);
    expect(exists).toBe(true);
  });

  test("edgehog db reset --force - should skip confirmation prompt", async () => {
    // Ensure schema exists
    await $`bun run packages/edgehog/cli.ts db create`
      .env({ DATABASE_URL: TEST_DB_URL })
      .cwd(PROJECT_ROOT);

    // Run with --force flag
    const result = await $`bun run packages/edgehog/cli.ts db reset --force`
      .env({ DATABASE_URL: TEST_DB_URL })
      .cwd(PROJECT_ROOT);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("✔");
  });
});
