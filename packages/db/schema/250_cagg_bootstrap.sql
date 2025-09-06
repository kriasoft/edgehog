-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: Populated CAGG views for last 7 days + refresh policies (72h mutable window)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Bootstrap Continuous Aggregates (Initial Data Population)
-- ============================================================================
-- This migration populates the continuous aggregates created in
-- 05_continuous_aggregates.sql with initial data.
--
-- Strategy:
-- 1. Refresh last 7 days immediately (fast, needed for live trading)
-- 2. Install refresh policies for ongoing automatic updates
-- 3. Historical backfills beyond 7 days handled by separate backfill script
--
-- Rationale:
-- - WITH NO DATA in 05_continuous_aggregates.sql avoids blocking migrations
--   on large datasets (millions of rows can take minutes/hours to materialize)
-- - Bootstrap focuses on recent data (7 days) to unblock live trading quickly
-- - Historical backfills can run during off-peak hours via backfill script
-- - Refresh policies ensure continuous updates going forward
--
-- Related:
-- - 05_continuous_aggregates.sql: View definitions (created WITH NO DATA)
-- - packages/market-data/scripts/backfill-caggs.ts: Historical backfill tool
-- ============================================================================
-- ============================================================================
-- Bootstrap: Populate Last 7 Days
-- ============================================================================
-- Populate recent data for all timeframes (fast, typically completes in seconds)
-- This ensures live trading functionality is immediately available
DO $$
DECLARE
  v_start TIMESTAMPTZ := now() - INTERVAL '7 days';
  v_end TIMESTAMPTZ := now();
BEGIN
  -- Only refresh if there's data in the base table
  IF EXISTS (SELECT 1 FROM market.ohlcv_1m LIMIT 1) THEN
    RAISE NOTICE 'Bootstrapping continuous aggregates (last 7 days)...';

    CALL refresh_continuous_aggregate('market.ohlcv_5m', v_start, v_end);
    RAISE NOTICE '  ✓ ohlcv_5m refreshed';

    CALL refresh_continuous_aggregate('market.ohlcv_15m', v_start, v_end);
    RAISE NOTICE '  ✓ ohlcv_15m refreshed';

    CALL refresh_continuous_aggregate('market.ohlcv_1h', v_start, v_end);
    RAISE NOTICE '  ✓ ohlcv_1h refreshed';

    CALL refresh_continuous_aggregate('market.ohlcv_4h', v_start, v_end);
    RAISE NOTICE '  ✓ ohlcv_4h refreshed';

    CALL refresh_continuous_aggregate('market.ohlcv_1d', v_start, v_end);
    RAISE NOTICE '  ✓ ohlcv_1d refreshed';

    RAISE NOTICE 'Bootstrap complete. Historical backfills can be run via backfill-caggs.ts';
  ELSE
    RAISE NOTICE 'Skipping bootstrap: ohlcv_1m table is empty (run after data ingestion)';
  END IF;
END;
$$;

-- ============================================================================
-- Install Refresh Policies (Ongoing Automatic Updates)
-- ============================================================================
-- These policies keep aggregates up-to-date as new 1m data arrives
--
-- IMPORTANT: start_offset must cover the full 72-hour mutable window (ADR-003)
-- to ensure late corrections propagate to continuous aggregates.
--
-- Rationale:
-- - ADR-003 defines 72h mutable window for exchange corrections
-- - If start_offset < 72h, corrections arriving after the offset won't refresh
-- - Example: With start_offset=2h on ohlcv_5m, a correction at time T-6h
--   won't trigger a refresh, leaving stale data in the aggregate
-- - Setting start_offset ≥ 72h ensures all corrections within the mutable
--   window are captured by the refresh policy
--
-- Trade-off:
-- - Larger refresh windows = more data to reprocess on each refresh
-- - For high-frequency timeframes (5m, 15m), this means refreshing 72h of data
-- - TimescaleDB continuous aggregates are optimized for this pattern
-- - Alternative: Manual refresh triggers on specific correction detection
--   (not implemented, adds complexity, harder to reason about correctness)
-- 5-minute: refresh last 72 hours every 5 minutes
-- Covers full mutable window to capture all late corrections
SELECT
  add_continuous_aggregate_policy (
    'market.ohlcv_5m',
    start_offset => INTERVAL '72 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '5 minutes',
    if_not_exists => TRUE
  );

-- 15-minute: refresh last 72 hours every 15 minutes
SELECT
  add_continuous_aggregate_policy (
    'market.ohlcv_15m',
    start_offset => INTERVAL '72 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '15 minutes',
    if_not_exists => TRUE
  );

-- 1-hour: refresh last 72 hours every hour
SELECT
  add_continuous_aggregate_policy (
    'market.ohlcv_1h',
    start_offset => INTERVAL '72 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '1 hour',
    if_not_exists => TRUE
  );

-- 4-hour: refresh last 72 hours every 4 hours
SELECT
  add_continuous_aggregate_policy (
    'market.ohlcv_4h',
    start_offset => INTERVAL '72 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '4 hours',
    if_not_exists => TRUE
  );

-- 1-day: refresh last 7 days daily
-- Keep 7-day window for 1d timeframe (less sensitive to intra-day corrections)
SELECT
  add_continuous_aggregate_policy (
    'market.ohlcv_1d',
    start_offset => INTERVAL '7 days',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '1 day',
    if_not_exists => TRUE
  );

-- ============================================================================
-- Usage Notes
-- ============================================================================
-- To manually refresh a specific time range:
-- CALL refresh_continuous_aggregate('market.ohlcv_5m',
--   '2024-01-01'::timestamptz, '2024-12-31'::timestamptz);
--
-- To check refresh policy status:
-- SELECT * FROM timescaledb_information.jobs
-- WHERE proc_name = 'policy_refresh_continuous_aggregate';
--
-- To backfill all historical data:
-- bun run packages/market-data/scripts/backfill-caggs.ts
-- ============================================================================
