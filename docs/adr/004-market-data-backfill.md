# ADR-004: Market Data Backfill Strategy

## Metadata

- **Date**: 2025-10-20
- **Status**: Proposed
- **Tags**: backfill, gap-detection, self-healing, data-quality
- **Related**: ADR-002 (Storage), ADR-003 (Ingestion), `packages/market-data`

## Context

EdgeHog's ingestion pipeline (ADR-003) handles real-time data via WebSocket and REST APIs, but production deployments face inevitable gaps:

1. **Exchange downtime**: Scheduled maintenance, API outages, rate limiting
2. **Network failures**: Connection drops, DNS issues, transient errors
3. **Application restarts**: Deployments, crashes, configuration changes
4. **Historical initialization**: New trading pairs, new exchanges, backtest data needs

Without automated gap detection and backfill, these gaps corrupt backtesting results and create blind spots in live trading decisions.

### Requirements Mapping

This ADR addresses:

- **Requirement 1** (ADR-003): Self-healing ingestion via automatic gap recovery
- **Requirement 2** (ADR-002): Gap-free completeness for accurate backtesting
- **Requirement 3** (ADR-003): Deterministic data quality through source precedence (backfill=3, lowest priority)

## Decision

Implement **automated backfill with periodic gap detection** and **on-demand historical fetching**.

### Core Principles

1. **Detection-first**: Monitor for gaps continuously; trigger backfill automatically
2. **Lowest precedence**: Backfill data (precedence=3) never overwrites real-time feeds (precedence=1-2)
3. **Composable API**: Expose both daemon-triggered (automatic) and CLI-triggered (manual) backfill
4. **Rate-limit aware**: Respect exchange API limits via exponential backoff and batch size tuning
5. **Audit trail**: Log all backfill operations with ranges, instruments, and success/failure status

### Gap Detection Strategy

**Periodic monitoring** (daemon mode):

- Query `market.ingestion_gap_metrics` view every 5 minutes
- Trigger backfill for any instrument with `gap_rate_pct > 5%` within last 24 hours
- Skip gaps older than mutable window (72h) unless manually requested

**On-demand detection** (CLI mode):

- User-initiated via `/download` command in TUI or `edgehog backfill` CLI
- Specify instrument, date range, and optional batch size override

### Backfill Workflow

```
1. Gap Detection
   ↓
2. Generate missing timestamp ranges (per instrument)
   ↓
3. Fetch via CCXT fetchOHLCV() in batches (1000 candles/request)
   ↓
4. Normalize timestamps via normalizeToOpenTime() (ADR-003)
   ↓
5. Ingest via IngestionPipeline.ingestBatch() with DataSource.Backfill (precedence=3)
   ↓
6. Log operation: instrument, start/end time, candles fetched, errors
```

### API Design Principles

**Predictable**: Same interface for daemon and manual backfill

```typescript
pipeline.backfill(instrumentId: number, start: Date, end: Date, options?: BackfillOptions)
```

**Composable**: Reuses existing `IngestionPipeline` (ADR-003) for merge logic

```typescript
await pipeline.ingestBatch(candles, DataSource.Backfill); // precedence=3 derived from source
```

**Testable**: Mock CCXT client for unit tests; integration tests use test database

```typescript
const mockExchange = { fetchOHLCV: vi.fn(() => [...]) };
await pipeline.backfill(123, start, end, { exchange: mockExchange });
```

### Configuration Defaults

Align with ADR-003 operational defaults:

| Parameter              | Default                           | Override               | Rationale                                              |
| ---------------------- | --------------------------------- | ---------------------- | ------------------------------------------------------ |
| **Batch size**         | 1000 candles/request              | `options.batchSize`    | Balances API limits vs. throughput                     |
| **Mutable window**     | 72 hours                          | N/A                    | Inherited from ADR-003; backfill applies to older data |
| **Gap threshold**      | 5% missing candles in 24h         | `options.gapThreshold` | Avoids spurious backfills for minor gaps               |
| **Detection interval** | 5 minutes (daemon)                | N/A                    | Balances responsiveness vs. database load              |
| **Retry policy**       | Exponential backoff: 1s → 60s max | `options.retryConfig`  | Mitigates rate limit errors                            |

## Alternatives Considered

### 1. No Automated Backfill (Manual Only)

**Rejected**: Operators cannot monitor all instruments 24/7; gaps accumulate unnoticed until backtests fail.

### 2. Backfill on Every Gap (Zero Tolerance)

**Rejected**: Over-aggressive; triggers backfill for transient 1-minute gaps that self-heal. Wastes API quota.

### 3. Higher Precedence for Backfill (precedence=2)

**Rejected**: Violates ADR-003 principle that real-time data (WebSocket=1, REST=2) is more accurate than historical fetches. Backfill should only fill gaps, not overwrite existing data.

### 4. Separate Backfill Table

**Rejected**: Adds query complexity (JOINs required); duplicates merge logic; conflicts with ADR-003 single-table design.

## Consequences

### Benefits

- ✅ **Self-healing data**: Gaps automatically repaired without operator intervention
- ✅ **Backtest integrity**: Historical data completeness guaranteed for strategy validation
- ✅ **Audit trail**: Full provenance via `data_source_id=backfill` and `received_at` timestamps
- ✅ **Composability**: Reuses existing `IngestionPipeline` (no duplicate merge logic)

### Risks

- ⚠️ **API rate limits**: Aggressive backfill may exhaust exchange quotas (e.g., 1200 requests/min on Bybit)
- ⚠️ **False positives**: Short-lived gaps (e.g., 1-2 minutes) may trigger unnecessary backfills
- ⚠️ **Compressed chunks**: Backfilling data >7 days old requires decompression (slow; see ADR-003)

### Mitigations

1. **Rate limit handling**:
   - Exponential backoff on HTTP 429 errors
   - Configurable `batchSize` and `delayBetweenBatches` for conservative deployments
   - Log rate limit errors with retryable/non-retryable classification

2. **Gap threshold tuning**:
   - Default 5% threshold filters noise (1-2 minute gaps ignored)
   - Configurable per instrument for high-frequency pairs

3. **Compressed chunk handling**:
   - Detect compressed chunks before backfill (query `timescaledb_information.chunks`)
   - Warn operator; require explicit `--force-decompress` flag for old data
   - Log decompression events with performance metrics (time, rows affected)

4. **Monitoring**:
   - Track backfill success rate (target: >95%)
   - Alert on repeated failures (same instrument, same time range >3 attempts)
   - Dashboard widget: Gaps filled in last 24h, API quota usage

## Acceptance Criteria

### Functional Requirements

- [ ] **Gap detection**: `market.ingestion_gap_metrics` identifies gaps with >5% missing candles in 24h window
- [ ] **Automatic trigger**: Daemon queries gap metrics every 5min; initiates backfill for flagged instruments
- [ ] **Manual trigger**: CLI command `edgehog backfill --instrument=123 --start=2024-01-01 --end=2024-01-31` works
- [ ] **Precedence enforcement**: Backfill data (precedence=3) does NOT overwrite WebSocket (precedence=1) or REST (precedence=2)
- [ ] **Timestamp normalization**: All backfilled candles use `normalizeToOpenTime()` before ingestion
- [ ] **Merge semantics**: `high=max`, `low=min`, `volume=max`, `close=from-highest-precedence` (per ADR-003)

### Non-Functional Requirements

- [ ] **Batch efficiency**: Backfill 1000 candles in <5s (network permitting)
- [ ] **Rate limit resilience**: Exponential backoff on HTTP 429; max 3 retries before giving up
- [ ] **Idempotency**: Re-running backfill for same range produces identical database state
- [ ] **Audit trail**: Every backfill logged with: `instrument_id`, `start_time`, `end_time`, `candles_fetched`, `errors`, `duration_ms`

### Monitoring & Observability

- [ ] **Success rate metric**: Percentage of backfill operations completing without errors (target: >95%)
- [ ] **Gap coverage metric**: Percentage of detected gaps filled within 1 hour (target: >90%)
- [ ] **Alert on failure**: Trigger alert if same instrument fails backfill >3 times in 1 hour
- [ ] **Dashboard widget**: Display recent backfill activity (last 24h), gaps remaining, API quota usage

## Implementation Scope

This ADR defines **policy and API contract**. Implementation details (TypeScript signatures, test cases, SQL queries) are documented in:

- **Specification**: `packages/market-data/SPEC.md` § Backfill
- **Code**: `packages/market-data/src/ingestion/backfill.ts`
- **Tests**: `packages/market-data/src/ingestion/backfill.test.ts`
- **Monitoring**: `packages/market-data/schema/11_ingestion_monitoring.sql` (already includes `ingestion_gap_metrics` view)

## References

### Internal

- ADR-002: Market Data Storage (compression, retention policies)
- ADR-003: Market Data Ingestion (precedence, merge semantics, mutable window)
- `packages/market-data/SPEC.md` § Backfill (implementation details)
- `packages/market-data/schema/11_ingestion_monitoring.sql` (gap detection views)

### External

- [CCXT fetchOHLCV](https://docs.ccxt.com/#/README?id=ohlcv-candlestick-charts) - API reference for historical data fetching
- [TimescaleDB Compression](https://docs.timescale.com/use-timescale/latest/compression/) - Handling updates to compressed chunks
