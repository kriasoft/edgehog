#!/usr/bin/env bun
// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Build script for @edgehog/db package
 * Compiles TypeScript to ESM and generates type definitions
 * Targets: Bun v1.3+, Node.js v22+
 */

import { $ } from "bun";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const packageDir = join(import.meta.dir, "..");
const distDir = join(packageDir, "dist");

try {
  // Clean previous build
  try {
    rmSync(distDir, { recursive: true, force: true });
  } catch {}

  console.log("📦 Building @edgehog/db package (ESM)...");

  // ESM build
  console.log("  📝 Compiling TypeScript to ESM...");
  await $`bun build ${join(packageDir, "index.ts")} ${join(packageDir, "diagnostics.ts")} --outdir=${distDir} --format=esm --target=node`;

  // Generate type definitions using TypeScript compiler
  console.log("  📝 Generating type definitions...");
  const tempTsconfig = {
    extends: "../../tsconfig.base.json",
    compilerOptions: {
      allowImportingTsExtensions: true,
      emitDeclarationOnly: true,
      declaration: true,
      declarationMap: true,
      sourceMap: false,
      outDir: "./dist",
      rootDir: "./",
      moduleDetection: "force",
      skipLibCheck: true,
      noEmit: false,
      target: "ES2024",
      lib: ["ES2024"]
    },
    include: [
      "index.ts",
      "diagnostics.ts"
    ],
    exclude: [
      "node_modules",
      "dist",
      "*.test.ts",
      "scripts"
    ]
  };

  // Write temp tsconfig
  writeFileSync(join(packageDir, "tsconfig.build.json"), JSON.stringify(tempTsconfig, null, 2));

  // Generate type definitions
  await $`bunx tsc --project ${join(packageDir, "tsconfig.build.json")}`;

  // Clean up temp tsconfig
  try {
    rmSync(join(packageDir, "tsconfig.build.json"));
  } catch {}

  console.log("\n✅ Build complete!");
  console.log(`📂 Output: ${distDir}`);
  console.log(`   - ESM:   index.js, diagnostics.js`);
  console.log(`   - Types: *.d.ts`);
  console.log(`\n🎯 Target: Bun v1.3+, Node.js v22+`);
  
  process.exit(0);
} catch (error) {
  console.error("❌ Build failed:", error);
  process.exit(1);
}
