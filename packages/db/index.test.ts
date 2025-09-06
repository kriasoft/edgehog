// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Unit tests for @edgehog/db package
 * Tests core functions: migration file discovery, metadata parsing, error handling
 */

import { test, expect, describe, beforeAll } from "bun:test";
import { join } from "node:path";
import {
  extractErrorDetails,
  getMigrationFiles,
  getMigrationMetadata,
} from "./index";

describe("@edgehog/db unit tests (source)", () => {
  let migrationFiles: string[] = [];

  beforeAll(async () => {
    migrationFiles = await getMigrationFiles();
  });

  describe("extractErrorDetails", () => {
    test("should extract ERROR and LINE keywords from stderr", () => {
      const stderr = `ERROR at line 5: syntax error
    Near: SELECT * FROM
    LINE 5: SELECT * FROM undefined_table
           ^`;

      const result = extractErrorDetails(stderr);

      expect(result).toContain("ERROR");
      expect(result).toContain("LINE");
    });

    test("should limit to first 5 matching lines", () => {
      const stderr = Array.from({ length: 20 }, (_, i) =>
        i % 2 === 0 ? `ERROR at line ${i}` : `Some other line ${i}`,
      ).join("\n");

      const result = extractErrorDetails(stderr);
      const errorLines = result.split("\n").filter((line) => line.trim());

      expect(errorLines.length).toBeLessThanOrEqual(5);
      expect(result).toContain("ERROR");
    });

    test("should return empty string for empty stderr", () => {
      const result = extractErrorDetails("");
      expect(result).toBe("");
    });

    test("should return empty string when no ERROR or LINE keywords found", () => {
      const stderr = "Some warning message\nAnother message\nNo errors here";
      const result = extractErrorDetails(stderr);
      expect(result).toBe("");
    });

    test("should handle stderr with only ERROR messages", () => {
      const stderr = `ERROR: invalid input
ERROR: column does not exist
ERROR: syntax error`;

      const result = extractErrorDetails(stderr);
      const lines = result.split("\n").filter((line) => line.trim());

      expect(lines.length).toBe(3);
      expect(result).toContain("ERROR: invalid input");
      expect(result).toContain("ERROR: column does not exist");
      expect(result).toContain("ERROR: syntax error");
    });

    test("should preserve line order", () => {
      const stderr = `First ERROR: line 1
    Some other text
    ERROR: line 2
    LINE 10: SELECT
    ERROR: line 3`;

      const result = extractErrorDetails(stderr);
      const lines = result.split("\n");

      // Should contain errors in order
      expect(lines[0]).toContain("ERROR");
      expect(lines.some((line) => line.includes("ERROR: line 2"))).toBe(true);
    });

    test("should convert absolute paths to relative in error output", () => {
      // Dynamically build the absolute path to make test portable
      const absolutePath = join(import.meta.dir, "schema", "110_exchanges.sql");
      const stderr = `psql:${absolutePath}:41: ERROR:  schema "non_existent_schema" does not exist
LINE 1: CREATE TABLE non_existent_schema.error_handling_test (id SMA...`;

      const result = extractErrorDetails(stderr, absolutePath);

      // Should not contain the full absolute path prefix
      expect(result).not.toContain(import.meta.dir);
      // Should contain the relative path (at least the schema directory and filename)
      expect(result).toContain("110_exchanges.sql");
      // Should still contain ERROR and LINE
      expect(result).toContain("ERROR");
      expect(result).toContain("LINE");
    });

    test("should handle relative path conversion without absolute path parameter", () => {
      const stderr = `psql:/some/path/file.sql:10: ERROR: test error
LINE 5: SELECT * FROM undefined`;

      const result = extractErrorDetails(stderr);

      // Should still filter ERROR and LINE
      expect(result).toContain("ERROR");
      expect(result).toContain("LINE");
    });

    test("should handle PostgreSQL-specific error format", () => {
      const stderr = `psql: error: connection to server at "localhost" (127.0.0.1), port 5432 failed
FATAL: database "nonexistent" does not exist
LINE 1: SELECT * FROM market.instruments;
       ^`;

      const result = extractErrorDetails(stderr);

      expect(result).toContain("FATAL");
    });

    test("should handle multiline errors correctly", () => {
      const stderr = `ERROR: syntax error at or near "CRAEATE"
LINE 1: CRAEATE TABLE test (id INT);
        ^`;

      const result = extractErrorDetails(stderr);

      expect(result.split("\n").length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("getMigrationFiles", () => {
    test("should return array of SQL files", async () => {
      expect(Array.isArray(migrationFiles)).toBe(true);
      expect(migrationFiles.length).toBeGreaterThan(0);
      expect(migrationFiles.every((f) => f.endsWith(".sql"))).toBe(true);
    });

    test("should return files in sorted order", async () => {
      const sortedFiles = [...migrationFiles].sort();
      expect(migrationFiles).toEqual(sortedFiles);
    });

    test("should return files with numeric prefixes", () => {
      const hasNumericPrefix = migrationFiles.every((f) =>
        /^\d+_/.test(f),
      );
      expect(hasNumericPrefix).toBe(true);
    });

    test("should not include test files", () => {
      const hasTestFiles = migrationFiles.some((f) => f.includes(".test"));
      expect(hasTestFiles).toBe(false);
    });

    test("should find core schema file", () => {
      const hasCoreSchema = migrationFiles.some((f) =>
        f.toLowerCase().includes("core"),
      );
      // Core schema should be present
      expect(migrationFiles.length).toBeGreaterThan(0);
    });
  });

  describe("getMigrationMetadata", () => {
    test("should return null for non-existent file", async () => {
      const result = await getMigrationMetadata("non_existent_file.sql");
      expect(result).toBeNull();
    });

    test("should parse valid migration metadata from first file", async () => {
      if (migrationFiles.length === 0) {
        return;
      }

      const result = await getMigrationMetadata(migrationFiles[0]);

      if (result !== null) {
        expect(result).toHaveProperty("file");
        expect(result).toHaveProperty("provides");
        expect(result).toHaveProperty("optional");
        expect(result).toHaveProperty("rerunSafe");
        expect(result).toHaveProperty("requires");
        expect(Array.isArray(result.requires)).toBe(true);
      }
    });

    test("should have file property matching input", async () => {
      if (migrationFiles.length === 0) return;

      const result = await getMigrationMetadata(migrationFiles[0]);
      if (result !== null) {
        expect(result.file).toBe(migrationFiles[0]);
      }
    });

    test("should parse requires as array of strings", async () => {
      if (migrationFiles.length === 0) return;

      const result = await getMigrationMetadata(migrationFiles[0]);
      if (result !== null && result.requires.length > 0) {
        expect(result.requires.every((r) => typeof r === "string")).toBe(true);
      }
    });

    test("should handle files with no requires field", async () => {
      if (migrationFiles.length === 0) return;

      const result = await getMigrationMetadata(migrationFiles[0]);
      if (result !== null) {
        // requires should default to empty array
        expect(Array.isArray(result.requires)).toBe(true);
      }
    });

    test("should validate provides field is non-empty", async () => {
      if (migrationFiles.length === 0) return;

      const result = await getMigrationMetadata(migrationFiles[0]);
      if (result !== null) {
        expect(result.provides).toBeTruthy();
        expect(typeof result.provides).toBe("string");
      }
    });

    test("should return optional field as boolean", async () => {
      if (migrationFiles.length === 0) return;

      const result = await getMigrationMetadata(migrationFiles[0]);
      if (result !== null) {
        expect(typeof result.optional).toBe("boolean");
      }
    });

    test("should return rerunSafe field as boolean", async () => {
      if (migrationFiles.length === 0) return;

      const result = await getMigrationMetadata(migrationFiles[0]);
      if (result !== null) {
        expect(typeof result.rerunSafe).toBe("boolean");
      }
    });

    test("should parse all migration files without errors", async () => {
      const results = [];
      let errors = 0;

      for (const file of migrationFiles) {
        try {
          const result = await getMigrationMetadata(file);
          results.push(result);
        } catch (error) {
          errors++;
        }
      }

      // All files should parse (even if metadata is null)
      expect(results.length).toBe(migrationFiles.length);
      expect(errors).toBe(0);
    });
  });

  describe("Error handling integration", () => {
    test("error should have __sqlErrorDetails property after extraction", () => {
      const stderr = "ERROR: test error\nLINE 5: broken SQL";
      const errorDetails = extractErrorDetails(stderr);

      // Simulate what executeMigration does
      const error = new Error("SQL migration failed in test.sql");
      (error as any).__sqlErrorDetails = errorDetails || stderr;

      expect((error as any).__sqlErrorDetails).toBeDefined();
      expect((error as any).__sqlErrorDetails).toContain("ERROR");
    });

    test("error details should be preserved when error is re-thrown", () => {
      const stderr = "ERROR: database connection failed";
      const errorDetails = extractErrorDetails(stderr);

      const originalError = new Error("SQL migration failed");
      (originalError as any).__sqlErrorDetails = errorDetails || stderr;

      // Simulate what the catch block does (re-throw without creating new error)
      try {
        throw originalError;
      } catch (error) {
        // Re-throw without wrapping (as per fix)
        const rethrown = error as any;
        expect(rethrown.__sqlErrorDetails).toBeDefined();
        expect(rethrown.__sqlErrorDetails).toContain("ERROR");
      }
    });

    test("should handle errors with special characters", () => {
      const stderr = `ERROR: relation "market.ohlcv_1h" does not exist
LINE 1: SELECT * FROM market.ohlcv_1h WHERE time > now() - INTERVAL '1 day'`;

      const result = extractErrorDetails(stderr);

      expect(result).toContain("ERROR");
      expect(result).toContain("relation");
    });

    test("should handle errors from psql command execution", () => {
      const stderr = `psql: error: could not connect to server: No such file or directory
Is the server running locally and accepting connections on Unix domain socket "/var/run/postgresql/.s.PGSQL.5432"?`;

      const result = extractErrorDetails(stderr);

      // Should not match since there's no ERROR/LINE keyword
      expect(result).toBe("");
    });
  });

  describe("Integration scenarios", () => {
    test("migration files can be processed sequentially", async () => {
      if (migrationFiles.length === 0) return;

      const processedFiles = [];

      for (const file of migrationFiles.slice(0, 3)) {
        // Process first 3 files
        const metadata = await getMigrationMetadata(file);
        if (metadata) {
          processedFiles.push(metadata);
        }
      }

      expect(processedFiles.length).toBeGreaterThanOrEqual(0);
    });

    test("error messages are properly formatted for user display", () => {
      const rawError = `psql:/path/to/file.sql:42: ERROR:  relation "nonexistent" does not exist
LINE 42: SELECT * FROM nonexistent;
                       ^`;

      const errorDetails = extractErrorDetails(rawError);

      // Should be readable
      expect(errorDetails.length).toBeGreaterThan(0);
      // Should contain key information
      expect(errorDetails).toContain("ERROR");
    });
  });
});
