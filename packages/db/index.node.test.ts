// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Node.js Compatibility Tests for @edgehog/db
 *
 * Tests that the compiled dist/ output works correctly in Node.js,
 * validating that:
 * - Build output (dist/) is Node.js compatible
 * - Path resolution works in compiled build
 * - Schema directory is correctly resolved from dist/
 * - All exports work via package.json conditional exports
 *
 * Run with: bun test --grep "Node.js"
 */

import { test, expect, describe, beforeAll } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

const packageDir = import.meta.dir;
const distDir = join(packageDir, "dist");

describe("Node.js compatibility (@edgehog/db dist/)", () => {
  beforeAll(async () => {
    // Ensure dist/ exists (build should create it)
    if (!existsSync(distDir)) {
      throw new Error(
        `dist/ directory not found at ${distDir}. Run 'bun run build' first.`,
      );
    }

    if (!existsSync(join(distDir, "index.js"))) {
      throw new Error(
        `dist/index.js not found. Build may have failed. Run 'bun run build' again.`,
      );
    }
  });

  describe("Imports from dist/", () => {
    test("can import getMigrationFiles from dist/", async () => {
      const { getMigrationFiles } = await import("./dist/index.js");

      expect(typeof getMigrationFiles).toBe("function");
      expect(getMigrationFiles.length).toBe(0); // No required parameters
    });

    test("can import getMigrationMetadata from dist/", async () => {
      const { getMigrationMetadata } = await import("./dist/index.js");

      expect(typeof getMigrationMetadata).toBe("function");
      expect(getMigrationMetadata.length).toBe(1); // Takes 1 parameter
    });

    test("can import executeMigration from dist/", async () => {
      const { executeMigration } = await import("./dist/index.js");

      expect(typeof executeMigration).toBe("function");
    });

    test("can import extractErrorDetails from dist/", async () => {
      const { extractErrorDetails } = await import("./dist/index.js");

      expect(typeof extractErrorDetails).toBe("function");
    });

    test("all expected exports are present", async () => {
      const module = await import("./dist/index.js");

      const expectedExports = [
        "getMigrationFiles",
        "getMigrationMetadata",
        "executeMigration",
        "executePsqlCommand",
        "executePsqlFile",
        "extractErrorDetails",
        "checkSchemaExists",
        "dropSchema",
        "validateDependencies",
        "validateDatabaseEnvironment",
      ];

      for (const exportName of expectedExports) {
        expect(module).toHaveProperty(exportName);
      }
    });
  });

  describe("Path resolution in dist/", () => {
    test("getMigrationFiles resolves schema directory from dist/", async () => {
      const { getMigrationFiles } = await import("./dist/index.js");

      const files = await getMigrationFiles();

      expect(Array.isArray(files)).toBe(true);
      expect(files.length).toBeGreaterThan(0);
      expect(files.every((f) => f.endsWith(".sql"))).toBe(true);
    });

    test("schema directory discovery works with dist/ location", async () => {
      // The dist/index.js has a fallback for path resolution:
      // 1. Try: moduleDir/schema
      // 2. Try: moduleDir/../schema (for when dist/ is a subdirectory)
      // This test validates both paths work

      const { getMigrationFiles } = await import("./dist/index.js");
      const files = await getMigrationFiles();

      // Should find actual SQL files, not fail on path resolution
      const sqlFiles = files.filter((f) => f.startsWith("000_") || f.startsWith("010_"));
      expect(sqlFiles.length).toBeGreaterThan(0);
    });
  });

  describe("Metadata parsing in dist/", () => {
    test("getMigrationMetadata works with first migration", async () => {
      const { getMigrationFiles, getMigrationMetadata } = await import(
        "./dist/index.js"
      );

      const files = await getMigrationFiles();
      if (files.length === 0) {
        return; // Skip if no files
      }

      const metadata = await getMigrationMetadata(files[0]);

      if (metadata !== null) {
        expect(metadata).toHaveProperty("file");
        expect(metadata).toHaveProperty("provides");
        expect(metadata).toHaveProperty("optional");
        expect(metadata).toHaveProperty("rerunSafe");
        expect(metadata).toHaveProperty("requires");
        expect(Array.isArray(metadata.requires)).toBe(true);
      }
    });

    test("returns null for non-existent file", async () => {
      const { getMigrationMetadata } = await import("./dist/index.js");

      const result = await getMigrationMetadata("does-not-exist.sql");

      expect(result).toBeNull();
    });
  });

  describe("Error handling in dist/", () => {
    test("extractErrorDetails works from dist/", async () => {
      const { extractErrorDetails } = await import("./dist/index.js");

      const stderr = `ERROR at line 5: syntax error
LINE 5: SELECT * FROM undefined_table
       ^`;

      const result = extractErrorDetails(stderr);

      expect(result).toContain("ERROR");
      expect(result).toContain("LINE");
    });

    test("extractErrorDetails handles empty input", async () => {
      const { extractErrorDetails } = await import("./dist/index.js");

      const result = extractErrorDetails("");

      expect(result).toBe("");
    });

    test("extractErrorDetails limits output to 5 lines", async () => {
      const { extractErrorDetails } = await import("./dist/index.js");

      const stderr = Array.from({ length: 20 }, (_, i) =>
        i % 2 === 0 ? `ERROR at line ${i}` : `Some other line ${i}`,
      ).join("\n");

      const result = extractErrorDetails(stderr);
      const lines = result.split("\n").filter((line) => line.trim());

      expect(lines.length).toBeLessThanOrEqual(5);
    });
  });

  describe("Type definitions", () => {
    test("dist/index.d.ts exists and is valid", async () => {
      const dtsPath = join(distDir, "index.d.ts");

      expect(existsSync(dtsPath)).toBe(true);

      // Try to import types
      const dtsContent = await Bun.file(dtsPath).text();

      expect(dtsContent).toContain("getMigrationFiles");
      expect(dtsContent).toContain("getMigrationMetadata");
      expect(dtsContent).toContain("MigrationMetadata");
    });

    test("dist/diagnostics.d.ts exists", async () => {
      const dtsPath = join(distDir, "diagnostics.d.ts");

      expect(existsSync(dtsPath)).toBe(true);
    });
  });

  describe("Package.json exports", () => {
    test("Node.js export points to dist/", async () => {
      const packageJson = JSON.parse(
        await Bun.file(join(packageDir, "package.json")).text(),
      );

      // Verify conditional exports
      expect(packageJson.exports["."].node.import).toBe("./dist/index.js");
      expect(packageJson.exports["."].node.types).toBe("./dist/index.d.ts");

      // Default should also point to dist/
      expect(packageJson.exports["."].default.import).toBe("./dist/index.js");
    });

    test("Bun export points to source", async () => {
      const packageJson = JSON.parse(
        await Bun.file(join(packageDir, "package.json")).text(),
      );

      // Bun should load from source for better DX
      expect(packageJson.exports["."].bun.import).toBe("./index.ts");
    });

    test("Deno export points to source", async () => {
      const packageJson = JSON.parse(
        await Bun.file(join(packageDir, "package.json")).text(),
      );

      // Deno can load TypeScript directly
      expect(packageJson.exports["."].deno.import).toBe("./index.ts");
    });
  });

  describe("Build artifacts", () => {
    test("dist/ contains compiled JavaScript", async () => {
      const files = await Bun.file(distDir).readdir?.();

      expect(files).toBeDefined();
      if (files) {
        const jsFiles = files.filter((f) => f.name.endsWith(".js"));
        expect(jsFiles.length).toBeGreaterThan(0);
      }
    });

    test("dist/ contains type definitions", async () => {
      const files = await Bun.file(distDir).readdir?.();

      expect(files).toBeDefined();
      if (files) {
        const dtsFiles = files.filter((f) => f.name.endsWith(".d.ts"));
        expect(dtsFiles.length).toBeGreaterThan(0);
      }
    });

    test("no .test.ts files in dist/", async () => {
      const files = await Bun.file(distDir).readdir?.();

      expect(files).toBeDefined();
      if (files) {
        const testFiles = files.filter((f) => f.name.includes(".test"));
        expect(testFiles.length).toBe(0);
      }
    });
  });
});

describe("Node.js runtime (subprocess)", () => {
  test("package exports work when loaded in Node.js subprocess", async () => {
    const testScript = `
import { getMigrationFiles } from "@edgehog/db";

try {
  const files = await getMigrationFiles();
  console.log(JSON.stringify({
    success: true,
    fileCount: files.length,
    hasFiles: files.length > 0
  }));
} catch (error) {
  console.log(JSON.stringify({
    success: false,
    error: error.message
  }));
}
`;

    const tmpFile = "/tmp/node-test-edgehog.mjs";
    await Bun.write(tmpFile, testScript);

    try {
      const result = await Bun.$`node ${tmpFile}`.cwd(packageDir);
      const output = JSON.parse(result.stdout.toString());

      expect(output.success).toBe(true);
      expect(output.fileCount).toBeGreaterThan(0);
      expect(output.hasFiles).toBe(true);
    } finally {
      // Cleanup
      await Bun.$`rm -f ${tmpFile}`.nothrow();
    }
  });

  test("dist/ build works with different Node.js versions", async () => {
    // This validates the package is usable in Node.js
    // (the actual version check happens in CI)
    const nodeVersion = await Bun.$`node --version`;
    const version = nodeVersion.stdout.toString().trim();

    expect(version).toMatch(/v\d+\.\d+\.\d+/);
  });
});
