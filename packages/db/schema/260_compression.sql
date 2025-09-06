-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: Compression policies for ohlcv_1m (>7d chunks compress automatically)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- TimescaleDB Compression Policies
-- ============================================================================
-- This migration configures compression for OHLCV data to reduce storage
-- costs while maintaining or improving query performance for backtesting.
--
-- Compression Benefits:
-- - Storage: 90-95% reduction in disk usage
-- - Query Speed: Often FASTER for analytical queries (less I/O)
-- - Cost: Significant savings on cloud storage
--
-- Compression Trade-offs:
-- - Write Speed: Compressed chunks are slower to INSERT into
--   (mitigated by only compressing old data)
-- - UPDATE/DELETE: More expensive on compressed chunks
--   (acceptable since historical data is append-only)
--
-- Design Decisions:
-- - Compression Age: 7 days
--   Recent data (last 7 days) kept uncompressed for:
--   - Fast live data ingestion
--   - Quick updates/corrections
--   - Recent analysis without decompression overhead
--   Historical data (>7 days) compressed for storage savings
--
-- - Segment By: instrument_id
--   Each instrument's data compressed separately. Enables:
--   - Chunk skipping: Query "WHERE instrument_id = X" can skip entire
--     compressed chunks without decompression
--   - Parallel decompression: Multiple instruments can decompress in parallel
--
-- - Order By: time DESC
--   TimescaleDB stores min/max metadata for ordered columns. Enables:
--   - Time-range filtering: "WHERE time BETWEEN X AND Y" can skip chunks
--     without decompression using metadata
--   - DESC ordering: Matches typical access pattern (recent data first)
--
-- - Compression Algorithm: Columnar format with type-specific compression
--   - Timestamps: Delta-of-delta encoding
--   - Prices: Gorilla compression (optimized for floats)
--   - Volume: Run-length encoding
--   Results in 90-95% compression ratio for OHLCV data
--
-- Pattern References:
-- - TimescaleDB compression best practices
-- - Financial time-series storage optimization
-- - Typical backtesting query patterns (sequential scans over time ranges)
-- ============================================================================
-- ============================================================================
-- Enable Compression on ohlcv_1m
-- ============================================================================
-- Configure compression settings but don't compress existing data yet
-- Compression happens automatically via policy (defined below)
ALTER TABLE market.ohlcv_1m
SET
  (
    -- Enable compression
    timescaledb.compress,
    -- Segment by instrument: each instrument compressed separately
    -- This is CRITICAL for query performance - allows chunk skipping
    timescaledb.compress_segmentby = 'instrument_id',
    -- Order by time descending: enables time-range filtering via metadata
    -- DESC matches typical access pattern (recent data accessed more often)
    timescaledb.compress_orderby = 'time DESC'
  );

-- ============================================================================
-- Add Compression Policy for ohlcv_1m
-- ============================================================================
-- Automatically compress chunks older than 7 days
-- Runs as a background job, doesn't block writes
SELECT
  add_compression_policy (
    'market.ohlcv_1m',
    compress_after => INTERVAL '7 days',
    if_not_exists => TRUE
  );

COMMENT ON TABLE market.ohlcv_1m IS 'OHLCV 1m data. Compressed after 7 days. segmentby=instrument_id, orderby=time DESC';

-- ============================================================================
-- Optional: Compression for Continuous Aggregates
-- ============================================================================
-- Daily aggregates can also be compressed for very long-term storage
-- Usually not necessary since they're already small, but can save additional
-- space for multi-year datasets.
--
-- Uncomment if you have >5 years of data per instrument:
-- Compress daily aggregates after 90 days
-- ALTER TABLE market.ohlcv_1d SET (
--   timescaledb.compress,
--   timescaledb.compress_segmentby = 'instrument_id',
--   timescaledb.compress_orderby = 'time DESC'
-- );
--
-- SELECT add_compression_policy(
--   'market.ohlcv_1d',
--   compress_after => INTERVAL '90 days',
--   if_not_exists => TRUE
-- );
-- ============================================================================
-- Verify Compression Status
-- ============================================================================
-- Use these queries to monitor compression effectiveness:
--
-- Check compression status for all hypertables:
-- SELECT
--   hypertable_schema,
--   hypertable_name,
--   COUNT(*) AS total_chunks,
--   COUNT(*) FILTER (WHERE is_compressed = true) AS compressed_chunks,
--   COUNT(*) FILTER (WHERE is_compressed = false) AS uncompressed_chunks,
--   ROUND(100.0 * COUNT(*) FILTER (WHERE is_compressed = true) / NULLIF(COUNT(*), 0), 1) AS compression_pct
-- FROM timescaledb_information.chunks
-- WHERE hypertable_schema = 'market'
-- GROUP BY hypertable_schema, hypertable_name
-- ORDER BY hypertable_name;
--
-- Check which chunks are compressed:
-- SELECT
--   chunk_schema || '.' || chunk_name AS chunk,
--   range_start,
--   range_end,
--   is_compressed,
--   pg_size_pretty(pg_total_relation_size(format('%I.%I', chunk_schema, chunk_name)::regclass)) AS size
-- FROM timescaledb_information.chunks
-- WHERE hypertable_name = 'ohlcv_1m'
-- ORDER BY range_start DESC
-- LIMIT 20;
--
-- Manually compress a specific chunk (for testing):
-- SELECT compress_chunk('_timescaledb_internal._hyper_1_2_chunk');
--
-- Manually decompress a chunk (if needed for updates):
-- SELECT decompress_chunk('_timescaledb_internal._hyper_1_2_chunk');
-- ============================================================================
-- ============================================================================
-- Performance Notes
-- ============================================================================
-- Compression works BEST for these query patterns (typical backtesting):
-- ✅ SELECT * FROM ohlcv_1m WHERE instrument_id = X AND time BETWEEN Y AND Z
-- ✅ SELECT close FROM ohlcv_1m WHERE instrument_id = X AND time > Y
-- ✅ SELECT time, close, volume FROM ohlcv_1m WHERE instrument_id IN (X,Y,Z)
--
-- Compression may be SLOWER for these patterns:
-- ⚠️ UPDATE ohlcv_1m SET close = X WHERE ... (requires decompression)
-- ⚠️ DELETE FROM ohlcv_1m WHERE ... (requires decompression)
-- ⚠️ SELECT * FROM ohlcv_1m WHERE metadata->>'key' = 'value' (JSON filtering)
--
-- For EdgeHog's backtesting use case, we primarily do:
-- - Bulk inserts (uncompressed chunks)
-- - Sequential reads by instrument + time range (compressed chunks)
-- Therefore compression is IDEAL for this workload.
-- ============================================================================
