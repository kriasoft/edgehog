// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Database migration command
 * Runs pending database migrations
 */

import { validateDatabaseEnvironment, validateDependencies } from "@edgehog/db";

interface MigrateOptions {
  databaseUrl?: string;
  verbose?: boolean;
}

export async function migrate(options: MigrateOptions): Promise<void> {
  const databaseUrl = options.databaseUrl || process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL environment variable not set and --database-url not provided",
    );
  }

  // Validate system dependencies (psql must be installed)
  await validateDependencies();

  // Validate database environment (PostgreSQL 17, TimescaleDB extension)
  await validateDatabaseEnvironment(databaseUrl);

  throw new Error(
    "Migration command not yet implemented. Use 'edgehog db create' for fresh databases.",
  );
}
