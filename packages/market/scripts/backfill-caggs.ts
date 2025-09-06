// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Backfill Continuous Aggregates
 *
 * Populates continuous aggregate materialized views (5m, 15m, 1h, 4h, 1d)
 * from historical ohlcv_1m data in manageable chunks.
 *
 * Usage:
 *   bun --env-file=../../.env run scripts/backfill-caggs.ts [options]
 *
 * Options:
 *   --start <date>       Start date (ISO 8601), default: earliest data in ohlcv_1m
 *   --end <date>         End date (ISO 8601), default: 7 days ago (recent data already bootstrapped)
 *   --chunk-days <n>     Process N days per chunk, default: 30
 *   --timeframes <list>  Comma-separated list of timeframes, default: 5m,15m,1h,4h,1d
 *   --dry-run            Show what would be done without making changes
 *
 * Examples:
 *   # Backfill all historical data in 30-day chunks
 *   bun run scripts/backfill-caggs.ts
 *
 *   # Backfill specific date range
 *   bun run scripts/backfill-caggs.ts --start 2024-01-01 --end 2024-12-31
 *
 *   # Backfill only 1h and 1d timeframes
 *   bun run scripts/backfill-caggs.ts --timeframes 1h,1d
 *
 *   # Dry run to see plan
 *   bun run scripts/backfill-caggs.ts --dry-run
 *
 * Performance:
 *   - 30-day chunks balance memory usage vs. number of refresh calls
 *   - Smaller chunks (7-14 days) if running on memory-constrained systems
 *   - Larger chunks (90+ days) if you have ample RAM and want faster completion
 */

import { sql } from "bun";
import { parseArgs } from "node:util";

// ============================================================================
// Configuration
// ============================================================================

const TIMEFRAMES = ["5m", "15m", "1h", "4h", "1d"] as const;
type Timeframe = (typeof TIMEFRAMES)[number];

interface BackfillConfig {
  start: Date | null; // null = earliest data in ohlcv_1m
  end: Date | null; // null = 7 days ago (bootstrap covers last 7 days)
  chunkDays: number;
  timeframes: Timeframe[];
  dryRun: boolean;
}

// ============================================================================
// Parse CLI Arguments
// ============================================================================

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    start: { type: "string" },
    end: { type: "string" },
    "chunk-days": { type: "string", default: "30" },
    timeframes: { type: "string", default: TIMEFRAMES.join(",") },
    "dry-run": { type: "boolean", default: false },
  },
  strict: true,
});

const config: BackfillConfig = {
  start: values.start ? new Date(values.start) : null,
  end: values.end ? new Date(values.end) : null,
  chunkDays: parseInt(values["chunk-days"] ?? "30", 10),
  timeframes: (values.timeframes ?? "")
    .split(",")
    .filter((tf) => TIMEFRAMES.includes(tf as Timeframe)) as Timeframe[],
  dryRun: values["dry-run"] ?? false,
};

// ============================================================================
// Validation
// ============================================================================

if (config.chunkDays < 1 || config.chunkDays > 365) {
  console.error("❌ --chunk-days must be between 1 and 365");
  process.exit(1);
}

if (config.timeframes.length === 0) {
  console.error("❌ --timeframes must include at least one valid timeframe");
  console.error(`   Valid: ${TIMEFRAMES.join(", ")}`);
  process.exit(1);
}

if (config.start && config.end && config.start >= config.end) {
  console.error("❌ --start must be before --end");
  process.exit(1);
}

// ============================================================================
// Determine Date Range
// ============================================================================

// Get min/max time from ohlcv_1m table
const [{ min_time, max_time }] = await sql<
  Array<{ min_time: Date | null; max_time: Date | null }>
>`
  SELECT
    MIN(time) AS min_time,
    MAX(time) AS max_time
  FROM market.ohlcv_1m
`;

if (!min_time || !max_time) {
  console.log("ℹ️  No data in ohlcv_1m table. Nothing to backfill.");
  process.exit(0);
}

// Default start: earliest data in ohlcv_1m
const startDate = config.start ?? min_time;

// Default end: 7 days ago (bootstrap migration already covered last 7 days)
const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
const endDate =
  config.end ?? (max_time < sevenDaysAgo ? max_time : sevenDaysAgo);

if (startDate >= endDate) {
  console.log(
    "ℹ️  No historical data to backfill (bootstrap already covered recent data)",
  );
  process.exit(0);
}

// ============================================================================
// Generate Chunks
// ============================================================================

interface Chunk {
  start: Date;
  end: Date;
}

const chunks: Chunk[] = [];
let chunkStart = new Date(startDate);

while (chunkStart < endDate) {
  const chunkEnd = new Date(chunkStart);
  chunkEnd.setDate(chunkEnd.getDate() + config.chunkDays);

  // Cap final chunk at endDate
  if (chunkEnd > endDate) {
    chunkEnd.setTime(endDate.getTime());
  }

  chunks.push({ start: new Date(chunkStart), end: new Date(chunkEnd) });
  chunkStart = chunkEnd;
}

// ============================================================================
// Display Plan
// ============================================================================

console.log("\n📊 Continuous Aggregate Backfill Plan");
console.log("━".repeat(60));
console.log(`Timeframes:   ${config.timeframes.join(", ")}`);
console.log(
  `Date range:   ${startDate.toISOString()} → ${endDate.toISOString()}`,
);
console.log(`Chunk size:   ${config.chunkDays} days`);
console.log(`Total chunks: ${chunks.length}`);
console.log(
  `Mode:         ${config.dryRun ? "DRY RUN (no changes)" : "EXECUTE"}`,
);
console.log("━".repeat(60));

if (config.dryRun) {
  console.log("\n📅 Chunks:");
  chunks.forEach((chunk, i) => {
    const days = Math.ceil(
      (chunk.end.getTime() - chunk.start.getTime()) / (1000 * 60 * 60 * 24),
    );
    console.log(
      `  ${i + 1}. ${chunk.start.toISOString().split("T")[0]} → ${chunk.end.toISOString().split("T")[0]} (${days} days)`,
    );
  });
  console.log("\n✓ Dry run complete. Re-run without --dry-run to execute.\n");
  process.exit(0);
}

// ============================================================================
// Execute Backfill
// ============================================================================

console.log("\n⏳ Starting backfill...\n");

const startTime = Date.now();
let totalRefreshes = 0;

for (let i = 0; i < chunks.length; i++) {
  const chunk = chunks[i];
  const progress = `[${i + 1}/${chunks.length}]`;

  console.log(
    `${progress} Processing ${chunk.start.toISOString().split("T")[0]} → ${chunk.end.toISOString().split("T")[0]}`,
  );

  for (const timeframe of config.timeframes) {
    const viewName = `market.ohlcv_${timeframe}`;

    try {
      // Execute refresh_continuous_aggregate
      await sql`
        CALL refresh_continuous_aggregate(
          ${viewName},
          ${chunk.start},
          ${chunk.end}
        )
      `;

      console.log(`  ✓ ${viewName}`);
      totalRefreshes++;
    } catch (error) {
      console.error(`  ❌ ${viewName} failed:`, error);
      // Continue with other timeframes even if one fails
    }
  }

  console.log(); // Blank line between chunks
}

// ============================================================================
// Summary
// ============================================================================

const elapsedSec = Math.round((Date.now() - startTime) / 1000);
const elapsedMin = Math.floor(elapsedSec / 60);
const remainingSec = elapsedSec % 60;

console.log("━".repeat(60));
console.log(`✅ Backfill complete!`);
console.log(`   Refreshed: ${totalRefreshes} continuous aggregates`);
console.log(
  `   Duration:  ${elapsedMin > 0 ? `${elapsedMin}m ` : ""}${remainingSec}s`,
);
console.log("━".repeat(60));
console.log();

process.exit(0);
