-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: market.instruments table (trading instruments/pairs per exchange)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Instruments Table
-- ============================================================================
-- Stores trading instruments (markets/symbols) available on each exchange.
-- An instrument represents a tradable asset pair (e.g., BTC/USDT on Binance).
--
-- This table combines exchange-specific identifiers with normalized metadata
-- about trading pairs, fees, precision, and limits. It serves as the link
-- between exchanges and market data (OHLCV, trades, order books).
--
-- Pattern References:
-- - CCXT market structure (id, symbol, base, quote, type, precision, limits)
-- - Freqtrade markets table for storing trading pair metadata
-- - Binance/Bybit market info endpoints for fee and limit data
--
-- Data Type Design Decisions:
-- - id: INTEGER supports billions of instruments (exchange × symbol combinations)
--   Sufficient for all global exchanges × all trading pairs
--
-- - exchange_id: SMALLINT foreign key to exchanges table
--   Small footprint since there are few exchanges (<100)
--
-- - code/symbol: TEXT for exchange-specific vs normalized identifiers
--   code: Exchange's native ID (e.g., "BTCUSDT" on Binance)
--   symbol: Normalized format (e.g., "BTC/USDT" across all exchanges)
--
-- - Precision fields: NUMERIC(38,18) for arbitrary precision
--   Handles both high-precision altcoins (0.000000001) and high-value assets
--   Prevents floating-point rounding errors in trading calculations
--
-- - kind: ENUM via CHECK constraint
--   spot, swap, future, option, index - covers all instrument types
--   CHECK constraint more flexible than PostgreSQL ENUM for future additions
--
-- - metadata: JSONB for exchange-specific fields
--   Stores raw exchange data that doesn't fit normalized schema
--   Useful for exchange-specific features (funding rates, leverage, etc.)
--
-- Related:
-- - ADR-002: Instruments/Markets Design
-- - 01_exchanges.sql: Parent exchange registry
-- - 04_ohlcv.sql: OHLCV data references this table
-- ============================================================================
CREATE TABLE market.instruments (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  exchange_id SMALLINT NOT NULL REFERENCES market.exchanges (id) ON DELETE RESTRICT,
  -- CCXT identity mapping
  code TEXT NOT NULL, -- Exchange-specific ID (e.g., "BTCUSDT" on Binance)
  symbol TEXT NOT NULL, -- Normalized symbol (e.g., "BTC/USDT" across exchanges)
  -- Asset decomposition
  base_asset TEXT NOT NULL, -- Base currency (e.g., "BTC" in BTC/USDT)
  quote_asset TEXT NOT NULL, -- Quote currency (e.g., "USDT" in BTC/USDT)
  -- Instrument classification
  kind TEXT NOT NULL CHECK (
    kind IN ('spot', 'swap', 'future', 'option', 'index')
  ),
  margin_enabled BOOLEAN NOT NULL DEFAULT FALSE, -- True if margin trading available
  contract BOOLEAN NOT NULL DEFAULT FALSE, -- True for perpetual/future/option
  settlement_asset TEXT NULL, -- Settlement currency (e.g., 'USDT', 'BTC' for inverse)
  -- Trading fees (decimal fractions: 0.001 = 0.1%)
  maker_fee NUMERIC(10, 6) NULL, -- Fee for limit orders that add liquidity
  taker_fee NUMERIC(10, 6) NULL, -- Fee for market orders that remove liquidity
  -- Precision and limits (nullable - not all exchanges provide all fields)
  tick_size NUMERIC(38, 18) NULL, -- Minimum price increment (e.g., 0.01)
  lot_step NUMERIC(38, 18) NULL, -- Minimum quantity increment (e.g., 0.001 BTC)
  min_qty NUMERIC(38, 18) NULL, -- Minimum order quantity
  max_qty NUMERIC(38, 18) NULL, -- Maximum order quantity
  min_notional NUMERIC(38, 18) NULL, -- Minimum order value (price × quantity)
  max_notional NUMERIC(38, 18) NULL, -- Maximum order value
  contract_size NUMERIC(38, 18) NULL, -- Contract multiplier for derivatives
  -- Status and lifecycle
  is_active BOOLEAN NOT NULL DEFAULT TRUE, -- False if delisted or trading halted
  listing_time TIMESTAMPTZ NULL, -- When instrument started trading
  delisting_time TIMESTAMPTZ NULL, -- When instrument stopped trading
  -- Exchange-specific metadata (JSONB for flexibility)
  -- Example: {"leverage": 100, "fundingRate": 0.0001, "openInterest": 1000000}
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Constraints
  CONSTRAINT instruments_exchange_code_kind_uniq UNIQUE (exchange_id, code, kind),
  CONSTRAINT instruments_exchange_symbol_uniq UNIQUE (exchange_id, symbol),
  CONSTRAINT instruments_symbol_chk CHECK (btrim(symbol) <> ''),
  CONSTRAINT instruments_base_asset_chk CHECK (btrim(base_asset) <> ''),
  CONSTRAINT instruments_quote_asset_chk CHECK (btrim(quote_asset) <> '')
);

-- ============================================================================
-- Triggers
-- ============================================================================
DROP TRIGGER IF EXISTS instruments_set_updated_at ON market.instruments;

CREATE TRIGGER instruments_set_updated_at BEFORE
UPDATE ON market.instruments FOR EACH ROW
EXECUTE FUNCTION util.tg_set_updated_at ();

-- ============================================================================
-- Indexes
-- ============================================================================
-- Index for looking up active instruments by exchange
CREATE INDEX idx_instruments_exchange_active ON market.instruments (exchange_id)
WHERE
  is_active;

COMMENT ON INDEX market.idx_instruments_exchange_active IS 'Partial index for finding active instruments on a specific exchange';

-- Index for base/quote asset lookup (e.g., find all BTC pairs)
CREATE INDEX idx_instruments_base_quote ON market.instruments (base_asset, quote_asset);

COMMENT ON INDEX market.idx_instruments_base_quote IS 'Index for finding instruments by base/quote assets (e.g., all BTC/USDT pairs)';

-- Index for symbol lookup across exchanges
CREATE INDEX idx_instruments_symbol ON market.instruments (symbol);

COMMENT ON INDEX market.idx_instruments_symbol IS 'Index for finding instruments by normalized symbol';

-- Optional: Index for instrument kind (spot vs futures vs options)
CREATE INDEX idx_instruments_kind ON market.instruments (kind)
WHERE
  is_active;

COMMENT ON INDEX market.idx_instruments_kind IS 'Partial index for filtering instruments by type (spot, swap, future, option)';

-- Optional: GIN index for JSONB metadata queries (uncomment if needed)
-- CREATE INDEX idx_instruments_metadata_gin ON market.instruments USING GIN (metadata);
-- ============================================================================
-- Comments
-- ============================================================================
COMMENT ON TABLE market.instruments IS 'Trading instruments (markets/symbols) available on exchanges: spot, futures, options';

COMMENT ON COLUMN market.instruments.code IS 'Exchange-specific instrument ID from CCXT market.id (e.g., "BTCUSDT" on Binance)';

COMMENT ON COLUMN market.instruments.symbol IS 'Normalized symbol from CCXT market.symbol (e.g., "BTC/USDT" across all exchanges)';

COMMENT ON COLUMN market.instruments.kind IS 'Instrument type: spot, swap (perpetual), future, option, index';

COMMENT ON COLUMN market.instruments.tick_size IS 'Minimum price increment (e.g., 0.01 for BTC/USDT means prices like 50000.00, 50000.01)';

COMMENT ON COLUMN market.instruments.lot_step IS 'Minimum quantity increment (e.g., 0.001 BTC means quantities like 0.001, 0.002, 0.003)';

COMMENT ON COLUMN market.instruments.metadata IS 'JSONB field for exchange-specific data: leverage, funding rates, open interest, etc.';

-- ============================================================================
-- Example Data
-- ============================================================================
-- Example instruments that might be inserted:
--
-- INSERT INTO market.instruments (
--   exchange_id, code, symbol, base_asset, quote_asset, kind,
--   maker_fee, taker_fee, tick_size, lot_step
-- ) VALUES
--   (1, 'BTCUSDT', 'BTC/USDT', 'BTC', 'USDT', 'spot', 0.001, 0.001, 0.01, 0.00001),
--   (1, 'BTCUSDT', 'BTC/USDT:USDT', 'BTC', 'USDT', 'swap', 0.0002, 0.0006, 0.1, 0.001),
--   (2, 'BTCUSDT', 'BTC/USDT', 'BTC', 'USDT', 'spot', 0.001, 0.001, 0.01, 0.000001);
-- ============================================================================
-- ============================================================================
-- Verification Queries
-- ============================================================================
-- List all active instruments on an exchange:
-- SELECT id, symbol, kind, is_active
-- FROM market.instruments
-- WHERE exchange_id = 1 AND is_active
-- ORDER BY symbol;
--
-- Find all BTC trading pairs:
-- SELECT e.code AS exchange, i.symbol, i.kind
-- FROM market.instruments i
-- JOIN market.exchanges e ON e.id = i.exchange_id
-- WHERE i.base_asset = 'BTC' AND i.is_active
-- ORDER BY e.code, i.symbol;
--
-- Find perpetual swaps:
-- SELECT e.code AS exchange, i.symbol
-- FROM market.instruments i
-- JOIN market.exchanges e ON e.id = i.exchange_id
-- WHERE i.kind = 'swap' AND i.is_active;
--
-- Check instrument trading limits:
-- SELECT symbol, tick_size, lot_step, min_qty, min_notional
-- FROM market.instruments
-- WHERE symbol = 'BTC/USDT' AND kind = 'spot';
-- ============================================================================
