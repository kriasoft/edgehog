# Market Data Schema

SQL migration files for EdgeHog market data storage using PostgreSQL with TimescaleDB.

## Overview

Efficiently stores cryptocurrency market data (OHLCV, trades, order book) for backtesting and live trading.

**Key Features:**

- 1-minute base granularity with automatic aggregation (5m, 15m, 1h, 4h, 1d)
- 90-95% storage compression with TimescaleDB
- Sub-second query performance for multi-year datasets

## File Organization

This schema uses a **flat, 3-digit zero-padded** naming convention with generous ranges to avoid file renumbering as the system grows. All files are deterministically sorted by filename for correct execution order.

### Range Allocation

| Range   | Domain               | Capacity | Purpose                                  |
| ------- | -------------------- | -------- | ---------------------------------------- |
| 000–099 | **Core/Foundation**  | 100      | Schema, extensions, utilities, helpers   |
| 100–199 | **Reference data**   | 100      | Exchanges, instruments, data sources     |
| 200–399 | **Time-series data** | 200      | OHLCV, trades, aggregates, compression   |
| 400–499 | **Monitoring**       | 100      | Data quality views, ingestion tracking   |
| 500–699 | **Trading ledger**   | 200      | Orders, fills, positions, P&L (reserved) |
| 700–899 | **Strategy & BT**    | 200      | Runs, signals, results (reserved)        |
| 900–999 | **Optional/plugins** | 100      | High-scale MVs, integrations             |

### Migration Files

| File                                             | Range | Description                                           | Dependencies  |
| ------------------------------------------------ | ----- | ----------------------------------------------------- | ------------- |
| `000_core.sql`                                   | 000   | Schema setup, TimescaleDB extension, helper functions | None          |
| `110_exchanges.sql`                              | 100   | Exchange registry (Binance, Bybit, etc.)              | 000           |
| `120_instruments.sql`                            | 100   | Trading instruments/pairs per exchange                | 000, 110      |
| `130_data_sources.sql`                           | 100   | Data source tracking (REST API, WebSocket, backfill)  | 000           |
| `200_ohlcv.sql`                                  | 200   | OHLCV 1m hypertable with time partitioning            | 000, 120, 130 |
| `240_continuous_aggregates.sql`                  | 200   | Derived timeframes (5m, 15m, 1h, 4h, 1d) - views only | 200           |
| `250_continuous_aggregate_bootstrap.sql`         | 200   | Bootstrap + 72h refresh policies (ADR-003 aligned)    | 240           |
| `260_compression_policies.sql`                   | 200   | TimescaleDB compression configuration                 | 200           |
| `270_timeseries_upsert.sql`                      | 200   | Canonical ingestion function (ADR-003 contract)       | 130, 200      |
| `280_timeseries_indexes.sql`                     | 200   | Performance indexes for common query patterns         | 200, 240      |
| `400_data_quality_views.sql`                     | 400   | Data quality monitoring views (missing candles, gaps) | 240           |
| `410_ingestion_monitoring.sql`                   | 400   | Ingestion lag, gap rate, and WebSocket health views   | 200, 130      |
| `900_optional_monitoring_materialized_views.sql` | 900   | Optional materialized views for high-volume deploys   | 410           |

### File Naming Conventions

- **3-digit zero-padded prefix**: Ensures correct lexical sort across all OS/shells
- **Plural table names**: `exchanges`, `instruments`, `ohlcv_1m` (not `exchange`, `instrument`, `ohlcv`)
- **Underscores only** in filenames; no abbreviations like `cagg` (write `continuous_aggregates`)
- **No timeframe in filenames**: Timeframes are schema/query concerns, not filenames
  - Example: `240_continuous_aggregates.sql` defines 5m/15m/1h/4h/1d CAGGs inside
  - Not: `240_continuous_aggregates_5m_15m_1h.sql`

### 5-Line Header (Every File)

Every migration file includes a mandatory 5-line header for dependency tracking and CI validation:

```sql
-- File: 240_continuous_aggregates.sql
-- Provides: market.ohlcv_5m, ohlcv_15m, ohlcv_1h, ohlcv_4h, ohlcv_1d (continuous aggregates, NO DATA)
-- Requires: 200_ohlcv.sql
-- Optional: NO
-- Re-run safe: YES
```

**Header field specifications:**

| Field           | Format                                        | Purpose                                            | Example                                                           |
| --------------- | --------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------- |
| **File**        | `-- File: <filename>`                         | Exact filename for reference                       | `-- File: 240_continuous_aggregates.sql`                          |
| **Provides**    | `-- Provides: <objects>`                      | What this creates (tables, views, functions, etc.) | `-- Provides: market.ohlcv_5m, ohlcv_15m (continuous aggregates)` |
| **Requires**    | `-- Requires: <files>` or `-- Requires: None` | Direct prerequisites by filename, comma-separated  | `-- Requires: 200_ohlcv.sql, 120_instruments.sql`                 |
| **Optional**    | `-- Optional: YES` or `-- Optional: NO`       | Machine-readable optionality (YES/NO only)         | `-- Optional: YES`                                                |
| **Re-run safe** | `-- Re-run safe: YES` or `-- Re-run safe: NO` | Idempotency guarantee (YES/NO only)                | `-- Re-run safe: YES`                                             |

**Important:**

- `Optional` and `Re-run safe` must be exactly `YES` or `NO` (no other text on that line)
- If a file has no dependencies, use `-- Requires: None`
- Additional design notes/rationale belong in SQL comments below the header, not in header fields

### Header Validation

Schema headers are validated via:

```bash
bun run -C packages/db lint:schema
```

**Checks performed:**

1. **3-digit prefix**: Filename must start with `NNN_` (e.g., `240_continuous_aggregates.sql`)
2. **Requires format**: Dependencies must reference only earlier-numbered files (prevents forward/circular dependencies)
3. **Optional/Re-run safe format**: Must be exactly `YES` or `NO`
4. **Header presence**: All 5 required fields must exist in first 10 lines

Validation ensures lintability and prevents silent migration ordering errors.

## Prerequisites

```bash
# Install PostgreSQL 17 with TimescaleDB
# macOS:
brew install postgresql@17 timescaledb

# Linux (Ubuntu/Debian):
sudo apt install postgresql-17 postgresql-17-timescaledb
```

## Running Migrations

### Automatic (Recommended)

```bash
# Run all migrations in lexical order using Bun
bun --env-file=../../.env run db/migrate.ts
```

### Manual

```bash
# Run all migrations in lexical order
ls schema/[0-8][0-9][0-9]_*.sql | xargs -I {} psql "$DATABASE_URL" --set ON_ERROR_STOP=1 -f {}

# Include optional files
ls schema/9[0-9][0-9]_*.sql | xargs -I {} psql "$DATABASE_URL" --set ON_ERROR_STOP=1 -f {}
```

## Bootstrap Process

Continuous aggregates (5m, 15m, 1h, 4h, 1d) are created empty (`WITH NO DATA`) to avoid blocking migrations on large datasets:

### 1. Schema Creation (240_continuous_aggregates.sql)

Creates materialized views without data. Fast execution regardless of `ohlcv_1m` table size.

```sql
CREATE MATERIALIZED VIEW market.ohlcv_5m
WITH (timescaledb.continuous) AS
SELECT ... FROM market.ohlcv_1m
GROUP BY ... WITH NO DATA;
```

### 2. Bootstrap (250_continuous_aggregate_bootstrap.sql)

- Populates last 7 days immediately (fast, needed for live trading)
- Installs refresh policies for ongoing automatic updates
- Typical execution: seconds, not minutes/hours

### 3. Historical Backfill (Optional)

For data older than 7 days, backfill during off-peak hours:

```bash
# Backfill all historical data in 30-day chunks
bun --env-file=../../.env run scripts/backfill-caggs.ts

# Backfill specific date range
bun run scripts/backfill-caggs.ts --start 2024-01-01 --end 2024-12-31

# Dry run to see plan
bun run scripts/backfill-caggs.ts --dry-run
```

### Benefits

- Fast migrations (seconds, not minutes/hours)
- Recent data available immediately for live trading
- Historical data backfilled during off-peak hours
- Mutable window (72h) maintained for corrections and re-ingestion

## Design Documentation

Detailed design decisions, rationale, and examples are documented inline in each SQL migration file.

### Key References

| Topic                            | File(s)                                         |
| -------------------------------- | ----------------------------------------------- |
| Base granularity & compression   | `200_ohlcv.sql`, `260_compression_policies.sql` |
| Continuous aggregates            | `240_continuous_aggregates.sql`                 |
| Data source tracking             | `130_data_sources.sql`                          |
| Ingestion upsert semantics       | `270_timeseries_upsert.sql` (ADR-003 contract)  |
| Index strategies                 | `280_timeseries_indexes.sql`                    |
| Data quality monitoring          | `400_data_quality_views.sql`                    |
| Ingestion monitoring (lag, gaps) | `410_ingestion_monitoring.sql`                  |

## Schema Structure

```mermaid
erDiagram
  exchanges ||--o{ instruments : "has"
  instruments ||--o{ ohlcv_1m : "trades_as"
  data_sources ||--o{ ohlcv_1m : "provides"
  ohlcv_1m ||--o{ ohlcv_5m : "aggregates_to"
  ohlcv_1m ||--o{ ohlcv_15m : "aggregates_to"
  ohlcv_1m ||--o{ ohlcv_1h : "aggregates_to"
  ohlcv_1m ||--o{ ohlcv_4h : "aggregates_to"
  ohlcv_1m ||--o{ ohlcv_1d : "aggregates_to"
```

## Usage

Query examples, monitoring queries, and maintenance commands are documented inline in each SQL file:

- **Query examples**: See `200_ohlcv.sql`, `240_continuous_aggregates.sql`
- **Data quality monitoring**: See `400_data_quality_views.sql` (missing candles, time gaps)
- **Compression monitoring**: See `260_compression_policies.sql`
- **Performance tuning**: See `280_timeseries_indexes.sql`
- **Ingestion health**: See `410_ingestion_monitoring.sql` (lag, gap rate, source distribution)

### Bulk Ingestion for Large Historical Loads

For large historical backfills (millions of candles), use bulk ingestion patterns instead of row-by-row inserts.

**⚠️ IMPORTANT - Required Columns & Precedence Semantics:**

All bulk ingestion paths MUST include these columns with proper conflict resolution:

- `data_source_id` - References `market.data_sources.id` (NOT `source_id`)
- `precedence` - **Denormalized** from `market.data_sources.precedence` for fast conflict resolution without JOINs
- `received_at` - Ingestion timestamp for audit trails

**Always fetch BOTH `id` and `precedence` from `market.data_sources` in a single query** (single source of truth):

```typescript
const ds = await db
  .query("SELECT id, precedence FROM market.data_sources WHERE code = $1", [
    "websocket",
  ])
  .get();
// ds.id and ds.precedence are now available
```

The canonical merge semantics are defined in `270_timeseries_upsert.sql` (ADR-003 contract):

- **open** - Never updated after first write (immutable)
- **high/low/volume** - Always take max/min/max regardless of precedence
- **close/precedence/data_source_id/received_at** - From highest-precedence source only

This ensures WebSocket data (precedence=1) is not overwritten by REST API corrections (precedence=2) or backfills (precedence=3).

For single-row ingestion, use `market.ohlcv_1m_upsert()` which handles the lookup automatically. For bulk operations, fetch once and reuse.

#### Option 1: COPY FROM STDIN CSV (Fastest)

Best for initial historical loads. ~10-100x faster than individual inserts.

```typescript
import { Database } from "bun:sql";

const db = new Database("postgres://user:password@localhost:5432/edgehog");

// Lookup data source (do this once, not per candle)
const dataSource = await db
  .query(
    "SELECT id, precedence FROM market.data_sources WHERE code = $1",
    ["backfill"], // or 'rest_api', 'websocket', etc.
  )
  .get();

// Prepare CSV data (instrument_id, time, open, high, low, close, volume, data_source_id, precedence, received_at)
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

**Note**: COPY bypasses conflict resolution and validation. Use ONLY for initial loads into empty tables. For incremental updates or when conflicts are expected, use Option 2 (UNNEST) or the upsert function.

#### Option 2: Bulk UNNEST (Handles Conflicts)

Combines bulk insertion with conflict resolution. Use when you need upsert semantics with proper precedence handling.

```typescript
// Lookup data source (do this once, not per candle)
const dataSource = await db
  .query(
    "SELECT id, precedence FROM market.data_sources WHERE code = $1",
    ["rest_api"], // or 'backfill', 'websocket', etc.
  )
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

**Note**: This implements the same merge semantics as `market.ohlcv_1m_upsert()`. WebSocket data (precedence=1) will not be overwritten by REST API data (precedence=2).

#### Option 3: Temp Table + Upsert Function (Most Flexible)

Use when you need custom validation or transformation logic.

```typescript
// Lookup data source (do this once, not per candle)
const dataSource = await db
  .query(
    "SELECT id, precedence FROM market.data_sources WHERE code = $1",
    ["csv_import"], // or 'backfill', 'rest_api', etc.
  )
  .get();

// Create temp table
await db.exec(`
  CREATE TEMP TABLE temp_ohlcv (
    instrument_id int,
    time timestamptz,
    open numeric,
    high numeric,
    low numeric,
    close numeric,
    volume numeric
  ) ON COMMIT DROP
`);

// Load CSV into temp table
await db.exec(
  `
  COPY temp_ohlcv FROM STDIN WITH (FORMAT csv, HEADER false)
`,
  csvData,
);

// Validate and insert with proper precedence handling
await db.exec(`
  INSERT INTO market.ohlcv_1m (
    instrument_id, time, open, high, low, close, volume,
    data_source_id, received_at, precedence
  )
  SELECT
    instrument_id, time, open, high, low, close, volume,
    ${dataSource.id}, now(), ${dataSource.precedence}
  FROM temp_ohlcv
  WHERE open > 0 AND high >= open AND low <= open  -- Custom validation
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
`);
```

**Alternative**: For simpler use cases without custom validation, call `market.ohlcv_1m_upsert()` in a loop:

```typescript
for (const candle of candles) {
  await db.query(
    "SELECT market.ohlcv_1m_upsert($1, $2, $3, $4, $5, $6, $7, $8)",
    [
      candle.time,
      candle.instrument_id,
      candle.open,
      candle.high,
      candle.low,
      candle.close,
      candle.volume,
      "csv_import",
    ],
  );
}
```

#### Performance Comparison

| Method                  | Speed        | Upsert | Use Case                          |
| ----------------------- | ------------ | ------ | --------------------------------- |
| COPY FROM STDIN         | Fastest      | No     | Initial historical load (clean)   |
| Bulk UNNEST             | Fast         | Yes    | Regular backfills with conflicts  |
| Temp Table + Validation | Medium       | Yes    | Complex validation/transformation |
| Row-by-row inserts      | Slow (avoid) | Yes    | Real-time streaming only          |

**Recommendation**: Use COPY for initial load, UNNEST for incremental backfills, row-by-row only for live streaming.

### Data Quality Monitoring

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

- **Architecture Decisions**
  - [ADR-002: Market Data Storage](/docs/adr/002-market-data-storage.md) - Schema design rationale
  - [ADR-003: Market Data Ingestion](/docs/adr/003-market-data-ingestion.md) - Data ingestion strategy
- **External Documentation**
  - [TimescaleDB Documentation](https://docs.timescale.com/)

## Schema Version

**v2.0.0** - Reorganized with flat 3-digit zero-padded naming (all migrations 000-999)

- **v2.0.0** (2025-10-21)
  - Reorganized schema files into flat 3-digit zero-padded structure
  - Added 5-line headers (File, Provides, Requires, Optional, Re-run safe) to all files
  - Generous range allocation: Core (000-099), Reference (100-199), Time-series (200-399), Monitoring (400-499), Optional (900-999)
  - Maintains all functionality from v1.2.0, improved organization for scalability

- **v1.2.0** (2025-10-20)
  - Fixed CAGG refresh policies to align with 72h mutable window (06)
  - Added ingestion monitoring and optional materialized views (11-12)

- **v1.1.0** (2025-10-19)
  - Added bootstrap process for continuous aggregates (06)
  - Added data quality monitoring views (10)
  - Optimized migration performance for large datasets
