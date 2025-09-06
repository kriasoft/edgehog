#!/usr/bin/env bun
/**
 * Pre-publish script for EdgeHog
 * Prepares the root package.json for npm publication by cleaning development-only config
 *
 * This script is automatically called by `npm publish` via the prepublishOnly hook.
 * It temporarily replaces package.json with a clean version, allowing npm publish to proceed.
 *
 * Usage:
 *   bun scripts/pre-publish.ts
 *
 * This script:
 * 1. Reads the root package.json
 * 2. Backs up the original to package.json.bak
 * 3. Creates a clean version (removes dev-only fields and configs)
 * 4. Converts workspace:* dependencies to actual versions (from bun.lock)
 * 5. Writes the clean version to package.json (replacing the original)
 * 6. Logs instructions to restore via postpublish hook
 *
 * Notes:
 * - The original is restored automatically if you add a postpublish script
 * - Or run: mv package.json.bak package.json to restore manually
 *
 * SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

interface PackageJson {
  name: string;
  version: string;
  [key: string]: any;
}

/** Fields to exclude from the published package */
const DEV_ONLY_FIELDS: string[] = [
  "workspaces", // Monorepo configuration
  "devDependencies", // Development dependencies
  "prettier", // Code formatting config
  "scripts", // Dev scripts (will add publish-specific one)
];

/** Scripts to preserve in the published package */
const KEEP_SCRIPTS: string[] = [
  // Scripts to keep in published package
  // Usually none for CLI packages, but could include "test" if needed
];

async function getPackageVersions(): Promise<Record<string, string>> {
  const rootDir = join(import.meta.dir, "..");
  const bunLockPath = join(rootDir, "bun.lock");

  // Try to parse bun.lock to get workspace package versions
  try {
    const lockContent = readFileSync(bunLockPath, "utf-8");
    const versions: Record<string, string> = {};

    // Parse bun.lock format: package name patterns like "@edgehog/db@workspace:"
    const lines = lockContent.split("\n");
    for (const line of lines) {
      // Look for patterns like "@edgehog/package@workspace:"
      const match = line.match(/"(@edgehog\/[\w-]+)@workspace:.*"/);
      if (match) {
        const packageName = match[1];
        // Try to extract version from nearby lines
        const versionMatch = lockContent.match(
          new RegExp(`"${packageName}@([\\d.]+)"`, "g"),
        );
        if (versionMatch) {
          versions[packageName] = versionMatch[1];
        }
      }
    }

    return versions;
  } catch (err) {
    console.warn("⚠️ Could not parse bun.lock, using fallback version");
    return {};
  }
}

async function prePublish() {
  const rootDir = join(import.meta.dir, "..");
  const packageJsonPath = join(rootDir, "package.json");

  console.log("📦 EdgeHog Pre-publish Script");
  console.log("================================\n");

  // Read root package.json
  console.log(`Reading ${packageJsonPath}...`);
  const packageJsonContent = readFileSync(packageJsonPath, "utf-8");
  const packageJson: PackageJson = JSON.parse(packageJsonContent);

  // Get workspace package versions
  const versions = await getPackageVersions();

  console.log(`Current package.json:`);
  console.log(`  Name: ${packageJson.name}`);
  console.log(`  Version: ${packageJson.version}`);
  console.log(`  Private: ${packageJson.private || false}`);
  console.log(`  Workspaces: ${packageJson.workspaces?.length || 0}`);
  console.log(
    `  DevDependencies: ${Object.keys(packageJson.devDependencies || {}).length}`,
  );
  console.log();

  // Create clean package for publishing
  const publishPackage: PackageJson = {
    name: packageJson.name,
    version: packageJson.version,
    description: packageJson.description,
    license: packageJson.license,
    author: packageJson.author,
    homepage: packageJson.homepage,
    repository: packageJson.repository,
    bugs: packageJson.bugs,
    engines: packageJson.engines,
    type: packageJson.type,
    types: packageJson.types,
    exports: packageJson.exports,
    bin: packageJson.bin,
    main: packageJson.main,
    sideEffects: packageJson.sideEffects ?? false,
    keywords: packageJson.keywords,
    publishConfig: {
      access: "public",
      ...packageJson.publishConfig,
    },
  };

  // Add production dependencies with workspace:* resolved to actual versions
  if (
    packageJson.dependencies &&
    Object.keys(packageJson.dependencies).length > 0
  ) {
    publishPackage.dependencies = {};
    for (const [name, version] of Object.entries(packageJson.dependencies)) {
      if (typeof version === "string" && version.startsWith("workspace:")) {
        // Replace workspace:* with actual version from lockfile
        const resolvedVersion = versions[name] || "^0.0.1";
        publishPackage.dependencies[name] = resolvedVersion;
      } else {
        publishPackage.dependencies[name] = version;
      }
    }
  }

  // Only add scripts if there are publish-specific ones
  if (packageJson.scripts) {
    const publishScripts: Record<string, string> = {};
    for (const script of KEEP_SCRIPTS) {
      if (packageJson.scripts[script]) {
        publishScripts[script] = packageJson.scripts[script];
      }
    }
    if (Object.keys(publishScripts).length > 0) {
      publishPackage.scripts = publishScripts;
    }
  }

  // Remove dev-only fields
  for (const field of DEV_ONLY_FIELDS) {
    if (publishPackage[field]) {
      delete publishPackage[field];
    }
  }

  // Log what's being removed
  console.log("🧹 Cleaning up for publication:");
  console.log(`  ✓ Removed workspaces configuration`);
  console.log(
    `  ✓ Removed ${Object.keys(packageJson.devDependencies || {}).length} dev dependencies`,
  );
  console.log(`  ✓ Removed prettier configuration`);
  console.log(`  ✓ Removed development scripts`);
  console.log();

  // Log what's being kept
  console.log("✅ Keeping for publication:");
  console.log(`  ✓ Name: ${publishPackage.name}`);
  console.log(`  ✓ Version: ${publishPackage.version}`);
  console.log(`  ✓ Type: ${publishPackage.type}`);
  console.log(`  ✓ Exports: ${publishPackage.exports ? "configured" : "none"}`);
  console.log(`  ✓ Bin: ${publishPackage.bin ? "configured" : "none"}`);
  console.log(
    `  ✓ Dependencies: ${Object.keys(publishPackage.dependencies || {}).length}`,
  );

  // Log resolved dependencies
  if (Object.keys(publishPackage.dependencies || {}).length > 0) {
    console.log(`\n📦 Resolved dependencies (workspace:* → versions):`);
    for (const [name, version] of Object.entries(
      publishPackage.dependencies || {},
    )) {
      console.log(`  ✓ ${name}: ${version}`);
    }
  }
  console.log();

  // Prepare the clean package.json content
  const publishPackageJson = JSON.stringify(publishPackage, null, 2);
  const backupPath = join(rootDir, "package.json.bak");

  try {
    // Backup the original package.json
    writeFileSync(backupPath, packageJsonContent);
    console.log(`📦 Backed up original package.json to ${backupPath}`);

    // Write the cleaned version to package.json
    writeFileSync(packageJsonPath, publishPackageJson);
    console.log(`✨ Replaced package.json with clean version for publishing`);
    console.log();
    console.log("🔄 Restore options after publishing:");
    console.log("  1. Automatic: Add postpublish hook to restore (see below)");
    console.log("  2. Manual: Run 'mv package.json.bak package.json'");
    console.log();
    console.log("📝 Add this to your root package.json 'scripts' section:");
    console.log('  "postpublish": "mv package.json.bak package.json || true"');
    console.log();
    console.log("✅ Pre-publish script completed successfully!");
  } catch (err) {
    console.error("❌ Failed to prepare package.json for publishing:");
    console.error(err);
    // Try to clean up backup if it was created
    try {
      const { existsSync, unlinkSync } = await import("fs");
      if (existsSync(backupPath)) unlinkSync(backupPath);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

prePublish().catch((err) => {
  console.error("❌ Pre-publish script failed:");
  console.error(err);
  process.exit(1);
});
