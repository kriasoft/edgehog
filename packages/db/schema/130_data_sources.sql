-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: market.data_sources table (data source registry and precedence hierarchy)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Data Sources Table
-- ============================================================================
-- Tracks the origin and method used to acquire market data (OHLCV, trades, etc.).
-- This table enables data provenance tracking, quality monitoring, and debugging.
--
-- Use Cases:
-- - Data Quality: Compare REST API vs WebSocket data quality
-- - Debugging: Identify which data source caused anomalies
-- - Backfilling: Track historical vs live data ingestion
-- - Auditing: Know where every data point came from
-- - Cost Tracking: Monitor API usage by source type
--
-- Design Decisions:
-- - Simple Lookup Table: Small reference table (<20 rows expected)
--   Most applications will have: rest_api, websocket, backfill, csv_import
--
-- - SMALLINT id: Tiny footprint when referenced by millions of OHLCV rows
--   16-bit integer saves space vs INTEGER (2 bytes vs 4 bytes per row)
--
-- - JSONB metadata: Store source-specific configuration
--   Example: {"endpoint": "/api/v3/klines", "rate_limit": 1200}
--   Flexibility for different source types without schema changes
--
-- Pattern References:
-- - Data lineage tracking in ETL pipelines
-- - Freqtrade data source tracking (REST vs WebSocket)
-- - Financial data audit trail requirements
--
-- Related:
-- - ADR-003: Data Sources Strategy
-- - 04_ohlcv.sql: OHLCV table references data_source_id
-- ============================================================================
CREATE TABLE market.data_sources (
  id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Data source identifiers
  code TEXT NOT NULL UNIQUE, -- Machine-readable ID: 'rest_api', 'websocket', 'backfill'
  name TEXT NOT NULL, -- Human-readable: 'REST API', 'WebSocket Stream', 'Historical Backfill'
  -- Precedence for conflict resolution (lower = higher priority)
  -- WebSocket=1 > REST API=2 > Backfill=3 > CSV Import=4 > Manual=5
  -- Single source of truth for data quality hierarchy (ADR-003)
  precedence SMALLINT NOT NULL,
  -- Source-specific configuration and metadata
  -- Examples:
  -- - REST API: {"endpoint": "/api/v3/klines", "rate_limit": 1200, "method": "GET"}
  -- - WebSocket: {"channel": "kline.1.BTCUSDT", "reconnect_delay": 5000}
  -- - CSV Import: {"file_format": "ohlcv_v1", "delimiter": ","}
  -- - Backfill: {"batch_size": 1000, "max_concurrent": 5}
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Flags
  is_active BOOLEAN NOT NULL DEFAULT TRUE, -- False if source is deprecated/disabled
  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Constraints
  CONSTRAINT data_sources_code_chk CHECK (code ~ '^[a-z0-9_]+$'),
  CONSTRAINT data_sources_name_chk CHECK (btrim(name) <> ''),
  CONSTRAINT data_sources_precedence_chk CHECK (precedence BETWEEN 1 AND 10)
);

-- ============================================================================
-- Triggers
-- ============================================================================
DROP TRIGGER IF EXISTS data_sources_set_updated_at ON market.data_sources;

CREATE TRIGGER data_sources_set_updated_at BEFORE
UPDATE ON market.data_sources FOR EACH ROW
EXECUTE FUNCTION util.tg_set_updated_at ();

-- ============================================================================
-- Indexes
-- ============================================================================
-- Index for active sources lookup
CREATE INDEX idx_data_sources_active ON market.data_sources (is_active)
WHERE
  is_active;

COMMENT ON INDEX market.idx_data_sources_active IS 'Partial index for finding active data sources';

-- ============================================================================
-- Comments
-- ============================================================================
COMMENT ON TABLE market.data_sources IS 'Registry of data acquisition methods: REST API, WebSocket, backfill, imports';

COMMENT ON COLUMN market.data_sources.code IS 'Machine-readable identifier (e.g., "rest_api", "websocket", "backfill")';

COMMENT ON COLUMN market.data_sources.name IS 'Human-readable name (e.g., "REST API", "WebSocket Stream")';

COMMENT ON COLUMN market.data_sources.precedence IS 'Data quality hierarchy for conflict resolution (lower = higher priority). Single source of truth for upsert merge logic.';

COMMENT ON COLUMN market.data_sources.metadata IS 'JSONB configuration for this source: endpoints, rate limits, batch sizes, etc.';

COMMENT ON COLUMN market.data_sources.is_active IS 'False if this data source is deprecated or temporarily disabled';

-- ============================================================================
-- Seed Data
-- ============================================================================
-- Common data sources for market data ingestion:
INSERT INTO
  market.data_sources (code, name, precedence, metadata)
VALUES
  (
    'websocket',
    'WebSocket Stream',
    1,
    '{"method": "Real-time push", "typical_delay": "<100ms", "use_case": "Live trading, tick data"}'::jsonb
  ),
  (
    'rest_api',
    'REST API',
    2,
    '{"method": "HTTP polling", "typical_delay": "1-60s", "use_case": "Historical data, scheduled updates"}'::jsonb
  ),
  (
    'backfill',
    'Historical Backfill',
    3,
    '{"method": "Batch download", "typical_delay": "N/A", "use_case": "Initial dataset, gap filling"}'::jsonb
  ),
  (
    'csv_import',
    'CSV Import',
    4,
    '{"method": "Manual file upload", "typical_delay": "N/A", "use_case": "External datasets, testing"}'::jsonb
  ),
  (
    'manual',
    'Manual Entry',
    5,
    '{"method": "Direct database insert", "typical_delay": "N/A", "use_case": "Corrections, test data"}'::jsonb
  )
ON CONFLICT (code) DO NOTHING;

-- ============================================================================
-- Example Usage in OHLCV Table
-- ============================================================================
-- In 04_ohlcv.sql, you'll reference this table:
--
-- CREATE TABLE market.ohlcv_1m (
--   ...
--   data_source_id SMALLINT NOT NULL REFERENCES market.data_sources(id),
--   ...
-- );
--
-- This allows queries like:
--
-- -- Find all WebSocket data:
-- SELECT o.*
-- FROM market.ohlcv_1m o
-- JOIN market.data_sources ds ON ds.id = o.data_source_id
-- WHERE ds.code = 'websocket';
--
-- -- Compare data quality by source:
-- SELECT
--   ds.name,
--   COUNT(*) AS candles,
--   COUNT(*) FILTER (WHERE o.trades IS NULL) AS missing_trades
-- FROM market.ohlcv_1m o
-- JOIN market.data_sources ds ON ds.id = o.data_source_id
-- GROUP BY ds.name;
-- ============================================================================
-- ============================================================================
-- Verification Queries
-- ============================================================================
-- List all data sources:
-- SELECT id, code, name, is_active FROM market.data_sources ORDER BY id;
--
-- Check which sources are active:
-- SELECT code, name FROM market.data_sources WHERE is_active;
--
-- Get source configuration:
-- SELECT code, metadata FROM market.data_sources WHERE code = 'rest_api';
-- ============================================================================
