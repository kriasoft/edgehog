# @edgehog/market

Market data ingestion, backfill, and query utilities for cryptocurrency trading.

## Requirements

- [@edgehog/db](../db/README.md) - Database schema (PostgreSQL 17 with TimescaleDB)

## Time Semantics (Normative Rule)

**All incoming data MUST be normalized to candle open timestamps in UTC.**

Exchange APIs (Bybit, Binance, etc.) have inconsistent timestamp semantics. This package enforces a single normative rule:

- `time` column: Always represents the **start** of the candle (open time), never the close time
- Time alignment: Round down to nearest minute
- Timezone: Always UTC

### Example: Timestamp Normalization

```typescript
import { normalizeToOpenTime } from "@edgehog/market/ingestion";

// Bybit/Binance timestamp (milliseconds since epoch)
const exchangeTimestamp = 1704096645123; // 2024-01-01T08:10:45.123Z

// Normalize to candle open time (UTC)
const candleOpenTime = normalizeToOpenTime(exchangeTimestamp);
// Result: 2024-01-01T08:10:00.000Z (rounded down to nearest minute)
```

**All ingestion code MUST use `normalizeToOpenTime()` before inserting data.**

## Further Reading

- [SPEC.md](./SPEC.md) - Package specification (ingestion pipeline, backfill API)
- [ADR-003: Market Data Ingestion](/docs/adr/003-market-data-ingestion.md) - Data ingestion strategy
- [ADR-004: Market Data Backfill](/docs/adr/004-market-data-backfill.md) - Backfill strategy
- [@edgehog/db](../db/README.md) - Database schema and SQL documentation
