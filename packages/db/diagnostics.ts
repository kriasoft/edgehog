// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { execa } from "execa";

/**
 * Validates that required system dependencies are installed and available.
 * Specifically checks that psql (PostgreSQL client) is in PATH.
 *
 * @throws If psql is not found in PATH
 */
export async function validateDependencies(): Promise<void> {
  try {
    // Try to find psql in PATH using 'command -v' (POSIX standard) or 'where' (Windows)
    const isWindows = process.platform === "win32";
    const result = await execa(
      isWindows ? "where" : "sh",
      isWindows ? ["psql.exe"] : ["-c", "command -v psql"],
      {
        reject: false,
        stdio: "pipe",
      },
    );

    if (result.exitCode !== 0) {
      throw new Error(
        "psql (PostgreSQL client) not found in PATH.\n" +
          "Install PostgreSQL:\n" +
          "  macOS: brew install postgresql@17\n" +
          "  Ubuntu/Debian: sudo apt-get install postgresql-client-17\n" +
          "  Windows: https://www.postgresql.org/download/\n" +
          "  Other: https://www.postgresql.org/download/",
      );
    }
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Failed to check for psql availability");
  }
}

/**
 * Validates that the database environment meets EdgeHog requirements:
 * - PostgreSQL 17 or later
 * - TimescaleDB extension installed and enabled
 *
 * @param databaseUrl - PostgreSQL connection URL
 * @throws If database version is < 17 or TimescaleDB extension is not available
 */
export async function validateDatabaseEnvironment(
  databaseUrl: string,
): Promise<void> {
  try {
    // Check PostgreSQL version
    const versionResult = await execa("psql", [
      databaseUrl,
      "-t",
      "-c",
      "SELECT version();",
    ], {
      reject: false,
      stdio: "pipe",
    });

    if (versionResult.exitCode !== 0) {
      const error = versionResult.stderr || "Unknown error";
      throw new Error(
        "Failed to connect to database or query version.\n" + "Error: " + error,
      );
    }

    const versionOutput = versionResult.stdout.trim();
    // Extract major version number from version string (e.g., "PostgreSQL 17.0" -> 17)
    const versionMatch = versionOutput.match(/PostgreSQL (\d+)/);
    const majorVersion = versionMatch?.[1] ? parseInt(versionMatch[1], 10) : 0;

    if (majorVersion < 17) {
      throw new Error(
        `PostgreSQL 17 or later required, found: ${majorVersion}\n` +
          "Upgrade your PostgreSQL installation or database server.",
      );
    }

    // Check TimescaleDB extension
    const extensionResult = await execa("psql", [
      databaseUrl,
      "-t",
      "-c",
      "SELECT 1 FROM pg_available_extensions WHERE name = 'timescaledb';",
    ], {
      reject: false,
      stdio: "pipe",
    });

    if (extensionResult.exitCode !== 0) {
      throw new Error("Failed to check for TimescaleDB extension availability");
    }

    const extensionOutput = extensionResult.stdout.trim();

    if (!extensionOutput || extensionOutput === "") {
      throw new Error(
        "TimescaleDB extension not found.\n" +
          "Install TimescaleDB on your PostgreSQL server:\n" +
          "  See: https://docs.timescale.com/install/\n" +
          "Or use a managed PostgreSQL service with TimescaleDB pre-installed.",
      );
    }
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Failed to validate database environment");
  }
}
