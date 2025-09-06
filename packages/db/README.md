# @edgehog/db

Database schema and migration tools for trading systems.

## Runtime Support

This package supports both Bun/Deno and Node.js:

| Runtime | Versions | Entry Point | File I/O | Status |
|---------|----------|-------------|----------|--------|
| **Bun** | ≥1.3.0 | `index.ts` (native) | ✅ | **Recommended** |
| **Deno** | Recent | `index.ts` (native) | ✅ | Supported |
| **Node.js** | ≥22.0.0 | `dist/index.js` (compiled) | ✅ | Supported |

### Important: File System Requirements

This package **requires local file system access**:

- Reads PostgreSQL schema files from `./schema/` directory
- Executes `psql` binary for database operations
- **Not suitable for** serverless functions (Vercel, Netlify), edge workers (Deno Deploy, Cloudflare Workers), or HTTP-only environments

## Requirements

- PostgreSQL 17 with TimescaleDB extension
- `psql` (PostgreSQL client) in PATH

## Installation

```bash
# macOS:
brew tap timescale/tap
brew install postgresql@17 timescaledb timescaledb-toolkit

# Linux (Ubuntu/Debian):
sudo apt install postgresql-17 postgresql-17-timescaledb
```

## Overview

This package provides the core database schema for storing cryptocurrency market data (OHLCV, trades, order book) with:

- **Base granularity**: 1-minute candles with automatic aggregation to 5m, 15m, 1h, 4h, 1d
- **Storage efficiency**: 90-95% compression with TimescaleDB
- **Query performance**: Sub-second queries for multi-year datasets
- **Data integrity**: Multi-source merge semantics with precedence handling

## Schema Structure

```mermaid
erDiagram
  exchanges ||--o{ instruments : "has"
  instruments ||--o{ ohlcv_1m : "trades_as"
  data_sources ||--o{ ohlcv_1m : "provides"
  ohlcv_1m ||--o{ ohlcv_5m : "aggregates_to"
  ohlcv_1m ||--o{ ohlcv_15m : "aggregates_to"
```

### Core Tables

- `market.exchanges` - Exchange registry (Binance, Bybit, etc.)
- `market.instruments` - Trading pairs per exchange
- `market.data_sources` - Data source tracking (WebSocket, REST API, backfill)
- `market.ohlcv_1m` - 1-minute OHLCV hypertable (TimescaleDB partitioned)

### Continuous Aggregates (Auto-refreshed)

- `market.ohlcv_5m`
- `market.ohlcv_15m`
- `market.ohlcv_1h`
- `market.ohlcv_4h`
- `market.ohlcv_1d`

### Monitoring Views

- `market.ohlcv_data_quality` - Missing candles, gaps detection
- `market.ingestion_gap_metrics` - Ingestion lag and gap rate tracking

## Getting Started

### 1. Create the Database Schema

Use the EdgeHog CLI to initialize your database:

```bash
# Ensure DATABASE_URL is set or use --database-url flag
export DATABASE_URL=postgresql://user:password@localhost:5432/edgehog

# Create the schema from scratch
edgehog db create

# Or with explicit database URL
edgehog db create --database-url postgresql://user:password@localhost:5432/edgehog
```

### 2. Reset the Schema (Destructive)

To drop and recreate the schema:

```bash
# Prompts for confirmation
edgehog db reset

# Skip confirmation with --force
edgehog db reset --force

# Verbose output with timestamps
edgehog db reset --verbose
```

See [schema/README.md](./schema/README.md) for detailed migration documentation.

## Data Source Precedence

When the same candle arrives from multiple sources, the system uses precedence to resolve conflicts:

| Code         | Precedence | Use Case                      |
| ------------ | ---------- | ----------------------------- |
| `websocket`  | 1          | Real-time exchange feeds      |
| `rest_api`   | 2          | Periodic polling, corrections |
| `backfill`   | 3          | Historical gap filling        |
| `csv_import` | 4          | Bulk CSV imports              |
| `manual`     | 5          | Operator manual corrections   |

**Lower precedence value = higher priority** (1 overwrites 3)

## Merge Semantics

When conflicts occur:

- `high` → maximum across all sources
- `low` → minimum across all sources
- `volume` → maximum (exchanges may report partial volumes)
- `close` → from highest-precedence source (lowest precedence value)
- `trades` → first non-NULL value
- `metadata` → JSON merge (new keys append, conflicts prefer incoming)

## Time Semantics (Normative Rule)

**All timestamps MUST represent candle open time in UTC.**

Exchange APIs have inconsistent timestamp semantics. This package enforces:

- `time` column: Always represents the **start** of the candle (open time)
- Time alignment: Round down to nearest minute
- Timezone: Always UTC

Example:

```typescript
// Exchange timestamp: 2024-01-01T08:10:45.123Z
// Normalized: 2024-01-01T08:10:00.000Z (rounded down)
```

See [@edgehog/market](../market/README.md) for `normalizeToOpenTime()` function.

## Operational Policies

| Policy              | Value    | Rationale                                |
| ------------------- | -------- | ---------------------------------------- |
| **Mutable window**  | 72 hours | Covers 99% of exchange corrections       |
| **Compression age** | 7 days   | TimescaleDB auto-compresses older chunks |
| **Precedence**      | 1 > 2 >3 | Lower value overwrites higher            |

## API Reference

### Schema Management

```typescript
import {
  getMigrationFiles,
  getMigrationMetadata,
  executeMigration,
  checkSchemaExists,
  dropSchema,
} from "@edgehog/db";

// Get all migration files in lexical order
const files = await getMigrationFiles();
// → ['000_core.sql', '110_exchanges.sql', '120_instruments.sql', ...]

// Get metadata from a migration file
const metadata = await getMigrationMetadata("000_core.sql");
// → { file, provides, requires, optional, rerunSafe }

// Execute a single migration
await executeMigration("000_core.sql", {
  databaseUrl: "postgresql://localhost/edgehog",
  stdout: "inherit", // Show output
});

// Check if schema exists
const exists = await checkSchemaExists("postgresql://localhost/edgehog");
// → true | false

// Drop entire schema (destructive)
await dropSchema({ databaseUrl: "postgresql://localhost/edgehog" });
```

### Validation

```typescript
import {
  validateDependencies,
  validateDatabaseEnvironment,
} from "@edgehog/db";

// Check psql is in PATH
await validateDependencies();

// Check PostgreSQL 17+ and TimescaleDB extension
await validateDatabaseEnvironment("postgresql://localhost/edgehog");
```

### Error Handling

All functions throw `Error` objects. SQL errors include an `__sqlErrorDetails` property with formatted error information:

```typescript
try {
  await executeMigration("000_core.sql");
} catch (error) {
  if (error.__sqlErrorDetails) {
    console.error(error.__sqlErrorDetails); // Formatted SQL error
  }
}
```

## Troubleshooting

### "Schema directory not found" Error

The package automatically discovers the schema directory based on the runtime and entry point:

**Bun (native .ts import):**

```text
@edgehog/db/index.ts (loader) → moduleDir = /node_modules/@edgehog/db → schema/ at /node_modules/@edgehog/db/schema
```

**Node.js (compiled .js import):**

```text
@edgehog/db/dist/index.js (loader) → moduleDir = /node_modules/@edgehog/db/dist → schema/ at /node_modules/@edgehog/db/schema (via fallback)
```

If you see "Schema directory not found", verify:

1. Package is properly installed: `npm list @edgehog/db` or `bun pm ls @edgehog/db`
2. The `node_modules/@edgehog/db/schema/` directory exists with `.sql` files
3. For Bun: No path manipulation (symlinks, aliases) that might break resolution
4. For Node.js: The compiled `dist/` folder was built: `npm run build` or `bun run build`

## Further Reading

- [schema/README.md](./schema/README.md) - Migration files and SQL documentation
- [ADR-002: Market Data Storage](/docs/adr/002-market-data-storage.md) - Database schema design and rationale
- [ADR-003: Market Data Ingestion](/docs/adr/003-market-data-ingestion.md) - Data ingestion strategy
- [@edgehog/market](../market/README.md) - Ingestion, backfill, and query utilities

## Package Structure

```text
packages/db/
├── schema/          # SQL migration files (000-420)
│   ├── README.md    # Detailed migration documentation
│   ├── 000_core.sql
│   ├── 110_exchanges.sql
│   ├── 120_instruments.sql
│   └── ...
├── index.ts         # TypeScript API exports
├── index.test.ts    # Test suite
├── diagnostics.ts   # Validation utilities
├── package.json
└── dist/            # Compiled TypeScript (generated)
```
