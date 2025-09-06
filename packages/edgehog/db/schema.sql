-- EdgeHog Database Schema
-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Requirements: PostgreSQL 17
--
-- =============================================================================
-- SCHEMAS
-- =============================================================================
CREATE SCHEMA IF NOT EXISTS bot;

CREATE SCHEMA IF NOT EXISTS crypto;

-- =============================================================================
-- BOT SCHEMA: Orders & Trades
-- =============================================================================
--
-- Orders table: All trading orders across markets
CREATE TABLE bot.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Market identification
  market_type TEXT NOT NULL, -- 'crypto' | 'stock' | 'forex' | 'cfd'
  venue TEXT NOT NULL, -- Exchange/broker (binance, NYSE, IG, etc)
  symbol TEXT NOT NULL, -- Trading pair/ticker (BTC/USDT, AAPL, etc)
  -- Order details
  side TEXT NOT NULL, -- 'buy' | 'sell'
  type TEXT NOT NULL, -- 'market' | 'limit' | 'stop_loss' | 'stop_limit' | 'take_profit'
  quantity DOUBLE PRECISION NOT NULL, -- Order size
  price DOUBLE PRECISION, -- Limit price (NULL for market orders)
  filled_quantity DOUBLE PRECISION NOT NULL DEFAULT 0, -- Amount filled so far
  -- Status tracking
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'partial' | 'filled' | 'cancelled' | 'rejected' | 'expired'
  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Constraints
  CONSTRAINT orders_quantity_positive CHECK (quantity > 0),
  CONSTRAINT orders_filled_quantity_valid CHECK (
    filled_quantity >= 0
    AND filled_quantity <= quantity
  ),
  CONSTRAINT orders_valid_side CHECK (side IN ('buy', 'sell')),
  CONSTRAINT orders_valid_status CHECK (
    status IN (
      'pending',
      'partial',
      'filled',
      'cancelled',
      'rejected',
      'expired'
    )
  ),
  CONSTRAINT orders_valid_type CHECK (
    type IN (
      'market',
      'limit',
      'stop_loss',
      'stop_limit',
      'take_profit'
    )
  ),
  CONSTRAINT orders_valid_market_type CHECK (
    market_type IN ('crypto', 'stock', 'forex', 'cfd')
  )
);

-- Indexes for common queries
CREATE INDEX idx_orders_market_venue_symbol ON bot.orders (market_type, venue, symbol);

CREATE INDEX idx_orders_status ON bot.orders (status)
WHERE
  status IN ('pending', 'partial');

CREATE INDEX idx_orders_created_at ON bot.orders (created_at DESC);

-- Comments
COMMENT ON TABLE bot.orders IS 'Trading orders across all markets (crypto, stock, forex, CFD)';

COMMENT ON COLUMN bot.orders.market_type IS 'Market type discriminator for multi-market support';

COMMENT ON COLUMN bot.orders.venue IS 'Exchange (crypto/stock) or broker (CFD/forex)';

COMMENT ON COLUMN bot.orders.filled_quantity IS 'Amount filled (0 for pending, partial for partially filled)';

-- Trades table: Executed trades (fills)
CREATE TABLE bot.trades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Order reference
  order_id UUID NOT NULL REFERENCES bot.orders (id) ON DELETE CASCADE,
  -- Market identification (denormalized for fast queries)
  market_type TEXT NOT NULL,
  venue TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  -- Execution details
  quantity DOUBLE PRECISION NOT NULL, -- Executed amount
  price DOUBLE PRECISION NOT NULL, -- Execution price
  fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  fee_currency TEXT NOT NULL, -- Currency/asset of fee (USDT, BTC, USD, etc)
  -- Timestamp
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Constraints
  CONSTRAINT trades_quantity_positive CHECK (quantity > 0),
  CONSTRAINT trades_price_positive CHECK (price > 0),
  CONSTRAINT trades_fee_non_negative CHECK (fee >= 0),
  CONSTRAINT trades_valid_side CHECK (side IN ('buy', 'sell')),
  CONSTRAINT trades_valid_market_type CHECK (
    market_type IN ('crypto', 'stock', 'forex', 'cfd')
  )
);

-- Indexes for common queries
CREATE INDEX idx_trades_order_id ON bot.trades (order_id);

CREATE INDEX idx_trades_market_venue_symbol ON bot.trades (market_type, venue, symbol);

CREATE INDEX idx_trades_executed_at ON bot.trades (executed_at DESC);

CREATE INDEX idx_trades_symbol_executed ON bot.trades (symbol, executed_at DESC);

-- Comments
COMMENT ON TABLE bot.trades IS 'Trade executions (fills) - one order can have multiple trades';

COMMENT ON COLUMN bot.trades.order_id IS 'Parent order that generated this trade';

COMMENT ON COLUMN bot.trades.fee IS 'Trading fee charged by exchange/broker';

COMMENT ON COLUMN bot.trades.fee_currency IS 'Asset in which fee was charged';

-- =============================================================================
-- TIMESCALEDB OPTIMIZATIONS (PostgreSQL/TimescaleDB only)
-- =============================================================================
-- Convert to hypertables for time-series performance
-- Uncomment when using TimescaleDB:
-- SELECT create_hypertable('bot.orders', 'created_at', if_not_exists => TRUE);
-- SELECT create_hypertable('bot.trades', 'executed_at', if_not_exists => TRUE);
-- Compression policies (compress old data after 30 days)
-- ALTER TABLE bot.orders SET (timescaledb.compress);
-- ALTER TABLE bot.trades SET (timescaledb.compress);
-- SELECT add_compression_policy('bot.orders', INTERVAL '30 days');
-- SELECT add_compression_policy('bot.trades', INTERVAL '30 days');
