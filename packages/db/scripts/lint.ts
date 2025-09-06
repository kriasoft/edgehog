#!/usr/bin/env bun
// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync } from "fs";
import { join } from "path";

interface LintError {
  file: string;
  line: number;
  message: string;
}

const errors: LintError[] = [];
const schemaDir = join(import.meta.dir, "../schema");
const sqlFiles = readdirSync(schemaDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

for (const file of sqlFiles) {
  const content = readFileSync(join(schemaDir, file), "utf-8");
  const lines = content.split("\n");
  const prefix = file.slice(0, 3);

  // Check 1: Valid 3-digit prefix
  if (!/^\d{3}/.test(file)) {
    errors.push({
      file,
      line: 0,
      message: "Invalid prefix (must be 3 digits, e.g., 240_file.sql)",
    });
    continue;
  }

  // Check 2: Provides header exists
  const providesLine = lines.find((l) => l.startsWith("-- Provides:"));
  if (!providesLine) {
    errors.push({
      file,
      line: 0,
      message:
        "Missing Provides header (must be: -- Provides: <what this creates>)",
    });
  }

  // Check 3: Requires header exists (optional)
  const requiresLine = lines.find((l) => l.startsWith("-- Requires:"));

  // Check 4: Optional field format (YES or NO only)
  const optionalLine = lines.find((l) => l.startsWith("-- Optional:"));
  if (!optionalLine) {
    errors.push({
      file,
      line: 0,
      message:
        "Missing Optional header (must be: -- Optional: YES or -- Optional: NO)",
    });
  } else if (!/^-- Optional: (YES|NO)$/.test(optionalLine)) {
    const lineNum = lines.indexOf(optionalLine) + 1;
    errors.push({
      file,
      line: lineNum,
      message: `Optional must be exactly "YES" or "NO", got: ${optionalLine}`,
    });
  }

  // Check 5: Re-run safe field format (YES or NO only)
  const rerunSafeLine = lines.find((l) => l.startsWith("-- Re-run safe:"));
  if (!rerunSafeLine) {
    errors.push({
      file,
      line: 0,
      message:
        "Missing Re-run safe header (must be: -- Re-run safe: YES or -- Re-run safe: NO)",
    });
  } else if (!/^-- Re-run safe: (YES|NO)$/.test(rerunSafeLine)) {
    const lineNum = lines.indexOf(rerunSafeLine) + 1;
    errors.push({
      file,
      line: lineNum,
      message: `Re-run safe must be exactly "YES" or "NO", got: ${rerunSafeLine}`,
    });
  }

  // Check 6: Requires only references earlier files (if present)
  if (requiresLine && requiresLine !== "-- Requires: None") {
    const requiresStr = requiresLine.replace(/^-- Requires: /, "");
    const requires = requiresStr
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (const req of requires) {
      const reqPrefix = req.slice(0, 3);
      if (!/^\d{3}/.test(reqPrefix)) {
        errors.push({
          file,
          line: lines.indexOf(requiresLine) + 1,
          message: `Invalid dependency reference: ${req} (must start with 3-digit prefix)`,
        });
      } else if (reqPrefix > prefix) {
        errors.push({
          file,
          line: lines.indexOf(requiresLine) + 1,
          message: `Forward dependency detected: ${req} (prefix ${reqPrefix} > ${prefix}). Dependencies must reference earlier (lower-numbered) files.`,
        });
      }
    }
  }
}

// Report results
if (errors.length > 0) {
  console.error(
    `\n❌ Schema header lint failed (${errors.length} error${errors.length !== 1 ? "s" : ""}):\n`,
  );
  for (const err of errors) {
    console.error(`  ${err.file}:${err.line} - ${err.message}`);
  }
  console.error("");
  process.exit(1);
} else {
  console.log(`✓ Schema headers valid (${sqlFiles.length} files checked)\n`);
}
