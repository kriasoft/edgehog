-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: market.exchanges table (exchange registry)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Exchanges Table
-- ============================================================================
-- Stores exchange metadata and capabilities for cryptocurrency trading platforms.
-- Each exchange represents a trading venue (e.g., Binance, Bybit, Coinbase).
--
-- This table serves as the authoritative registry of supported exchanges in
-- EdgeHog. It maps to CCXT exchange identifiers for API interoperability.
--
-- Pattern References:
-- - CCXT exchange.id and exchange.name mapping for interoperability
-- - Freqtrade exchange registry pattern for storing exchange-specific
--   configurations and capabilities (has, features, options) in metadata JSONB
--
-- Data Type Design Decisions:
-- - id: SMALLINT supports up to 32,767 exchanges, sufficient for foreseeable
--   future while saving 2 bytes per row compared to INTEGER. Space optimization
--   matters when this table is joined frequently with instruments and OHLCV data.
--
-- - code/name: TEXT chosen over VARCHAR per PostgreSQL best practices. TEXT has
--   no performance penalty and avoids arbitrary length limits that may need
--   migration later.
--
-- - metadata: JSONB stores exchange-specific capabilities like supported order
--   types, rate limits, trading features, and API options. Schema-less design
--   accommodates diverse exchange APIs without frequent schema migrations.
--   JSONB (vs JSON) enables indexing and efficient querying of specific
--   capabilities.
--
-- Related:
-- - ADR-001: Exchange Registry Design
-- - 02_instruments.sql: Trading pairs per exchange
-- ============================================================================
CREATE TABLE market.exchanges (
  id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Exchange identifiers
  code TEXT NOT NULL, -- Exchange identifier: 'binance', 'bybit', 'coinbase', etc.
  name TEXT NOT NULL, -- Display name: 'Binance', 'Bybit', 'Coinbase Pro', etc.
  -- Exchange-specific capabilities and configuration
  -- Example: {"has": {"fetchOHLCV": true}, "rateLimit": 1000, "options": {...}}
  -- Maps to CCXT exchange capabilities and configuration
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Flags
  is_active BOOLEAN NOT NULL DEFAULT TRUE, -- false = deprecated/disabled exchange
  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Constraints
  CONSTRAINT exchanges_code_chk CHECK (code ~ '^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$'),
  CONSTRAINT exchanges_name_chk CHECK (btrim(name) <> ''),
  CONSTRAINT exchanges_code_uniq UNIQUE (code)
);

-- ============================================================================
-- Triggers
-- ============================================================================
DROP TRIGGER IF EXISTS exchanges_set_updated_at ON market.exchanges;

CREATE TRIGGER exchanges_set_updated_at BEFORE
UPDATE ON market.exchanges FOR EACH ROW
EXECUTE FUNCTION util.tg_set_updated_at ();

-- ============================================================================
-- Indexes
-- ============================================================================
-- Index for active exchanges lookup by name
CREATE INDEX idx_exchanges_active_name ON market.exchanges (name)
WHERE
  is_active;

COMMENT ON INDEX market.idx_exchanges_active_name IS 'Partial index for looking up active exchanges by name';

-- Optional: GIN index for JSONB metadata queries (uncomment if needed)
-- CREATE INDEX idx_exchanges_metadata_gin ON market.exchanges USING GIN (metadata);
-- ============================================================================
-- Comments
-- ============================================================================
COMMENT ON TABLE market.exchanges IS 'Registry of cryptocurrency exchanges (Binance, Bybit, etc.) with capabilities metadata';

COMMENT ON COLUMN market.exchanges.code IS 'Lowercase exchange identifier matching CCXT exchange.id (e.g., "binance", "bybit")';

COMMENT ON COLUMN market.exchanges.name IS 'Human-readable exchange name (e.g., "Binance", "Bybit")';

COMMENT ON COLUMN market.exchanges.metadata IS 'JSONB field storing CCXT capabilities: {"has": {...}, "rateLimit": N, "options": {...}}';

COMMENT ON COLUMN market.exchanges.is_active IS 'False if exchange is deprecated, delisted, or temporarily disabled';

-- ============================================================================
-- Example Data
-- ============================================================================
-- Example exchanges that might be inserted:
--
-- INSERT INTO market.exchanges (code, name, metadata) VALUES
--   ('binance', 'Binance', '{"has": {"fetchOHLCV": true}, "rateLimit": 50}'::jsonb),
--   ('bybit', 'Bybit', '{"has": {"fetchOHLCV": true}, "rateLimit": 20}'::jsonb),
--   ('coinbase', 'Coinbase Advanced', '{"has": {"fetchOHLCV": true}, "rateLimit": 100}'::jsonb);
-- ============================================================================
-- ============================================================================
-- Verification Queries
-- ============================================================================
-- List all active exchanges:
-- SELECT id, code, name, is_active FROM market.exchanges WHERE is_active ORDER BY code;
--
-- Check exchange capabilities:
-- SELECT code, metadata->'has' AS capabilities FROM market.exchanges;
--
-- Find exchanges with specific capability:
-- SELECT code, name FROM market.exchanges WHERE metadata->'has'->>'fetchOHLCV' = 'true';
-- ============================================================================
