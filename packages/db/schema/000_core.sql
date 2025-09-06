-- SPDX-FileCopyrightText: 2025-present EdgeHog
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Provides: Core schema infrastructure (market namespace, extensions, utilities)
-- Optional: NO
-- Re-run safe: YES
--
-- ============================================================================
-- Market Data Schema Foundation
-- ============================================================================
-- Requirements: PostgreSQL 17, TimescaleDB extension
--
-- This migration sets up the foundational infrastructure for the market data
-- schema, including the TimescaleDB extension, schema namespace, and shared
-- utility functions.
--
-- All other migrations depend on this file being run first.
--
-- Design Decisions:
-- - Schema Name: "market"
--   Clear namespace for market data tables, separate from execution/strategy
--   schemas. Follows domain-driven design principles.
--
-- - TimescaleDB Extension:
--   Required for hypertables, continuous aggregates, and compression.
--   Must be loaded before creating any time-series tables.
--
-- - Helper Functions:
--   Shared utilities used across multiple tables (updated_at triggers, etc.)
--   Defined here to avoid duplication in individual table migrations.
--
-- Pattern References:
-- - PostgreSQL schema organization best practices
-- - TimescaleDB extension setup
-- - Rails-style updated_at trigger pattern
-- ============================================================================
--
-- ============================================================================
-- Session Configuration & Safety
-- ============================================================================
-- Set search_path to prioritize our schemas and avoid ambiguity
SET
  search_path = market,
  util,
  public;

-- Session-level safety parameters
SET
  lock_timeout = '5s';

-- Prevent deadlocks from blocking indefinitely
SET
  statement_timeout = '5min';

-- Prevent long-running queries
SET
  client_min_messages = warning;

-- Reduce noise from client messages
-- ============================================================================
-- Extensions
-- ============================================================================
--
-- Enable TimescaleDB for time-series optimizations
-- Provides: hypertables, continuous aggregates, compression, retention policies
CREATE EXTENSION IF NOT EXISTS timescaledb;

-- TimescaleDB Toolkit for advanced aggregates (first/last, ASAP smoothing, etc.)
CREATE EXTENSION IF NOT EXISTS timescaledb_toolkit;

COMMENT ON EXTENSION timescaledb IS 'TimescaleDB: PostgreSQL extension for time-series data optimization';

-- ============================================================================
-- Schemas
-- ============================================================================
-- Create dedicated schema for market data tables
-- Note: In production, replace 'postgres' with an app-specific owner role
CREATE SCHEMA IF NOT EXISTS market AUTHORIZATION postgres;

COMMENT ON SCHEMA market IS 'Market data storage: exchanges, instruments, OHLCV time-series, trades, order books';

-- Create utility schema for shared helper functions and triggers
-- Keeps market schema clean and organized
CREATE SCHEMA IF NOT EXISTS util AUTHORIZATION postgres;

COMMENT ON SCHEMA util IS 'Shared utility functions, triggers, and helper procedures used across schemas';

-- ============================================================================
-- Helper Functions & Utilities
-- ============================================================================
-- Trigger function to automatically update updated_at timestamp
-- Usage: CREATE TRIGGER <name> BEFORE UPDATE ON <table>
--        FOR EACH ROW EXECUTE FUNCTION util.tg_set_updated_at();
CREATE OR REPLACE FUNCTION util.tg_set_updated_at () RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION util.tg_set_updated_at () IS 'Trigger function to auto-update updated_at column on row modifications';

-- ============================================================================
-- Verification
-- ============================================================================
-- You can verify this migration succeeded with:
--
-- Check TimescaleDB version:
-- SELECT extversion FROM pg_extension WHERE extname = 'timescaledb';
--
-- Check schemas exist:
-- SELECT schema_name FROM information_schema.schemata
-- WHERE schema_name IN ('market', 'util')
-- ORDER BY schema_name;
--
-- List utility helper functions:
-- SELECT routine_name, routine_type
-- FROM information_schema.routines
-- WHERE routine_schema = 'util';
--
-- Check session configuration (run in same session):
-- SHOW search_path;
-- SHOW lock_timeout;
-- SHOW statement_timeout;
-- SHOW client_min_messages;
-- ============================================================================
