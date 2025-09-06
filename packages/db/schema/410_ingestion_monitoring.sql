-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: market.ingestion_lag, market.gap_rate, market.precedence_distribution views (monitoring)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Ingestion Monitoring Views (ADR-003 § Monitoring)
-- ============================================================================
-- Production observability views for tracking ingestion pipeline health:
-- 1. Ingestion Lag: How fresh is the latest data from each source?
-- 2. Gap Rate: What percentage of expected candles are missing?
-- 3. Precedence Distribution: Which data sources are providing data?
--
-- Design Decisions:
-- - Time-bounded queries (24h window) for performance
-- - JOINs to data_sources for human-readable output
-- - Metrics aligned with ADR-003 acceptance criteria (line 224)
-- - Alert-ready queries with threshold examples
--
-- Usage:
-- - Dashboards: Grafana, custom TUI, web UI
-- - Alerting: Prometheus, PagerDuty, Slack webhooks
-- - Troubleshooting: Identify degraded data sources, backfill priorities
--
-- Related:
-- - ADR-003 § Acceptance Criteria → Monitoring (line 223-225)
-- - ADR-003 § Operational Defaults (line 178-191)
-- - 10_data_quality_views.sql: Candle completeness monitoring
-- ============================================================================
-- ============================================================================
-- 1. Ingestion Lag Metrics
-- ============================================================================
-- Tracks freshness of latest data per data source
-- Metrics:
-- - data_lag: Age of newest candle (now - MAX(time))
-- - ingestion_lag: Processing delay (now - MAX(received_at))
-- - candles_last_hour: Activity indicator
-- - websocket_pct: % of candles from WebSocket source
CREATE VIEW market.ingestion_lag_metrics AS
SELECT
  ds.code AS data_source,
  ds.name AS data_source_name,
  MAX(o.time) AS latest_candle_time,
  NOW() - MAX(o.time) AS data_lag, -- How old is newest data?
  NOW() - MAX(o.received_at) AS ingestion_lag, -- Processing delay
  COUNT(*) FILTER (
    WHERE
      o.time > NOW() - INTERVAL '1 hour'
  ) AS candles_last_hour,
  COUNT(*) FILTER (
    WHERE
      o.precedence = 1
  ) * 100.0 / NULLIF(COUNT(*), 0) AS websocket_pct
FROM
  market.ohlcv_1m o
  JOIN market.data_sources ds ON o.data_source_id = ds.id
WHERE
  o.time > NOW() - INTERVAL '24 hours' -- Performance: recent data only
GROUP BY
  ds.id,
  ds.code,
  ds.name;

COMMENT ON VIEW market.ingestion_lag_metrics IS 'Ingestion lag metrics (ADR-003): freshness of latest data per source. Alert on data_lag > 1h.';

-- ============================================================================
-- 2. Gap Rate Metrics
-- ============================================================================
-- Detects missing candles in the last 24 hours
-- Formula: (expected_count - actual_count) / expected_count * 100
-- Alert threshold: gap_rate_pct > 5 (ADR-003 line 225)
CREATE VIEW market.ingestion_gap_metrics AS
WITH
  expected_candles AS (
    SELECT
      i.id AS instrument_id,
      i.symbol,
      e.code AS exchange_code,
      generate_series(
        DATE_TRUNC('minute', NOW() - INTERVAL '24 hours'),
        DATE_TRUNC('minute', NOW()),
        INTERVAL '1 minute'
      ) AS expected_time
    FROM
      market.instruments i
      JOIN market.exchanges e ON i.exchange_id = e.id
    WHERE
      i.is_active = true
  ),
  actual_candles AS (
    SELECT DISTINCT
      instrument_id,
      time
    FROM
      market.ohlcv_1m
    WHERE
      time > NOW() - INTERVAL '24 hours'
  )
SELECT
  ec.instrument_id,
  ec.symbol,
  ec.exchange_code,
  COUNT(*) AS expected_count,
  COUNT(ac.time) AS actual_count,
  COUNT(*) - COUNT(ac.time) AS gap_count,
  ROUND(
    (COUNT(*) - COUNT(ac.time)) * 100.0 / NULLIF(COUNT(*), 0),
    2
  ) AS gap_rate_pct
FROM
  expected_candles ec
  LEFT JOIN actual_candles ac ON ec.instrument_id = ac.instrument_id
  AND ec.expected_time = ac.time
GROUP BY
  ec.instrument_id,
  ec.symbol,
  ec.exchange_code
HAVING
  COUNT(*) - COUNT(ac.time) > 0 -- Only show instruments with gaps
ORDER BY
  gap_rate_pct DESC;

COMMENT ON VIEW market.ingestion_gap_metrics IS 'Gap rate metrics (ADR-003): missing candles per instrument in last 24h. Alert on gap_rate_pct > 5%.';

-- ============================================================================
-- 3. Precedence Distribution
-- ============================================================================
-- Tracks data source contribution and health
-- Use case: Detect WebSocket downtime (precedence=1 percentage drops)
-- Alert threshold: websocket_pct = 0 for >5 minutes (ADR-003 line 225)
CREATE VIEW market.precedence_distribution AS
SELECT
  ds.code AS data_source,
  ds.name AS data_source_name,
  o.precedence,
  COUNT(*) AS candle_count,
  ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS percentage
FROM
  market.ohlcv_1m o
  JOIN market.data_sources ds ON o.data_source_id = ds.id
WHERE
  o.time > NOW() - INTERVAL '24 hours'
GROUP BY
  ds.code,
  ds.name,
  o.precedence
ORDER BY
  o.precedence,
  ds.code;

COMMENT ON VIEW market.precedence_distribution IS 'Precedence distribution (ADR-003): data source contribution in last 24h. Monitor websocket percentage.';

-- ============================================================================
-- 4. WebSocket Health (Derived View)
-- ============================================================================
-- Simplified view for detecting WebSocket downtime
-- Returns NULL if WebSocket is healthy, non-NULL interval if down
CREATE VIEW market.websocket_health AS
SELECT
  CASE
    WHEN MAX(time) < NOW() - INTERVAL '5 minutes' THEN NOW() - MAX(time)
    ELSE NULL
  END AS downtime_duration
FROM
  market.ohlcv_1m
WHERE
  data_source_id = (
    SELECT
      id
    FROM
      market.data_sources
    WHERE
      code = 'websocket'
  )
  AND time > NOW() - INTERVAL '1 hour';

COMMENT ON VIEW market.websocket_health IS 'WebSocket health check (ADR-003): returns downtime_duration if WebSocket inactive >5min, else NULL.';

-- ============================================================================
-- 5. Compression Statistics
-- ============================================================================
-- Monitors compression status across all OHLCV hypertables
-- Use case: Track compression progress and identify old chunks needing compression
-- Note: Requires TimescaleDB catalog access
CREATE VIEW market.compression_stats AS
SELECT
  ht.hypertable_schema,
  ht.hypertable_name,
  COUNT(ch.chunk_name) AS total_chunks,
  COUNT(ch.chunk_name) FILTER (
    WHERE
      ch.is_compressed = true
  ) AS compressed_chunks,
  COUNT(ch.chunk_name) FILTER (
    WHERE
      ch.is_compressed = false
  ) AS uncompressed_chunks,
  ROUND(
    100.0 * COUNT(ch.chunk_name) FILTER (
      WHERE
        ch.is_compressed = true
    ) / NULLIF(COUNT(ch.chunk_name), 0),
    2
  ) AS compression_pct,
  MIN(ch.range_start) FILTER (
    WHERE
      ch.is_compressed = false
  ) AS oldest_uncompressed_chunk
FROM
  timescaledb_information.hypertables ht
  LEFT JOIN timescaledb_information.chunks ch ON ht.hypertable_schema = ch.hypertable_schema
  AND ht.hypertable_name = ch.hypertable_name
WHERE
  ht.hypertable_schema = 'market'
  AND ht.hypertable_name LIKE 'ohlcv_%'
GROUP BY
  ht.hypertable_schema,
  ht.hypertable_name
ORDER BY
  ht.hypertable_name;

COMMENT ON VIEW market.compression_stats IS 'Compression statistics (ADR-003): tracks compression progress per hypertable and oldest uncompressed chunk.';

-- ============================================================================
-- Alert Queries (Examples)
-- ============================================================================
-- These queries can be used in monitoring systems (Prometheus, Grafana, etc.)
-- Alert: Ingestion lag > 1 hour
-- SELECT * FROM market.ingestion_lag_metrics WHERE data_lag > INTERVAL '1 hour';
-- Alert: Gap rate > 5%
-- SELECT * FROM market.ingestion_gap_metrics WHERE gap_rate_pct > 5;
-- Alert: WebSocket downtime > 5 minutes
-- SELECT * FROM market.websocket_health WHERE downtime_duration IS NOT NULL;
-- Alert: No WebSocket data in last hour (precedence distribution)
-- SELECT * FROM market.precedence_distribution
-- WHERE precedence = 1
--   AND candle_count = 0;
-- Dashboard: Overall ingestion health summary
-- SELECT
--   (SELECT COUNT(*) FROM market.ingestion_lag_metrics WHERE data_lag > INTERVAL '1 hour') AS lag_alerts,
--   (SELECT COUNT(*) FROM market.ingestion_gap_metrics WHERE gap_rate_pct > 5) AS gap_alerts,
--   (SELECT downtime_duration FROM market.websocket_health) AS websocket_downtime,
--   (SELECT SUM(candle_count) FROM market.precedence_distribution WHERE precedence = 1) AS websocket_candles_24h;
-- ============================================================================
-- Performance Notes
-- ============================================================================
-- All views use 24-hour time windows to limit table scans.
-- These regular views are self-updating and zero-maintenance.
--
-- For high-scale deployments (>1M candles/day) where dashboard queries
-- become slow (>1s), see 12_optional_materialized_views.sql for
-- optional materialized view versions with better query performance.
-- ============================================================================
