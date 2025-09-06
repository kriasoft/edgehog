-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: market.ohlcv_1m_upsert() canonical ingestion function (ADR-003 merge semantics)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Ingestion Upsert Function (ADR-003: Normative Contract)
-- ============================================================================
-- Minimal SQL function implementing ONLY core merge semantics (ADR-003 §4).
-- Business logic (mutable window, validation) enforced in application layer.
--
-- Design Decisions:
-- - **Minimal Scope**: Pure merge logic only (no window checks, no validation)
--   Rationale: Preserves composability; allows optional bypass for historical fixes
--
-- - **Data Source by Code**: Accepts `code` string, not `id` integer
--   Rationale: Resilient to schema migrations/re-seeding
--
-- - **Precedence-Based Conflict Resolution**: Lower precedence value = higher priority
--   WebSocket=1 > REST API=2 > Backfill=3 > CSV Import=4 > Manual=5
--   Valid range: 1-10 (enforced via market.data_sources CHECK constraint)
--
-- - **Deterministic Merge** (ADR-003 §4):
--   - open → NEVER UPDATED (first-writer-wins, candle open price is immutable)
--   - high → max(all sources)
--   - low → min(all sources)
--   - volume → max(all sources)  -- exchanges may report partial volumes
--   - close → from highest-precedence source (lowest precedence value)
--   - precedence, data_source_id, received_at → from highest-precedence source
--   - trades → first non-NULL value (prefer existing if incoming is NULL)
--   - metadata → JSON merge (incoming keys append/overwrite)
--
-- Related:
-- - ADR-003: Market Data Ingestion Pipeline
-- - 03_data_sources.sql: Data source codes (websocket, rest_api, backfill, ...)
-- - 04_ohlcv.sql: OHLCV table definition
-- ============================================================================
CREATE OR REPLACE FUNCTION market.ohlcv_1m_upsert (
  p_time TIMESTAMPTZ, -- Candle open time (UTC)
  p_instrument_id INTEGER, -- Instrument identifier from market.instruments
  p_open NUMERIC, -- Opening price (never updated after first write)
  p_high NUMERIC, -- Highest price in period
  p_low NUMERIC, -- Lowest price in period
  p_close NUMERIC, -- Closing price (precedence-based)
  p_volume NUMERIC, -- Trading volume in base currency
  p_data_source_code TEXT, -- Data source code (e.g., 'websocket', 'rest_api', 'backfill')
  p_trades INTEGER DEFAULT NULL, -- Number of trades (optional)
  p_metadata JSONB DEFAULT '{}'::jsonb -- Additional metadata (JSON merged on conflict)
) RETURNS VOID AS $$
DECLARE
  v_data_source_id SMALLINT;
  v_precedence SMALLINT;
BEGIN
  -- Resolve data source by code and fetch its precedence (single source of truth)
  SELECT id, precedence INTO v_data_source_id, v_precedence
  FROM market.data_sources
  WHERE code = p_data_source_code;

  IF v_data_source_id IS NULL THEN
    RAISE EXCEPTION 'Unknown data source code: %. Valid codes: websocket, rest_api, backfill, csv_import, manual', p_data_source_code
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Core merge logic (ADR-003 §4)
  -- NO validation or window checks (application-layer responsibility)
  INSERT INTO market.ohlcv_1m (
    time, instrument_id, open, high, low, close, volume,
    data_source_id, received_at, precedence, trades, metadata
  ) VALUES (
    p_time, p_instrument_id, p_open, p_high, p_low, p_close, p_volume,
    v_data_source_id, now(), v_precedence, p_trades, p_metadata
  )
  ON CONFLICT (instrument_id, time) DO UPDATE SET
    -- OHLCV merge: open never updated (first-writer-wins), max high, min low, max volume
    high = GREATEST(EXCLUDED.high, ohlcv_1m.high),
    low = LEAST(EXCLUDED.low, ohlcv_1m.low),
    volume = GREATEST(EXCLUDED.volume, ohlcv_1m.volume),

    -- Precedence-based fields: prefer highest precedence (lowest value)
    close = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
                 THEN EXCLUDED.close ELSE ohlcv_1m.close END,
    precedence = LEAST(EXCLUDED.precedence, ohlcv_1m.precedence),
    received_at = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
                       THEN EXCLUDED.received_at ELSE ohlcv_1m.received_at END,
    data_source_id = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
                          THEN EXCLUDED.data_source_id ELSE ohlcv_1m.data_source_id END,

    -- Optional fields: prefer existing non-NULL, then merge
    trades = COALESCE(ohlcv_1m.trades, EXCLUDED.trades),
    metadata = ohlcv_1m.metadata || EXCLUDED.metadata;  -- JSON merge (incoming overwrites)
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION market.ohlcv_1m_upsert IS 'Canonical OHLCV ingestion function (ADR-003). All ingestion code MUST use this function to ensure deterministic merge semantics.';

-- ============================================================================
-- Example Usage (Canonical Reference - Single Source of Truth)
-- ============================================================================
-- This section contains the authoritative examples of OHLCV upsert behavior.
-- All other schema files reference this file for merge semantics examples.
--
-- Example 1: WebSocket ingestion (highest precedence)
-- ----------------------------------------------------------------------------
-- SELECT market.ohlcv_1m_upsert(
--   '2024-01-01 09:30:00+00'::timestamptz,  -- time
--   123,                                     -- instrument_id
--   100.0, 102.5, 99.5, 101.0, 5000.0,      -- open, high, low, close, volume
--   'websocket',                             -- data_source_code (precedence=1, derived from data_sources table)
--   42,                                      -- trades (optional)
--   '{"exchange_timestamp": "2024-01-01T09:30:00.123Z"}'::jsonb  -- metadata
-- );
--
-- Example 2: REST API correction (medium precedence)
-- ----------------------------------------------------------------------------
-- SELECT market.ohlcv_1m_upsert(
--   '2024-01-01 09:30:00+00'::timestamptz,
--   123,
--   100.0, 103.0, 99.0, 101.5, 5100.0,      -- Corrected OHLCV
--   'rest_api',                              -- data_source_code (precedence=2, derived from data_sources table)
--   NULL,                                    -- trades (not provided)
--   '{}'::jsonb
-- );
--
-- Result after Example 2:
--   high=103.0 (max of 102.5 and 103.0)
--   low=99.0 (min of 99.5 and 99.0)
--   volume=5100.0 (max of 5000.0 and 5100.0)
--   close=101.0 (from WebSocket, precedence=1 wins over REST precedence=2)
--   trades=42 (from WebSocket, REST had NULL)
--   precedence=1 (kept highest priority source)
--
-- Example 3: Backfill data (lowest precedence, won't overwrite existing)
-- ----------------------------------------------------------------------------
-- SELECT market.ohlcv_1m_upsert(
--   '2024-01-01 09:30:00+00'::timestamptz,
--   123,
--   100.0, 104.0, 98.0, 102.0, 6000.0,      -- Historical data
--   'backfill',                              -- data_source_code (precedence=3, derived from data_sources table)
--   50,
--   '{}'::jsonb
-- );
--
-- Result after Example 3:
--   high=104.0 (max of 103.0 and 104.0 - always take max regardless of precedence)
--   low=98.0 (min of 99.0 and 98.0 - always take min regardless of precedence)
--   volume=6000.0 (max of 5100.0 and 6000.0 - always take max regardless of precedence)
--   close=101.0 (STILL from WebSocket, precedence=1 beats backfill's precedence=3)
--   trades=42 (STILL from WebSocket, existing non-NULL beats new value)
--   precedence=1 (STILL highest priority source)
--
-- Example 4: Batch insert with raw SQL (bypasses function, use for bulk imports)
-- ----------------------------------------------------------------------------
-- INSERT INTO market.ohlcv_1m (
--   time, instrument_id, open, high, low, close, volume,
--   data_source_id, received_at, precedence, trades, metadata
-- ) VALUES
--   ('2024-01-01 09:31:00+00', 123, 101.0, 102.0, 100.5, 101.5, 3000.0, 1, now(), 1, 30, '{}'::jsonb),
--   ('2024-01-01 09:32:00+00', 123, 101.5, 103.0, 101.0, 102.5, 4000.0, 1, now(), 1, 35, '{}'::jsonb)
-- ON CONFLICT (instrument_id, time) DO UPDATE SET
--   high = GREATEST(EXCLUDED.high, ohlcv_1m.high),
--   low = LEAST(EXCLUDED.low, ohlcv_1m.low),
--   volume = GREATEST(EXCLUDED.volume, ohlcv_1m.volume),
--   close = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
--                THEN EXCLUDED.close ELSE ohlcv_1m.close END,
--   precedence = LEAST(EXCLUDED.precedence, ohlcv_1m.precedence),
--   received_at = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
--                      THEN EXCLUDED.received_at ELSE ohlcv_1m.received_at END,
--   data_source_id = CASE WHEN EXCLUDED.precedence < ohlcv_1m.precedence
--                         THEN EXCLUDED.data_source_id ELSE ohlcv_1m.data_source_id END,
--   trades = COALESCE(ohlcv_1m.trades, EXCLUDED.trades),
--   metadata = ohlcv_1m.metadata || EXCLUDED.metadata;
--
-- Note: Batch inserts are ~10-100x faster than individual function calls.
--       Use the function for single-row ingestion (WebSocket streams),
--       use raw SQL for bulk imports (backfills, CSV imports).
-- ============================================================================
