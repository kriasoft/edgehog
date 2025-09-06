# ADR-002: PostgreSQL with TimescaleDB for Market Data Storage

## Metadata

- **Date**: 2025-10-19
- **Status**: Accepted
- **Tags**: database, market-data, time-series, storage

## Context

EdgeHog requires a time-series database to store and query high-frequency market data for backtesting and live trading operations.

### Key Requirements

- **Scale**: Billions of OHLCV candles across thousands of trading pairs
- **Performance**: Sub-second queries for backtesting large date ranges
- **Compression**: 90%+ storage reduction for historical data
- **Aggregation**: Automatic rollups from 1m to higher timeframes (5m, 15m, 1h, 4h, 1d)
- **Integration**: Native support in Bun runtime via `Bun.sql`
- **Simplicity**: Single database for both time-series and relational data

## Decision

Use **PostgreSQL 17 with TimescaleDB extension** for all market data storage.

### Rationale

TimescaleDB provides the optimal balance of performance, features, and operational simplicity:

- **Proven at scale**: Powers financial data platforms handling trillions of data points
- **Native PostgreSQL**: Full SQL compatibility without learning proprietary query languages
- **Automatic optimization**: Hypertables, compression, and continuous aggregates work out-of-the-box
- **Direct Bun support**: `Bun.sql` works natively without additional drivers
- **Single database**: Eliminates complexity of managing separate OLTP and OLAP systems

## Alternatives Considered

### ClickHouse

- ❌ Complex cluster management and eventual consistency issues
- ❌ Limited UPDATE/DELETE support needed for data corrections
- ❌ Steeper learning curve with proprietary SQL dialect

### InfluxDB

- ❌ Flux query language instead of standard SQL
- ❌ Expensive at scale compared to open-source alternatives
- ❌ Limited join capabilities for complex analytics

### Plain PostgreSQL

- ❌ Manual partitioning and compression setup required
- ❌ No built-in time-series optimizations
- ❌ 10-100x slower for time-range queries without TimescaleDB

## Consequences

### Positive

- ✅ **10-100x faster queries** compared to vanilla PostgreSQL for time-series data
- ✅ **90-95% storage reduction** through native compression
- ✅ **Zero learning curve** for developers familiar with PostgreSQL
- ✅ **Automatic aggregations** reduce query complexity and improve performance
- ✅ **Open-source** with Apache 2.0 license for core features

### Negative

- ⚠️ **Single-node limitations** without enterprise license
- ⚠️ **PostgreSQL overhead** for pure time-series workloads
- ⚠️ **Upgrade complexity** for multi-TB datasets

### Mitigations

- Design schema for future horizontal scaling
- Implement aggressive data retention policies (e.g., keep 1m data for 3 months, aggregates indefinitely)
- Use read replicas to isolate backtest workloads from live trading

## Implementation Approach

- **PostgreSQL version**: Use PostgreSQL 17 for latest performance improvements and features
- **Table naming**: Use explicit timeframe suffixes (`ohlcv_1m`, `ohlcv_1h`, `ohlcv_1d`)
- **Base granularity**: Store 1-minute candles as the primary data source
- **Aggregation hierarchy**: Build higher timeframes using continuous aggregates (CAGGs)
- **Retention strategy**: Keep raw 1m data for 3 months, aggregates indefinitely
- **Compression**: Enable after 7 days for optimal storage efficiency

## Operational Defaults

All deployments use these defaults unless explicitly overridden:

| Parameter                        | Default                                                                                  | Rationale                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **Base granularity**             | 1-minute candles                                                                         | Atomic unit for all higher timeframes; allows sub-minute analysis    |
| **Primary table**                | `market.ohlcv_1m`                                                                        | Single source of truth; all 5m, 15m, 1h, 4h, 1d via CAGGs            |
| **CAGG targets**                 | 5m, 15m, 1h, 4h, 1d                                                                      | Covers 99% of trading use cases; reduce cardinality exponentially    |
| **Compression start**            | 7 days after insert                                                                      | Balances write frequency vs. storage; mutations still fast           |
| **Mutable window**               | 72 hours (per ADR-003)                                                                   | Covers 99% of exchange corrections; prevents stale reads             |
| **Retention (1m data)**          | 3 months                                                                                 | Dev default; production may extend to 6–12 months                    |
| **Retention (aggregates)**       | Indefinite                                                                               | Historical analysis and strategy optimization require long-tail data |
| **Compression ratio**            | 90–95%                                                                                   | TimescaleDB native; post-compression queries remain fast             |
| **Table schema (per timeframe)** | `(exchange_id, symbol, timeframe, time)` logical PK; `(instrument_id, time)` physical PK | Ensures O(1) lookups; timeframe implicit in table name               |

## References

- [TimescaleDB Documentation](https://www.tigerdata.com/docs)
- [TimescaleDB Financial Tick Data Tutorial](https://www.tigerdata.com/docs/tutorials/latest/financial-tick-data/)
- [TimescaleDB Finance Templates](https://github.com/timescale/templates/tree/main/finance)
- [Bun PostgreSQL Support](https://bun.com/docs/runtime/sql)
