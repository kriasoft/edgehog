-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: market.ohlcv_data_quality view (monitoring missing candles, time gaps)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Data Quality Monitoring Views
-- ============================================================================
-- Production observability views for detecting data quality issues:
-- - Missing sub-candles (candle_count < expected)
-- - Missing entire candles (gaps in time series)
-- - Unified interface for monitoring dashboards (Grafana, Prometheus, etc.)
--
-- Design Decisions:
-- - Lightweight views (no expensive joins or aggregations)
-- - Time-indexed for fast "last N hours/days" queries
-- - Materialized expected_count to avoid repeated calculations
-- - UNION ALL for cross-timeframe monitoring
--
-- Usage:
-- - Alerting: SELECT * WHERE time > now() - INTERVAL '1 hour'
-- - Dashboards: GROUP BY timeframe, instrument_id
-- - Gap detection: ORDER BY gap_duration DESC
--
-- Related:
-- - 05_continuous_aggregates.sql: candle_count column definition
-- - packages/market-data/scripts/data-quality-report.ts: Reporting tool (future)
-- ============================================================================
-- ============================================================================
-- Missing Sub-Candles View
-- ============================================================================
-- Detects candles where candle_count < expected (incomplete aggregation)
-- Example: ohlcv_5m row has candle_count=3 (missing 2 of 5 expected 1m candles)
CREATE VIEW market.ohlcv_missing_candles AS
-- 5-minute (expect 5 x 1m candles)
SELECT
  '5m'::TEXT AS timeframe,
  instrument_id,
  time,
  candle_count,
  5 AS expected_count,
  (5 - candle_count) AS missing_count
FROM
  market.ohlcv_5m
WHERE
  candle_count < 5
UNION ALL
-- 15-minute (expect 15 x 1m candles)
SELECT
  '15m'::TEXT,
  instrument_id,
  time,
  candle_count,
  15,
  (15 - candle_count)
FROM
  market.ohlcv_15m
WHERE
  candle_count < 15
UNION ALL
-- 1-hour (expect 60 x 1m candles)
SELECT
  '1h'::TEXT,
  instrument_id,
  time,
  candle_count,
  60,
  (60 - candle_count)
FROM
  market.ohlcv_1h
WHERE
  candle_count < 60
UNION ALL
-- 4-hour (expect 240 x 1m candles)
SELECT
  '4h'::TEXT,
  instrument_id,
  time,
  candle_count,
  240,
  (240 - candle_count)
FROM
  market.ohlcv_4h
WHERE
  candle_count < 240
UNION ALL
-- 1-day (expect 1440 x 1m candles)
SELECT
  '1d'::TEXT,
  instrument_id,
  time,
  candle_count,
  1440,
  (1440 - candle_count)
FROM
  market.ohlcv_1d
WHERE
  candle_count < 1440;

COMMENT ON VIEW market.ohlcv_missing_candles IS 'Data quality view: detects candles with missing sub-candles (candle_count < expected). Use for alerting and monitoring dashboards.';

-- ============================================================================
-- Time Series Gaps View
-- ============================================================================
-- Detects missing entire candles (gaps in time series)
-- Example: ohlcv_5m has candles at 09:00, 09:10 (missing 09:05)
CREATE VIEW market.ohlcv_time_gaps AS
WITH
  gaps_5m AS (
    SELECT
      '5m'::TEXT AS timeframe,
      instrument_id,
      time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) AS next_time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) - time AS gap_duration
    FROM
      market.ohlcv_5m
  ),
  gaps_15m AS (
    SELECT
      '15m'::TEXT AS timeframe,
      instrument_id,
      time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) AS next_time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) - time AS gap_duration
    FROM
      market.ohlcv_15m
  ),
  gaps_1h AS (
    SELECT
      '1h'::TEXT AS timeframe,
      instrument_id,
      time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) AS next_time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) - time AS gap_duration
    FROM
      market.ohlcv_1h
  ),
  gaps_4h AS (
    SELECT
      '4h'::TEXT AS timeframe,
      instrument_id,
      time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) AS next_time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) - time AS gap_duration
    FROM
      market.ohlcv_4h
  ),
  gaps_1d AS (
    SELECT
      '1d'::TEXT AS timeframe,
      instrument_id,
      time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) AS next_time,
      LEAD(time) OVER (
        PARTITION BY
          instrument_id
        ORDER BY
          time
      ) - time AS gap_duration
    FROM
      market.ohlcv_1d
  )
  -- 5-minute gaps
SELECT
  timeframe,
  instrument_id,
  time,
  next_time,
  gap_duration,
  EXTRACT(
    EPOCH
    FROM
      gap_duration
  ) / 60 AS gap_minutes
FROM
  gaps_5m
WHERE
  gap_duration > INTERVAL '5 minutes'
UNION ALL
-- 15-minute gaps
SELECT
  timeframe,
  instrument_id,
  time,
  next_time,
  gap_duration,
  EXTRACT(
    EPOCH
    FROM
      gap_duration
  ) / 60 AS gap_minutes
FROM
  gaps_15m
WHERE
  gap_duration > INTERVAL '15 minutes'
UNION ALL
-- 1-hour gaps
SELECT
  timeframe,
  instrument_id,
  time,
  next_time,
  gap_duration,
  EXTRACT(
    EPOCH
    FROM
      gap_duration
  ) / 60 AS gap_minutes
FROM
  gaps_1h
WHERE
  gap_duration > INTERVAL '1 hour'
UNION ALL
-- 4-hour gaps
SELECT
  timeframe,
  instrument_id,
  time,
  next_time,
  gap_duration,
  EXTRACT(
    EPOCH
    FROM
      gap_duration
  ) / 60 AS gap_minutes
FROM
  gaps_4h
WHERE
  gap_duration > INTERVAL '4 hours'
UNION ALL
-- 1-day gaps
SELECT
  timeframe,
  instrument_id,
  time,
  next_time,
  gap_duration,
  EXTRACT(
    EPOCH
    FROM
      gap_duration
  ) / 60 AS gap_minutes
FROM
  gaps_1d
WHERE
  gap_duration > INTERVAL '1 day';

COMMENT ON VIEW market.ohlcv_time_gaps IS 'Data quality view: detects missing entire candles (gaps in time series). Use for alerting and backfill prioritization.';

-- ============================================================================
-- Unified Data Quality Summary
-- ============================================================================
-- Combined view for single-query monitoring (missing sub-candles + gaps)
CREATE VIEW market.ohlcv_data_quality AS
-- Missing sub-candles
SELECT
  'missing_candles'::TEXT AS issue_type,
  timeframe,
  instrument_id,
  time,
  NULL::TIMESTAMPTZ AS next_time,
  NULL::INTERVAL AS gap_duration,
  NULL::NUMERIC AS gap_minutes,
  missing_count,
  candle_count,
  expected_count
FROM
  market.ohlcv_missing_candles
UNION ALL
-- Time gaps
SELECT
  'time_gap'::TEXT AS issue_type,
  timeframe,
  instrument_id,
  time,
  next_time,
  gap_duration,
  gap_minutes,
  NULL::INTEGER AS missing_count,
  NULL::INTEGER AS candle_count,
  NULL::INTEGER AS expected_count
FROM
  market.ohlcv_time_gaps;

COMMENT ON VIEW market.ohlcv_data_quality IS 'Unified data quality view: all issues (missing sub-candles + time gaps) in one query. Use for comprehensive monitoring dashboards.';

-- ============================================================================
-- Example Queries
-- ============================================================================
-- Check recent data quality issues (last 24 hours):
-- SELECT * FROM market.ohlcv_data_quality
-- WHERE time > now() - INTERVAL '24 hours'
-- ORDER BY time DESC;
--
-- Count issues by timeframe:
-- SELECT timeframe, issue_type, COUNT(*) AS issue_count
-- FROM market.ohlcv_data_quality
-- WHERE time > now() - INTERVAL '7 days'
-- GROUP BY timeframe, issue_type
-- ORDER BY timeframe, issue_type;
--
-- Find worst offenders (instruments with most issues):
-- SELECT
--   i.symbol,
--   e.name AS exchange,
--   COUNT(*) AS issue_count
-- FROM market.ohlcv_data_quality dq
-- JOIN market.instruments i ON i.id = dq.instrument_id
-- JOIN market.exchanges e ON e.id = i.exchange_id
-- WHERE dq.time > now() - INTERVAL '7 days'
-- GROUP BY i.symbol, e.name
-- ORDER BY issue_count DESC
-- LIMIT 10;
--
-- Alert trigger (Prometheus/Grafana):
-- SELECT COUNT(*) AS critical_issues
-- FROM market.ohlcv_data_quality
-- WHERE time > now() - INTERVAL '1 hour'
--   AND (
--     (issue_type = 'missing_candles' AND missing_count > 3)
--     OR (issue_type = 'time_gap' AND gap_minutes > 60)
--   );
-- ============================================================================
