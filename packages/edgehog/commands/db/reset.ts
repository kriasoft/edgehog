// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Database reset command
 * Drops and recreates the database schema using listr2 for per-file progress tracking
 * Prompts for confirmation unless --force flag is provided
 *
 * Supports verbose mode via --verbose flag for detailed logging with timestamps
 */

import { confirm, log } from "@clack/prompts";
import {
  dropSchema,
  executeMigration,
  getMigrationFiles,
  getMigrationMetadata,
  validateDatabaseEnvironment,
  validateDependencies,
} from "@edgehog/db";
import { Listr, VerboseRenderer } from "listr2";

interface ResetOptions {
  databaseUrl?: string;
  force: boolean;
  verbose?: boolean;
}

export async function reset(options: ResetOptions): Promise<void> {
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

  // Only ask for confirmation if --force flag is not provided
  if (!options.force) {
    const confirmed = await confirm({
      message: "⚠ This will DROP all data in the database. Are you sure?",
      active: "Yes",
      inactive: "No",
    });

    if (!confirmed) {
      log.info("Database reset cancelled");
      process.exit(0);
    }
  }

  try {
    // Drop existing schema (safely handles missing schema via IF EXISTS)
    await dropSchema({
      databaseUrl,
      stdout: options.verbose ? "inherit" : "ignore",
      stderr: options.verbose ? "inherit" : "ignore",
    });

    // Get migration files and create listr2 tasks for recreation
    const migrationFiles = await getMigrationFiles();
    const startTime = Date.now();

    const listOptions = {
      concurrent: false,
      exitOnError: true,
    } as any;

    // Use verbose renderer when --verbose flag is set
    if (options.verbose) {
      listOptions.renderer = VerboseRenderer;
      listOptions.rendererOptions = {
        timestamp: true,
        logTitleChange: true,
      };
    }

    // Pre-compute titles with metadata to avoid re-renders during task execution
    const taskTitles = await Promise.all(
      migrationFiles.map(async (file) => {
        if (options.verbose) {
          const metadata = await getMigrationMetadata(file);
          if (metadata?.provides) {
            return `${file} (${metadata.provides})`;
          }
        }
        return file;
      }),
    );

    const tasks = new Listr(
      migrationFiles.map((file, index) => ({
        title: taskTitles[index],
        task: async () => {
          try {
            // Execute the migration
            await executeMigration(file, {
              databaseUrl,
              stdout: options.verbose ? "inherit" : "ignore",
              stderr: options.verbose ? "inherit" : "ignore",
            });

            // Note: listr2 automatically adds checkmarks on success
            // Don't manually update the title with ✓ or ✗
          } catch (error) {
            // Re-throw the original error to preserve __sqlErrorDetails
            throw error;
          }
        },
      })),
      listOptions,
    );

    // Run migrations with beautiful progress UI
    await tasks.run();

    // Calculate execution time
    const duration = Date.now() - startTime;
    const seconds = (duration / 1000).toFixed(2);

    log.success(`Database reset successfully (${seconds}s)`);
  } catch (error) {
    // Re-throw to let CLI error handler catch and log
    // (preserves __sqlErrorDetails for proper error display)
    throw error;
  }
}
