// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * EdgeHog CLI Module
 * Uses Commander for command parsing with lazy-loaded commands for fast startup
 *
 * Error handling strategy:
 * - Commands throw errors with proper context
 * - Action wrappers catch and log errors consistently
 * - exit() is only called from this central location
 */

import { Command } from "commander";
import { log } from "@clack/prompts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Read version from package.json
const packageJsonPath = join(import.meta.dir, "package.json");
const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
const version = packageJson.version;

/**
 * Wraps an async action to handle errors consistently
 * Catches errors, logs them with log.error(), and exits with code 1
 */
function withErrorHandler(
  action: (options?: any) => Promise<void>,
  commandName: string,
): (options?: any) => Promise<void> {
  return async (options?: any) => {
    try {
      await action(options);
    } catch (error) {
      const err = error as any;

      // Print SQL error details if attached
      if (err?.__sqlErrorDetails) {
        console.error("\n" + err.__sqlErrorDetails);
      }

      const errorMsg = err instanceof Error ? err.message : String(error);
      log.error(`${commandName} failed: ${errorMsg}`);
      process.exit(1);
    }
  };
}

export async function cli() {
  const program = new Command();

  program
    .name("edgehog")
    .description("EdgeHog: Open-source algo trading SDK for TypeScript & Bun")
    .version(version, "-v, --version");

  // Default command: launch TUI dashboard
  program.action(async () => {
    const { dashboard } = await import("./commands/dashboard.js");
    await dashboard();
  });

  // start command
  program
    .command("start")
    .description("Start EdgeHog daemon")
    .action(async () => {
      const { start } = await import("./commands/start.js");
      await start();
    });

  // stop command
  program
    .command("stop")
    .description("Stop EdgeHog daemon")
    .action(async () => {
      const { stop } = await import("./commands/stop.js");
      await stop();
    });

  // app command
  program
    .command("app")
    .description("Launch EdgeHog web dashboard")
    .action(async () => {
      console.log("Opening EdgeHog web dashboard...");
      await Bun.$`open https://edgehog.app`;
    });

  // db subcommands
  const dbCommand = program.command("db").description("Database operations");

  dbCommand
    .command("create")
    .description("Create database schema from migrations")
    .option(
      "--database-url <url>",
      "Database URL (defaults to DATABASE_URL env var)",
    )
    .option("-v, --verbose", "Show detailed output")
    .addHelpText(
      "after",
      "\nExamples:\n" +
        "  edgehog db create\n" +
        "  edgehog db create --database-url postgresql://localhost/edgehog\n" +
        "  edgehog db create --verbose",
    )
    .action(
      withErrorHandler(async (options) => {
        const { create } = await import("./commands/db/create.js");
        await create(options);
      }, "Create database"),
    );

  dbCommand
    .command("migrate")
    .description("Run database migrations on existing schema")
    .option(
      "--database-url <url>",
      "Database URL (defaults to DATABASE_URL env var)",
    )
    .option("-v, --verbose", "Show detailed output")
    .addHelpText(
      "after",
      "\nExamples:\n" +
        "  edgehog db migrate\n" +
        "  edgehog db migrate --database-url postgresql://localhost/edgehog\n" +
        "  edgehog db migrate --verbose",
    )
    .action(
      withErrorHandler(async (options) => {
        const { migrate } = await import("./commands/db/migrate.js");
        await migrate(options);
      }, "Migrate database"),
    );

  dbCommand
    .command("reset")
    .description("Drop and recreate database schema (destructive)")
    .option(
      "--database-url <url>",
      "Database URL (defaults to DATABASE_URL env var)",
    )
    .option("-f, --force", "Skip confirmation prompt")
    .option("-v, --verbose", "Show detailed output")
    .addHelpText(
      "after",
      "\nExamples:\n" +
        "  edgehog db reset          # Prompts for confirmation\n" +
        "  edgehog db reset --force  # Skip confirmation\n" +
        "  edgehog db reset -fv      # Force + verbose",
    )
    .action(
      withErrorHandler(async (options) => {
        const { reset } = await import("./commands/db/reset.js");
        await reset(options);
      }, "Reset database"),
    );

  await program.parseAsync();
}

// Re-export for barrel imports
export * from "./commands/index.js";
