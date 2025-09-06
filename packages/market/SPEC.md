# @edgehog/market  Package Specification

## Overview

Market data ingestion, backfill, and query utilities for cryptocurrency trading systems.

## Public API

### TypeScript Interface (Recommended)

```typescript
import {
  IngestionPipeline,
  DataSource,
  DataPrecedence,
} from "@edgehog/market/ingestion";

const pipeline = new IngestionPipeline({ db });

// Ingest WebSocket data (real-time, highest priority)
await pipeline.ingest(
  {
    time: new Date("2024-01-01T09:30:00Z"),
    instrumentId: 123,
    open: 100,
    high: 102.5,
    low: 99.5,
    close: 101,
    volume: 5000,
  },
  DataSource.WebSocket,
  DataPrecedence.WebSocket,
);

// Result: { success: true }
```

**Key features**:

- ✅ Mutable window enforcement (72h default, configurable)
- ✅ Future-date rejection (>5min ahead)
- ✅ Automatic error codes (`COMPRESSED_CHUNK_UPDATE`, `OUTSIDE_MUTABLE_WINDOW`)
- ✅ Batch operations with transactions

See `packages/market/ingestion/pipeline.ts` for full API.

### Data Source Types

```typescript
enum DataSource {
  WebSocket = "websocket", // Precedence: 1 (highest priority)
  RestAPI = "rest_api", // Precedence: 2
  Backfill = "backfill", // Precedence: 3 (lowest priority)
  CSVImport = "csv_import", // Precedence: 3
  Manual = "manual", // Precedence: 2
}
```

See [@edgehog/db](../db/SPEC.md) for data source codes and merge semantics.

## Backfill API

**Purpose**: Fill gaps in historical data automatically (daemon) or on-demand (CLI).

**Policy**: See [ADR-004 (Backfill Strategy)](/docs/adr/004-market-data-backfill.md) for decision rationale and acceptance criteria.

### TypeScript API

```typescript
import { IngestionPipeline, BackfillOptions } from '@edgehog/market/ingestion';

const pipeline = new IngestionPipeline({ db });

// On-demand backfill for specific instrument and date range
const result = await pipeline.backfill(
  instrumentId: 123,
  start: new Date('2024-01-01T00:00:00Z'),
  end: new Date('2024-01-31T23:59:59Z'),
  options?: {
    batchSize?: 1000,           // Candles per CCXT request (default: 1000)
    gapThreshold?: 0.05,        // Trigger only if >5% missing (default: 0.05)
    exchange?: CCXTExchange,    // Custom exchange client (for testing)
    retryConfig?: {
      maxRetries: 3,
      initialDelay: 1000,       // Exponential backoff: 1s → 2s → 4s
      maxDelay: 60000,
    },
    forceDecompress?: false,    // Allow backfilling compressed chunks (slow)
  }
);

// Result type
interface BackfillResult {
  success: boolean;
  candlesFetched: number;
  candlesIngested: number;     // May differ if duplicates skipped
  gapsFilled: number;
  errors: Array<{
    timestamp: Date;
    code: 'RATE_LIMIT' | 'NETWORK_ERROR' | 'COMPRESSED_CHUNK' | 'EXCHANGE_ERROR';
    message: string;
    retryable: boolean;
  }>;
  duration: number;             // Milliseconds
}
```

### Daemon Integration

**Trigger**: Automatic gap detection every 5 minutes (configurable in `edgehog.config.ts`).

**Logic**:

1. Query `market.ingestion_gap_metrics` for instruments with `gap_rate_pct > 5%` in last 24h
2. For each flagged instrument:
   - Extract missing timestamp ranges from gap metrics
   - Call `pipeline.backfill(instrumentId, gapStart, gapEnd)`
   - Log result to `market.backfill_log` (proposed table, see § Future Enhancements)
3. Skip gaps older than 72h (outside mutable window) unless `forceDecompress=true`

**Configuration** (in `edgehog.config.ts`):

```typescript
export default {
  marketData: {
    backfill: {
      enabled: true,
      detectionInterval: 300_000, // 5 minutes
      gapThreshold: 0.05, // 5% missing candles
      batchSize: 1000,
      maxConcurrentInstruments: 5, // Limit parallel backfills
    },
  },
};
```

### CLI Integration

**Command**: `edgehog backfill` (interactive TUI) or `edgehog backfill --instrument=<id> --start=<date> --end=<date>`

**Examples**:

```bash
# Interactive mode (TUI prompts for instrument, date range)
edgehog backfill

# Direct CLI (non-interactive)
edgehog backfill --instrument=123 --start=2024-01-01 --end=2024-01-31

# Override batch size for rate-limited exchanges
edgehog backfill --instrument=456 --start=2024-01-01 --end=2024-01-31 --batch-size=500

# Force backfill of compressed data (requires decompression)
edgehog backfill --instrument=789 --start=2023-01-01 --end=2023-12-31 --force-decompress
```

**Output** (progress bar + summary):

```
Backfilling BTC/USDT:USDT (instrument_id=123)
Range: 2024-01-01 00:00:00 → 2024-01-31 23:59:59

[████████████████████████████████████████] 100% | 44640/44640 candles

✓ Success: 44640 candles fetched, 42891 ingested (1749 duplicates skipped)
✓ Gaps filled: 42891 (95.8% of detected gaps)
✗ Errors: 3 rate limit (retried successfully)
⏱ Duration: 47.3s (944 candles/sec)
```

### Gap Detection Algorithm

**SQL Query** (used by daemon):

```sql
-- Detect gaps for instruments with >5% missing candles in last 24h
SELECT
  instrument_id,
  gap_start,
  gap_end,
  gap_minutes,
  gap_rate_pct
FROM market.ingestion_gap_metrics
WHERE
  gap_rate_pct > 5.0
  AND gap_start > now() - INTERVAL '24 hours'
  AND gap_start < now() - INTERVAL '72 hours'  -- Skip data within mutable window
ORDER BY gap_rate_pct DESC, instrument_id;
```

**TypeScript Implementation** (pseudo-code):

```typescript
async function detectGaps(
  instrumentId: number,
): Promise<Array<{ start: Date; end: Date }>> {
  const rows = await db.query(
    `
    SELECT gap_start, gap_end
    FROM market.ingestion_gap_metrics
    WHERE instrument_id = $1 AND gap_rate_pct > $2
  `,
    [instrumentId, 0.05],
  );

  return rows.map((r) => ({ start: r.gap_start, end: r.gap_end }));
}
```

### Fetch Strategy

**Batch sizing**:

- Default: 1000 candles per CCXT `fetchOHLCV()` call
- Constraint: Exchange API limits (e.g., Bybit=1000, Binance=1000, Coinbase=300)
- Adaptive: Reduce batch size on HTTP 429 (rate limit) errors

**Time normalization** (ADR-003):

```typescript
import { normalizeToOpenTime } from "@edgehog/market/ingestion";

// CCXT returns candles with varying timestamp semantics
const rawCandles = await exchange.fetchOHLCV(
  "BTC/USDT:USDT",
  "1m",
  since,
  limit,
);

// Normalize to candle open time (UTC)
const normalized = rawCandles.map(([time, open, high, low, close, volume]) => ({
  time: normalizeToOpenTime(new Date(time)), // Round down to minute boundary
  open,
  high,
  low,
  close,
  volume,
}));

await pipeline.ingestBatch(
  normalized.map((candle) => ({ candle, sourceCode: DataSource.Backfill })),
);
```

### Conflict Resolution

**Precedence enforcement** (ADR-003):

- Backfill data has `precedence=3` (lowest priority)
- Existing WebSocket (`precedence=1`) or REST (`precedence=2`) data is **never overwritten**
- Only fills gaps where no data exists OR existing data has lower precedence (e.g., manual=5)

**Merge behavior** (when conflict occurs):

```sql
-- Example: Backfill attempts to write candle at 2024-01-01 09:30:00
-- Existing row has precedence=1 (WebSocket)
-- Backfill has precedence=3

-- Result: WebSocket data retained (lower precedence value wins)
-- BUT: high=max, low=min, volume=max still applied (aggregation semantics)
```

### Error Handling

**Retryable errors**:

- `RATE_LIMIT` (HTTP 429): Exponential backoff, up to 3 retries
- `NETWORK_ERROR` (ECONNRESET, ETIMEDOUT): Retry with same backoff
- `EXCHANGE_ERROR` (503 Service Unavailable): Retry up to 2 times

**Non-retryable errors**:

- `COMPRESSED_CHUNK` (attempting to backfill data >7d without `forceDecompress=true`): Warn and skip
- `INVALID_INSTRUMENT` (instrument_id not in database): Abort immediately
- `INVALID_DATE_RANGE` (start > end): Abort immediately

**Logging** (structured JSON):

```json
{
  "level": "info",
  "event": "backfill_complete",
  "instrument_id": 123,
  "start": "2024-01-01T00:00:00Z",
  "end": "2024-01-31T23:59:59Z",
  "candles_fetched": 44640,
  "candles_ingested": 42891,
  "gaps_filled": 42891,
  "errors": [{ "code": "RATE_LIMIT", "count": 3, "retried": true }],
  "duration_ms": 47300
}
```

### Testing Strategy

**Unit tests** (mocked CCXT):

```typescript
import { test, expect, vi } from "bun:test";
import { IngestionPipeline } from "./pipeline";

test("backfill fetches missing candles and ingests with correct precedence", async () => {
  const mockExchange = {
    fetchOHLCV: vi.fn(async () => [
      [Date.parse("2024-01-01T00:00:00Z"), 100, 102, 99, 101, 5000],
      [Date.parse("2024-01-01T00:01:00Z"), 101, 103, 100, 102, 5100],
    ]),
  };

  const pipeline = new IngestionPipeline({ db });
  const result = await pipeline.backfill(
    123,
    new Date("2024-01-01T00:00:00Z"),
    new Date("2024-01-01T00:02:00Z"),
    { exchange: mockExchange },
  );

  expect(result.success).toBe(true);
  expect(result.candlesFetched).toBe(2);
  expect(mockExchange.fetchOHLCV).toHaveBeenCalledWith(
    "BTC/USDT:USDT",
    "1m",
    expect.any(Number),
    1000,
  );
});
```

**Integration tests** (test database):

```typescript
test("backfill does not overwrite WebSocket data (precedence enforcement)", async () => {
  // 1. Insert WebSocket data (precedence=1)
  await pipeline.ingest(
    {
      time: new Date("2024-01-01T00:00:00Z"),
      instrumentId: 123,
      open: 100,
      high: 102,
      low: 99,
      close: 101,
      volume: 5000,
    },
    DataSource.WebSocket,
  );

  // 2. Backfill attempts to write same candle with different close price
  await pipeline.backfill(
    123,
    new Date("2024-01-01T00:00:00Z"),
    new Date("2024-01-01T00:01:00Z"),
  );

  // 3. Verify WebSocket data retained
  const row = await db.query(
    "SELECT close, precedence FROM market.ohlcv_1m WHERE instrument_id=123 AND time=$1",
    [new Date("2024-01-01T00:00:00Z")],
  );
  expect(row[0].close).toBe(101); // WebSocket close retained
  expect(row[0].precedence).toBe(1); // WebSocket precedence retained
});
```

**Performance benchmarks** (backfill throughput):

```typescript
test("backfill ingests 1000 candles in <5s", async () => {
  const start = Date.now();
  await pipeline.backfill(123, new Date("2024-01-01"), new Date("2024-01-02"));
  const duration = Date.now() - start;

  expect(duration).toBeLessThan(5000); // Target: <5s for 1440 candles (1 day of 1m data)
});
```

### Future Enhancements

**Proposed** (not yet implemented):

1. **Backfill log table** (`market.backfill_log`):
   - Track all backfill operations for auditing
   - Schema: `(id, instrument_id, start_time, end_time, candles_fetched, candles_ingested, errors, duration_ms, created_at)`

2. **Smart batching**:
   - Automatically adjust `batchSize` based on API rate limit headers (e.g., `X-RateLimit-Remaining`)
   - Pause backfill if quota <10% remaining

3. **Multi-exchange fallback**:
   - If primary exchange (e.g., Bybit) returns errors, fallback to secondary (e.g., Binance)
   - Requires cross-exchange price normalization

4. **Compressed chunk auto-decompression**:
   - Detect compressed chunks; offer to decompress automatically (with operator confirmation)
   - Recompress after backfill completes

## References

- **Architecture**: [ADR-003 (Ingestion)](/docs/adr/003-market-data-ingestion.md), [ADR-004 (Backfill)](/docs/adr/004-market-data-backfill.md)
- **Database Schema**: [@edgehog/db](../db/README.md) (SQL migrations, data sources, merge semantics)
- **Implementation**: `packages/market/` (ingestion pipeline, backfill, CCXT integration)
