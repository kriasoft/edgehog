# @edgehog/db — Package Specification

## Overview

Database schema and utilities for storing cryptocurrency market data (OHLCV, trades, order book) using PostgreSQL 17 + TimescaleDB.

## Public API

### SQL Interface (Direct Database Access)

For all clients (TypeScript, Python, CLI):

```sql
-- Canonical OHLCV ingestion (ADR-003)
SELECT market.ohlcv_1m_upsert(
  '2024-01-01 09:30:00+00'::timestamptz,   -- time
  123,                                     -- instrument_id
  100.0, 102.5, 99.5, 101.0, 5000.0,       -- open, high, low, close, volume
  'websocket',                             -- data_source_code
  1,                                       -- precedence (1=highest)
  42,                                      -- trades (optional)
  '{}'::jsonb                              -- metadata (optional)
);
```

**Note**: SQL interface does NOT enforce mutable window policy (application-layer concern).

### TypeScript API

#### Schema Management (CLI & Programmatic)

For creating and managing the database schema with per-file progress tracking:

```typescript
import {
  getMigrationFiles, // Get ordered list of migration filenames
  executeMigration, // Execute single migration file
  getMigrationMetadata, // Parse migration file header
  checkSchemaExists, // Check if market schema exists
  dropSchema, // Drop entire market schema
} from "@edgehog/db";

// Get list of migrations to apply
const files = await getMigrationFiles();
// Returns: ['000_core.sql', '110_exchanges.sql', '120_instruments.sql', ...]

// Check if schema already exists
const exists = await checkSchemaExists("postgres://localhost:5432/edgehog");

// Execute individual migration for listr2 progress tracking
await executeMigration("000_core.sql", {
  databaseUrl: "postgres://localhost:5432/edgehog",
  verbose: true,
});

// Get metadata (Provides, Optional, Re-run safe flags)
const meta = await getMigrationMetadata("000_core.sql");
// Returns: {
//   file: '000_core.sql',
//   provides: 'Core schema infrastructure...',
//   optional: false,
//   rerunSafe: true,
//   requires: []
// }

// Drop schema (destructive)
await dropSchema({ databaseUrl: "postgres://localhost:5432/edgehog" });
```

**CLI Usage with listr2:**

The `edgehog db create` and `edgehog db reset` commands use these APIs internally with listr2 for beautiful per-file progress tracking.

Example output:

```text
✔ 000_core.sql (Core schema infrastructure...)
✔ 110_exchanges.sql (Exchange registry)
✔ 120_instruments.sql (Trading instruments...)
⠙ 200_ohlcv.sql (OHLCV 1m hypertable...)
```

#### OHLCV Query API

```typescript
import { Database } from "bun:sql";

const db = new Database("postgres://localhost:5432/edgehog");

// Query OHLCV data
const candles = await db
  .query(
    `
  SELECT * FROM market.ohlcv_1m
  WHERE instrument_id = $1
    AND time >= $2
  ORDER BY time
`,
    [123, new Date("2024-01-01")],
  )
  .all();
```

See [@edgehog/market](../market/SPEC.md) for ingestion pipeline and backfill APIs.

## Data Source Codes (Stable API Contract)

| Code         | Precedence | Use Case                      |
| ------------ | ---------- | ----------------------------- |
| `websocket`  | 1          | Real-time exchange feeds      |
| `rest_api`   | 2          | Periodic polling, corrections |
| `backfill`   | 3          | Historical gap filling        |
| `csv_import` | 4          | Bulk CSV imports              |
| `manual`     | 5          | Operator manual corrections   |

**MUST** reference sources by `code`, NEVER by database `id`.

## Merge Semantics

When the same candle arrives from multiple sources:

- `high` → maximum across all sources
- `low` → minimum across all sources
- `volume` → maximum (exchanges may report partial volumes)
- `close` → from highest-precedence source (lowest precedence value)
- `trades` → first non-NULL value
- `metadata` → JSON merge (new keys append, conflicts prefer incoming)

**Precedence enforcement**: Lower precedence value wins (1 > 2 > 3).

Example:

- WebSocket data (precedence=1) writes candle at 09:30:00
- REST API backfill (precedence=2) attempts same candle
- Result: WebSocket `close` retained, but `high`/`low`/`volume` may update

## Timeframes

- **Base**: `market.ohlcv_1m` (1-minute candles, TimescaleDB hypertable)
- **Aggregates** (continuous aggregates, auto-refreshed):
  - `market.ohlcv_5m`
  - `market.ohlcv_15m`
  - `market.ohlcv_1h`
  - `market.ohlcv_4h`
  - `market.ohlcv_1d`

## Operational Policies

| Policy                  | Value     | Rationale                                  |
| ----------------------- | --------- | ------------------------------------------ |
| **Mutable window**      | 72 hours  | Covers 99% of exchange corrections         |
| **Compression age**     | 7 days    | TimescaleDB auto-compresses older chunks   |
| **Precedence priority** | 1 > 2 > 3 | Lower value overwrites higher in conflicts |

## Bulk Ingestion Patterns

For large historical backfills (millions of candles), use bulk ingestion instead of row-by-row inserts.

### Required Columns

All bulk ingestion paths MUST include:

- `data_source_id` - References `market.data_sources.id`
- `precedence` - Denormalized from `market.data_sources.precedence` for fast conflict resolution
- `received_at` - Ingestion timestamp for audit trails

**Always fetch BOTH `id` and `precedence` from `market.data_sources` in a single query**:

```typescript
const ds = await db
  .query("SELECT id, precedence FROM market.data_sources WHERE code = $1", [
    "websocket",
  ])
  .get();
// ds.id and ds.precedence are now available
```

### Option 1: COPY FROM STDIN CSV (Fastest)

Best for initial historical loads. ~10-100x faster than individual inserts.

```typescript
// Lookup data source (do this once, not per candle)
const dataSource = await db
  .query("SELECT id, precedence FROM market.data_sources WHERE code = $1", [
    "backfill",
  ])
  .get();

// Prepare CSV data
const receivedAt = new Date().toISOString();
const csvData = candles
  .map(
    (c) =>
      `${c.instrument_id},${c.time.toISOString()},${c.open},${c.high},${c.low},${c.close},${c.volume},${dataSource.id},${dataSource.precedence},${receivedAt}`,
  )
  .join("\n");

// Bulk load via COPY
await db.exec(
  `
  COPY market.ohlcv_1m (instrument_id, time, open, high, low, close, volume, data_source_id, precedence, received_at)
  FROM STDIN WITH (FORMAT csv, HEADER false)
`,
  csvData,
);
```

**Note**: COPY bypasses conflict resolution. Use ONLY for initial loads into empty tables.

### Option 2: Bulk UNNEST (Handles Conflicts)

Combines bulk insertion with conflict resolution. Use when you need upsert semantics.

```typescript
// Lookup data source (do this once, not per candle)
const dataSource = await db
  .query("SELECT id, precedence FROM market.data_sources WHERE code = $1", [
    "rest_api",
  ])
  .get();

// Prepare parallel arrays
const instrumentIds: number[] = [];
const times: Date[] = [];
const opens: number[] = [];
const highs: number[] = [];
const lows: number[] = [];
const closes: number[] = [];
const volumes: number[] = [];

candles.forEach((c) => {
  instrumentIds.push(c.instrument_id);
  times.push(c.time);
  opens.push(c.open);
  highs.push(c.high);
  lows.push(c.low);
  closes.push(c.close);
  volumes.push(c.volume);
});

// Single query with bulk upsert (implements ADR-003 merge semantics)
await db.query(
  `
  INSERT INTO market.ohlcv_1m (
    instrument_id, time, open, high, low, close, volume,
    data_source_id, received_at, precedence
  )
  SELECT
    t.instrument_id, t.time, t.open, t.high, t.low, t.close, t.volume,
    $8::smallint, now(), $9::smallint
  FROM UNNEST(
    $1::int[],
    $2::timestamptz[],
    $3::numeric[],
    $4::numeric[],
    $5::numeric[],
    $6::numeric[],
    $7::numeric[]
  ) AS t(instrument_id, time, open, high, low, close, volume)
  ON CONFLICT (instrument_id, time) DO UPDATE SET
    -- OHLCV merge: open never updated (first-writer-wins), max high, min low, max volume
    high = GREATEST(EXCLUDED.high, ohlcv_1m.high),
    low = LEAST(EXCLUDED.low, ohlcv_1m.low),
    volume = GREATEST(EXCLUDED.volume, ohlcv_1m.volume),
    -- Precedence-based fields: prefer highest precedence (lowest value)
    close = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
                 THEN EXCLUDED.close ELSE ohlcv_1m.close END,
    precedence = LEAST(EXCLUDED.precedence, ohlcv_1m.precedence),
    received_at = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
                       THEN EXCLUDED.received_at ELSE ohlcv_1m.received_at END,
    data_source_id = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
                          THEN EXCLUDED.data_source_id ELSE ohlcv_1m.data_source_id END
`,
  [
    instrumentIds,
    times,
    opens,
    highs,
    lows,
    closes,
    volumes,
    dataSource.id,
    dataSource.precedence,
  ],
);
```

### Performance Comparison

| Method                  | Speed        | Upsert | Use Case                          |
| ----------------------- | ------------ | ------ | --------------------------------- |
| COPY FROM STDIN         | Fastest      | No     | Initial historical load (clean)   |
| Bulk UNNEST             | Fast         | Yes    | Regular backfills with conflicts  |
| Temp Table + Validation | Medium       | Yes    | Complex validation/transformation |
| Row-by-row inserts      | Slow (avoid) | Yes    | Real-time streaming only          |

**Recommendation**: Use COPY for initial load, UNNEST for incremental backfills, row-by-row only for live streaming.

## Data Quality Monitoring

Monitor data quality issues in production:

```sql
-- Check recent issues (last 24 hours)
SELECT * FROM market.ohlcv_data_quality
WHERE time > now() - INTERVAL '24 hours'
ORDER BY time DESC;

-- Count issues by timeframe
SELECT timeframe, issue_type, COUNT(*) AS issue_count
FROM market.ohlcv_data_quality
WHERE time > now() - INTERVAL '7 days'
GROUP BY timeframe, issue_type;

-- Alert on critical issues (for Prometheus/Grafana)
SELECT COUNT(*) AS critical_issues
FROM market.ohlcv_data_quality
WHERE time > now() - INTERVAL '1 hour'
  AND (
    (issue_type = 'missing_candles' AND missing_count > 3)
    OR (issue_type = 'time_gap' AND gap_minutes > 60)
  );
```

## References

- **Architecture**: [ADR-002 (Storage)](/docs/adr/002-market-data-storage.md), [ADR-003 (Ingestion)](/docs/adr/003-market-data-ingestion.md)
- **Schema**: [schema/README.md](./schema/README.md) (3-digit zero-padded migrations 000-999)
  - Core (000-099): Schema setup, extensions, utilities
  - Reference (100-199): Exchanges, instruments, data sources
  - Time-series (200-399): OHLCV, aggregates, compression
  - Monitoring (400-499): Data quality, ingestion tracking
  - Optional (900-999): High-scale materializations
- **Ingestion API**: [@edgehog/market](../market/SPEC.md)
