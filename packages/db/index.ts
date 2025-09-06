// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { execa } from "execa";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "fast-glob";

export {
  validateDependencies,
  validateDatabaseEnvironment,
} from "./diagnostics";

const moduleDir =
  typeof import.meta.dir === "string"
    ? import.meta.dir
    : fileURLToPath(new URL(".", import.meta.url));

// Handle both source (index.ts) and compiled (dist/index.js) entry points
// - Bun loads from package root: /node_modules/@edgehog/db → schema/ is sibling
// - Node.js loads from dist/: /node_modules/@edgehog/db/dist → schema/ is ../schema
let schemaDir = join(moduleDir, "schema");
if (!existsSync(schemaDir)) {
  // Fallback for Node.js loading from dist/ subdirectory
  const fallbackDir = join(moduleDir, "..", "schema");
  if (existsSync(fallbackDir)) {
    schemaDir = fallbackDir;
  } else {
    // Provide helpful error if schema directory not found in either location
    throw new Error(
      `Schema directory not found. This may indicate an incomplete @edgehog/db installation.\n` +
      `Tried paths:\n` +
      `  1. ${join(moduleDir, "schema")}\n` +
      `  2. ${fallbackDir}\n` +
      `Module loaded from: ${moduleDir}`,
    );
  }
}

export interface SchemaOptions {
  databaseUrl?: string;
  stdout?: "inherit" | "pipe" | "ignore";
  stderr?: "inherit" | "pipe" | "ignore";
}

export interface MigrationMetadata {
  file: string;
  provides: string;
  requires: string[];
  optional: boolean;
  rerunSafe: boolean;
}

/**
 * Result from executing a psql command
 */
export interface PsqlResult {
  stdout: string;
  stderr: string;
  exitCode?: number;
  hasError: boolean;
}

/**
 * Execute a psql command and capture both stdout and stderr
 *
 * @param databaseUrl - PostgreSQL connection URL
 * @param sql - SQL command to execute
 * @returns Parsed result with stdout, stderr, exit code, and error flag
 */
export async function executePsqlCommand(
  databaseUrl: string,
  sql: string,
): Promise<PsqlResult> {
  try {
    const result = await execa("psql", [databaseUrl, "-q", "-c", sql], {
      reject: false,
      stdio: "pipe",
    });

    const stdout = result.stdout || "";
    const stderr = result.stderr || "";
    const hasError = result.exitCode !== 0 || stderr.includes("ERROR");

    return {
      stdout,
      stderr,
      exitCode: result.exitCode,
      hasError,
    };
  } catch (error) {
    return {
      stdout: "",
      stderr: error instanceof Error ? error.message : "Unknown error",
      exitCode: 1,
      hasError: true,
    };
  }
}

/**
 * Execute a psql file and capture both stdout and stderr
 *
 * @param databaseUrl - PostgreSQL connection URL
 * @param filePath - Path to SQL file
 * @returns Parsed result with stdout, stderr, exit code, and error flag
 */
export async function executePsqlFile(
  databaseUrl: string,
  filePath: string,
): Promise<PsqlResult> {
  try {
    const result = await execa("psql", [
      databaseUrl,
      "-q",
      "-c",
      "SET client_min_messages = WARNING;",
      "-f",
      filePath,
    ], {
      reject: false,
      stdio: "pipe",
    });

    const stdout = result.stdout || "";
    const stderr = result.stderr || "";
    const hasError = result.exitCode !== 0 || stderr.includes("ERROR");

    return {
      stdout,
      stderr,
      exitCode: result.exitCode,
      hasError,
    };
  } catch (error) {
    return {
      stdout: "",
      stderr: error instanceof Error ? error.message : "Unknown error",
      exitCode: 1,
      hasError: true,
    };
  }
}

/**
 * Convert absolute file paths in error messages to relative paths
 * Replaces absolute paths with relative paths from current working directory
 *
 * @param stderr - stderr output from psql
 * @param absolutePath - absolute path to convert to relative
 * @returns stderr with paths converted to relative
 */
function convertPathsToRelative(stderr: string, absolutePath?: string): string {
  if (!stderr || !absolutePath) return stderr;

  // Convert absolute path to relative from cwd
  const relativePath = relative(process.cwd(), absolutePath);
  // Replace all occurrences of the absolute path with relative path in stderr
  return stderr.replace(new RegExp(absolutePath, "g"), relativePath);
}

/**
 * Extract error details from stderr output
 * Filters for ERROR and LINE keywords, limiting to first 5 lines
 *
 * @param stderr - stderr output from psql
 * @param absolutePath - optional absolute path to convert to relative in output
 * @returns Formatted error details string
 */
export function extractErrorDetails(
  stderr: string,
  absolutePath?: string,
): string {
  if (!stderr) return "";

  // Convert paths to relative if provided
  const processedStderr = convertPathsToRelative(stderr, absolutePath);

  return processedStderr
    .split("\n")
    .filter((line) => line.includes("ERROR") || line.includes("LINE") || line.includes("FATAL"))
    .slice(0, 5)
    .join("\n");
}

/**
 * Get ordered list of migration files from the schema directory.
 * Returns filenames sorted lexically (e.g., ['000_core.sql', '110_exchanges.sql', ...])
 */
export async function getMigrationFiles(): Promise<string[]> {
  const migrationFiles = globSync("*.sql", {
    cwd: schemaDir,
    onlyFiles: true,
    absolute: false,
  });

  return migrationFiles.sort();
}

/**
 * Parse the header from a migration file to extract metadata.
 * Supports both old format (Provides, Optional, Re-run safe only) and new format (with File and Requires).
 * Returns null if file doesn't exist or required fields are missing.
 *
 * Expected header format (flexible):
 * -- Provides: <objects>
 * -- Optional: YES or NO
 * -- Re-run safe: YES or NO
 * (-- Requires: <files> or None - optional, defaults to empty array)
 * (-- File: <filename> - optional)
 */
export async function getMigrationMetadata(
  file: string,
): Promise<MigrationMetadata | null> {
  try {
    const filePath = join(schemaDir, file);
    const content = (await readFile(filePath, "utf-8")) as string;
    const lines = content.split("\n").slice(0, 15); // Check first 15 lines for header

    // Find header fields
    const providesMatch = lines.find((l: string) => l.startsWith("-- Provides:"));
    const optionalMatch = lines.find((l: string) => l.startsWith("-- Optional:"));
    const rerunMatch = lines.find((l: string) => l.startsWith("-- Re-run safe:"));
    const requiresMatch = lines.find((l: string) => l.startsWith("-- Requires:"));

    // Provides, Optional, and Re-run safe are required
    if (!providesMatch || !optionalMatch || !rerunMatch) {
      return null;
    }

    const provides = providesMatch.replace("-- Provides:", "").trim();
    const optional = optionalMatch.includes("YES");
    const rerunSafe = rerunMatch.includes("YES");

    // Requires is optional, defaults to empty array
    let requires: string[] = [];
    if (requiresMatch) {
      const requiresStr = requiresMatch.replace("-- Requires:", "").trim();
      requires =
        requiresStr === "None"
          ? []
          : requiresStr.split(",").map((s: string) => s.trim());
    }

    return {
      file,
      provides,
      requires,
      optional,
      rerunSafe,
    };
  } catch {
    return null;
  }
}

/**
 * Execute a single migration file.
 * Applies the SQL file to the database via psql.
 *
 * @param file - Filename relative to schema directory (e.g., '000_core.sql')
 * @param options - Database connection options
 * @throws If file doesn't exist or SQL execution fails
 */
export async function executeMigration(
  file: string,
  options: SchemaOptions = {},
): Promise<void> {
  const databaseUrl = options.databaseUrl || process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable not set");
  }

  const filePath = join(schemaDir, file);

  // Check if file exists
  try {
    await readFile(filePath, "utf-8");
  } catch {
    throw new Error(`Migration file not found: ${file}`);
  }

  const stdout = options.stdout ?? "ignore";

  // Execute migration using helper function
  const result = await executePsqlFile(databaseUrl, filePath);

  if (result.hasError) {
    // Extract error details for display after listr2 finishes
    const errorDetails = extractErrorDetails(result.stderr, filePath);
    const error = new Error(`SQL migration failed in ${file}`);
    (error as any).__sqlErrorDetails = errorDetails || result.stderr;
    throw error;
  }

  // Only write output if explicitly requested (verbose mode)
  if (stdout === "inherit" && result.stdout.trim()) {
    process.stdout.write(result.stdout);
  }
}

/**
 * Check if the market schema exists in the database.
 *
 * @param databaseUrl - PostgreSQL connection URL (defaults to DATABASE_URL env var)
 * @returns true if market schema exists, false otherwise
 *
 * TODO: Make schema name configurable for future multi-schema support
 * (market schema for data, trading schema for execution ledger)
 */
export async function checkSchemaExists(
  databaseUrl?: string,
): Promise<boolean> {
  const url = databaseUrl || process.env.DATABASE_URL;

  if (!url) {
    throw new Error(
      "DATABASE_URL not provided and DATABASE_URL env var not set",
    );
  }

  try {
    const result = await execa("psql", [
      url,
      "-t",
      "-c",
      "SELECT EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name = 'market');",
    ], {
      reject: false,
      stdio: "pipe",
    });

    const output = result.stdout.trim();
    return output === "t";
  } catch {
    return false;
  }
}

/**
 * Drops the entire market schema and all its data.
 * This is a destructive operation and cannot be undone.
 * Uses DROP SCHEMA IF EXISTS to safely handle missing schemas.
 *
 * TODO: Make schema name configurable for future multi-schema support
 * (market schema for data, trading schema for execution ledger)
 */
export async function dropSchema(options: SchemaOptions = {}): Promise<void> {
  const databaseUrl = options.databaseUrl || process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable not set");
  }

  const stdout = options.stdout ?? "ignore";

  // Execute drop schema using helper function
  // Uses IF EXISTS to safely handle cases where schema doesn't exist
  // TODO: Use configurable schema name instead of hardcoded "market"
  const result = await executePsqlCommand(
    databaseUrl,
    "SET client_min_messages = WARNING; DROP SCHEMA IF EXISTS market CASCADE;",
  );

  if (result.hasError) {
    // Extract error details for display after listr2 finishes
    const errorDetails = extractErrorDetails(result.stderr);
    const error = new Error("DROP SCHEMA failed");
    (error as any).__sqlErrorDetails = errorDetails || result.stderr;
    throw error;
  }

  // Only write output if explicitly requested (verbose mode)
  if (stdout === "inherit" && result.stdout.trim()) {
    process.stdout.write(result.stdout);
  }
}
