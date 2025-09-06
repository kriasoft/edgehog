-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: market.ohlcv_1m hypertable (1-minute base OHLCV time-series)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- OHLCV Time-Series Data (1-minute base granularity)
-- ============================================================================
-- Requirements: PostgreSQL 17, TimescaleDB extension
--
-- This migration creates the core OHLCV (Open, High, Low, Close, Volume)
-- time-series storage using TimescaleDB hypertables for optimal performance.
--
-- Design Decisions:
-- - Base Granularity: 1-minute (see ADR-002)
--   Provides maximum flexibility for all trading strategies from scalping
--   to position trading. Other timeframes derived via continuous aggregates.
--
-- - Table Name: ohlcv_1m (explicit timeframe)
--   Self-documenting naming convention. Continuous aggregates follow same
--   pattern: ohlcv_5m, ohlcv_15m, etc.
--
-- - Hypertable Partitioning: 1-week chunks
--   Balances query performance with management overhead. Weekly chunks
--   optimal for typical backtesting queries spanning months/years.
--
-- - Compression Strategy: segmentby=instrument_id, orderby=time DESC
--   Optimized for common backtesting query pattern:
--   SELECT * FROM ohlcv_1m WHERE instrument_id = X AND time BETWEEN Y AND Z
--
--   - segmentby=instrument_id: Each instrument compressed separately,
--     enabling chunk skipping without decompression
--   - orderby=time DESC: Min/max metadata enables time-range filtering
--     without decompression. DESC matches typical "recent first" access.
--
-- - Data Source Tracking: data_source_id references market.data_sources
--   Enables data provenance, quality tracking, and debugging
--   Distinguishes REST API vs WebSocket vs backfill data
--
-- - Source Precedence & Received Timestamp: precedence + received_at columns
--   precedence (1-10): Deterministic conflict resolution without joins (ADR-003)
--     Lower value = higher priority. Denormalized from market.data_sources.
--     Common values:
--       1=WebSocket (highest priority, real-time)
--       2=REST API (medium priority, corrections)
--       3=Backfill (historical data)
--       4=CSV Import (external datasets)
--       5=Manual (lowest priority, corrections)
--   received_at: Timestamp for audit trails and freshness tracking
--   See 08_upsert_function.sql for canonical upsert implementation
--
-- - Data Types:
--   - time: TIMESTAMPTZ for timezone awareness
--   - prices/volume: NUMERIC(38,18) for arbitrary precision (prevents
--     rounding errors in financial calculations, handles both high-priced
--     stocks and low-priced altcoins)
--   - trades: INTEGER for trade count (useful for analyzing liquidity)
--   - metadata: JSONB for exchange-specific fields (funding rates,
--     open interest, liquidations, etc.)
--
-- Pattern References:
-- - TimescaleDB best practices for financial time-series data
-- - Freqtrade OHLCV storage pattern (candles table)
-- - TradingView/QuantConnect data models
--
-- Related:
-- - 02_instruments.sql: Instrument registry (foreign key)
-- - 03_data_sources.sql: Data source registry (foreign key)
-- - 05_continuous_aggregates.sql: Derived timeframes
-- - 07_compression_policies.sql: Compression configuration
-- ============================================================================
-- ============================================================================
-- OHLCV 1-Minute Base Table
-- ============================================================================
CREATE TABLE market.ohlcv_1m (
  -- Time-series key
  time TIMESTAMPTZ NOT NULL,
  instrument_id INTEGER NOT NULL REFERENCES market.instruments (id) ON DELETE CASCADE,
  -- OHLCV data
  open NUMERIC(38, 18) NOT NULL, -- Never updated on conflict (first-writer-wins, see ADR-003)
  high NUMERIC(38, 18) NOT NULL,
  low NUMERIC(38, 18) NOT NULL,
  close NUMERIC(38, 18) NOT NULL,
  volume NUMERIC(38, 18) NOT NULL DEFAULT 0,
  -- Additional metrics
  trades INTEGER NULL, -- Number of trades in this candle (if available)
  -- Data provenance
  data_source_id SMALLINT NOT NULL REFERENCES market.data_sources (id),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(), -- When data was received/ingested
  precedence SMALLINT NOT NULL DEFAULT 2,
  -- Precedence for conflict resolution (lower = higher priority)
  -- Valid range: 1-10 (enforced via market.data_sources FK)
  -- Common values: 1=WebSocket, 2=REST API, 3=Backfill, 4=CSV Import, 5=Manual
  -- See market.data_sources for canonical precedence hierarchy
  -- Exchange-specific data (funding rate, open interest, etc.)
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Constraints
  CONSTRAINT ohlcv_1m_pkey PRIMARY KEY (instrument_id, time),
  CONSTRAINT ohlcv_1m_prices_chk CHECK (
    high >= low
    AND high >= open
    AND high >=
    close
    AND low <= open
    AND low <=
    close
  ),
  CONSTRAINT ohlcv_1m_volume_chk CHECK (volume >= 0),
  CONSTRAINT ohlcv_1m_trades_chk CHECK (
    trades IS NULL
    OR trades >= 0
  )
);

-- ============================================================================
-- Convert to TimescaleDB Hypertable
-- ============================================================================
-- Partition by time in 1-week chunks
-- This chunk size balances:
-- - Query performance (not too many chunks to scan)
-- - Compression efficiency (chunks large enough to compress well)
-- - Management overhead (not too many chunks to manage)
SELECT
  create_hypertable (
    'market.ohlcv_1m',
    'time',
    chunk_time_interval => INTERVAL '1 week',
    if_not_exists => TRUE
  );

-- ============================================================================
-- Indexes
-- ============================================================================
-- Note: Primary key (instrument_id, time) already creates an index
-- Additional indexes added in 09_indexes.sql for specific query patterns
-- (including covering index for backtesting and cross-instrument queries)
-- Index on data_source_id for filtering by source
CREATE INDEX idx_ohlcv_1m_data_source ON market.ohlcv_1m (data_source_id);

COMMENT ON INDEX market.idx_ohlcv_1m_data_source IS 'Index for filtering OHLCV data by data source (REST API, WebSocket, etc.)';

-- ============================================================================
-- Triggers
-- ============================================================================
-- Auto-update updated_at on row modification
CREATE TRIGGER ohlcv_1m_set_updated_at BEFORE
UPDATE ON market.ohlcv_1m FOR EACH ROW
EXECUTE FUNCTION util.tg_set_updated_at ();

COMMENT ON TRIGGER ohlcv_1m_set_updated_at ON market.ohlcv_1m IS 'Automatically updates updated_at timestamp when candle is modified (corrections, precedence changes)';

-- ============================================================================
-- Comments for Documentation
-- ============================================================================
COMMENT ON TABLE market.ohlcv_1m IS 'OHLCV candlestick data at 1-minute granularity. Base table for all timeframes.';

COMMENT ON COLUMN market.ohlcv_1m.time IS 'Candle open time (e.g., 2024-01-01 09:30:00 for the 09:30-09:31 candle)';

COMMENT ON COLUMN market.ohlcv_1m.instrument_id IS 'Reference to market.instruments (exchange + symbol)';

COMMENT ON COLUMN market.ohlcv_1m.trades IS 'Number of trades in this candle. NULL if exchange does not provide this data.';

COMMENT ON COLUMN market.ohlcv_1m.data_source_id IS 'Reference to market.data_sources (REST API, WebSocket, backfill, etc.)';

COMMENT ON COLUMN market.ohlcv_1m.received_at IS 'Timestamp when highest-precedence data was ingested. Gets overwritten when higher-priority source arrives.';

COMMENT ON COLUMN market.ohlcv_1m.precedence IS 'Source precedence for deterministic conflict resolution. Lower value = higher priority. Denormalized from market.data_sources for query performance. Common values: 1=WebSocket, 2=REST API, 3=Backfill, 4=CSV Import, 5=Manual. Valid range: 1-10.';

COMMENT ON COLUMN market.ohlcv_1m.metadata IS 'Exchange-specific fields: {"funding_rate": 0.0001, "open_interest": 1000000, etc.}';

COMMENT ON COLUMN market.ohlcv_1m.created_at IS 'Timestamp when candle was first inserted (never changes).';

COMMENT ON COLUMN market.ohlcv_1m.updated_at IS 'Timestamp when candle was last modified. Used for correction rate monitoring and data quality audits.';

-- ============================================================================
-- Example Queries
-- ============================================================================
-- Query OHLCV data for backtesting:
-- SELECT time, open, high, low, close, volume
-- FROM market.ohlcv_1m
-- WHERE instrument_id = 123
--   AND time BETWEEN '2024-01-01' AND '2024-12-31'
-- ORDER BY time ASC;
--
-- Compare data sources:
-- SELECT
--   ds.name AS source,
--   COUNT(*) AS candles,
--   AVG(o.volume) AS avg_volume
-- FROM market.ohlcv_1m o
-- JOIN market.data_sources ds ON ds.id = o.data_source_id
-- WHERE o.instrument_id = 123
-- GROUP BY ds.name;
--
-- Find WebSocket data only:
-- SELECT o.*
-- FROM market.ohlcv_1m o
-- JOIN market.data_sources ds ON ds.id = o.data_source_id
-- WHERE ds.code = 'websocket'
--   AND o.instrument_id = 123
--   AND o.time > now() - INTERVAL '1 hour';
--
-- ============================================================================
-- For upsert examples and merge semantics, see: 08_upsert_function.sql
-- ============================================================================
