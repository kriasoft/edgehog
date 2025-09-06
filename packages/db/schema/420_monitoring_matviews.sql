-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: Materialized view versions of 410_ingestion_monitoring.sql (for high-volume deploys)
-- Optional: YES
-- Re-run safe: YES
--
-- ============================================================================
-- OPTIONAL: Materialized Monitoring Views for High-Scale Deployments
-- ============================================================================
-- This file is OPTIONAL and should only be used when:
--   1. Ingesting >1M candles/day, AND
--   2. Dashboard queries from 11_ingestion_monitoring.sql are slow (>1s)
--
-- DO NOT use this file if:
--   - You're just getting started with EdgeHog
--   - Regular views are fast enough for your use case
--   - You want real-time data without refresh delays
--
-- Trade-offs of materialized views:
--   ✓ 10-100x faster queries
--   ✓ Safe for high-frequency dashboard polling
--   ✗ Data staleness (5-minute refresh lag)
--   ✗ Requires refresh management (pg_cron or manual)
--   ✗ Additional storage overhead (~1-5MB)
--
-- To use this optimization:
--   1. Run this migration after 11_ingestion_monitoring.sql
--   2. Set up automatic refresh (see "Refresh Setup" section below)
--   3. Update queries to use *_mv views instead of regular views
--   4. Monitor the refreshed_at column to track staleness
--
-- Related:
--   - 11_ingestion_monitoring.sql: Regular view definitions (default)
--   - ADR-003 § Performance Mitigations
-- ============================================================================
-- ============================================================================
-- 1. Materialized Ingestion Lag Metrics
-- ============================================================================
CREATE MATERIALIZED VIEW market.ingestion_lag_metrics_mv AS
SELECT
  ds.code AS data_source,
  ds.name AS data_source_name,
  MAX(o.time) AS latest_candle_time,
  NOW() - MAX(o.time) AS data_lag,
  NOW() - MAX(o.received_at) AS ingestion_lag,
  COUNT(*) FILTER (
    WHERE
      o.time > NOW() - INTERVAL '1 hour'
  ) AS candles_last_hour,
  COUNT(*) FILTER (
    WHERE
      o.precedence = 1
  ) * 100.0 / NULLIF(COUNT(*), 0) AS websocket_pct,
  NOW() AS refreshed_at -- Track staleness
FROM
  market.ohlcv_1m o
  JOIN market.data_sources ds ON o.data_source_id = ds.id
WHERE
  o.time > NOW() - INTERVAL '24 hours'
GROUP BY
  ds.id,
  ds.code,
  ds.name;

CREATE INDEX idx_ingestion_lag_mv_source ON market.ingestion_lag_metrics_mv (data_source);

COMMENT ON MATERIALIZED VIEW market.ingestion_lag_metrics_mv IS 'Materialized ingestion lag metrics (refreshed every 5 minutes). Use for high-frequency polling. Check refreshed_at for staleness.';

-- ============================================================================
-- 2. Materialized Gap Rate Metrics
-- ============================================================================
CREATE MATERIALIZED VIEW market.ingestion_gap_metrics_mv AS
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
  ) AS gap_rate_pct,
  NOW() AS refreshed_at
FROM
  expected_candles ec
  LEFT JOIN actual_candles ac ON ec.instrument_id = ac.instrument_id
  AND ec.expected_time = ac.time
GROUP BY
  ec.instrument_id,
  ec.symbol,
  ec.exchange_code
HAVING
  COUNT(*) - COUNT(ac.time) > 0
ORDER BY
  gap_rate_pct DESC;

CREATE INDEX idx_ingestion_gap_mv_instrument ON market.ingestion_gap_metrics_mv (instrument_id);

CREATE INDEX idx_ingestion_gap_mv_gap_rate ON market.ingestion_gap_metrics_mv (gap_rate_pct DESC);

COMMENT ON MATERIALIZED VIEW market.ingestion_gap_metrics_mv IS 'Materialized gap rate metrics (refreshed every 5 minutes). Use for alert dashboards. Check refreshed_at for staleness.';

-- ============================================================================
-- 3. Materialized Precedence Distribution
-- ============================================================================
CREATE MATERIALIZED VIEW market.precedence_distribution_mv AS
SELECT
  ds.code AS data_source,
  ds.name AS data_source_name,
  o.precedence,
  COUNT(*) AS candle_count,
  ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) AS percentage,
  NOW() AS refreshed_at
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

CREATE INDEX idx_precedence_dist_mv_precedence ON market.precedence_distribution_mv (precedence);

COMMENT ON MATERIALIZED VIEW market.precedence_distribution_mv IS 'Materialized precedence distribution (refreshed every 5 minutes). Monitor WebSocket health. Check refreshed_at for staleness.';

-- ============================================================================
-- Refresh Setup
-- ============================================================================
-- Materialized views require periodic refresh. Choose one option below:
-- OPTION 1: PostgreSQL pg_cron (recommended for production)
-- Install: CREATE EXTENSION pg_cron;
-- Then run:
--
-- SELECT cron.schedule('refresh_ingestion_monitoring', '*/5 * * * *',
--   $$
--   REFRESH MATERIALIZED VIEW CONCURRENTLY market.ingestion_lag_metrics_mv;
--   REFRESH MATERIALIZED VIEW CONCURRENTLY market.ingestion_gap_metrics_mv;
--   REFRESH MATERIALIZED VIEW CONCURRENTLY market.precedence_distribution_mv;
--   $$
-- );
-- OPTION 2: System cron (alternative)
-- Add to crontab:
-- */5 * * * * psql -d edgehog -c "SELECT market.refresh_ingestion_monitoring_views();"
-- OPTION 3: Manual refresh (development/testing only)
-- Run when needed:
-- SELECT market.refresh_ingestion_monitoring_views();
-- ============================================================================
-- Helper Function: Refresh All Views
-- ============================================================================
CREATE OR REPLACE FUNCTION market.refresh_ingestion_monitoring_views () RETURNS TABLE (view_name TEXT, refresh_duration INTERVAL) AS $$
DECLARE
  start_time TIMESTAMPTZ;
BEGIN
  -- Refresh ingestion_lag_metrics_mv
  start_time := clock_timestamp();
  REFRESH MATERIALIZED VIEW CONCURRENTLY market.ingestion_lag_metrics_mv;
  view_name := 'ingestion_lag_metrics_mv';
  refresh_duration := clock_timestamp() - start_time;
  RETURN NEXT;

  -- Refresh ingestion_gap_metrics_mv
  start_time := clock_timestamp();
  REFRESH MATERIALIZED VIEW CONCURRENTLY market.ingestion_gap_metrics_mv;
  view_name := 'ingestion_gap_metrics_mv';
  refresh_duration := clock_timestamp() - start_time;
  RETURN NEXT;

  -- Refresh precedence_distribution_mv
  start_time := clock_timestamp();
  REFRESH MATERIALIZED VIEW CONCURRENTLY market.precedence_distribution_mv;
  view_name := 'precedence_distribution_mv';
  refresh_duration := clock_timestamp() - start_time;
  RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION market.refresh_ingestion_monitoring_views IS 'Refreshes all ingestion monitoring materialized views. Run every 5 minutes via pg_cron or system cron.';

-- ============================================================================
-- Usage Examples
-- ============================================================================
-- Query materialized views (same API as regular views, just add _mv suffix):
-- SELECT * FROM market.ingestion_lag_metrics_mv WHERE data_lag > INTERVAL '1 hour';
-- SELECT * FROM market.ingestion_gap_metrics_mv WHERE gap_rate_pct > 5;
-- SELECT * FROM market.precedence_distribution_mv WHERE precedence = 1;
-- Check staleness:
-- SELECT refreshed_at, NOW() - refreshed_at AS staleness
-- FROM market.ingestion_lag_metrics_mv LIMIT 1;
-- Manual refresh with timing:
-- SELECT * FROM market.refresh_ingestion_monitoring_views();
-- ============================================================================
-- Rollback Instructions
-- ============================================================================
-- To revert to regular views:
--   1. Stop the refresh schedule (pg_cron or cron job)
--   2. Update application to use regular views (remove _mv suffix)
--   3. Optionally drop materialized views to free storage:
--
-- DROP MATERIALIZED VIEW market.ingestion_lag_metrics_mv CASCADE;
-- DROP MATERIALIZED VIEW market.ingestion_gap_metrics_mv CASCADE;
-- DROP MATERIALIZED VIEW market.precedence_distribution_mv CASCADE;
-- DROP FUNCTION market.refresh_ingestion_monitoring_views();
-- ============================================================================
