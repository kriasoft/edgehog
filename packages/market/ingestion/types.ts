// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Type definitions for OHLCV ingestion pipeline (ADR-003)
 */

/** Data source codes (seeded in market.data_sources) */
export const DataSource = {
  WebSocket: "websocket",
  RestApi: "rest_api",
  Backfill: "backfill",
  CsvImport: "csv_import",
  Manual: "manual",
} as const;

export type DataSourceCode = (typeof DataSource)[keyof typeof DataSource];

/**
 * Precedence scores for deterministic conflict resolution (ADR-003 §2)
 * @deprecated Precedence is now stored in market.data_sources table.
 * Use only for reference; ingestion code should not pass precedence explicitly.
 */
export enum DataPrecedence {
  WebSocket = 1, // Highest precedence (real-time)
  RestApi = 2, // Medium precedence (corrections)
  Backfill = 3, // Lowest precedence (historical gaps)
  CsvImport = 4, // CSV imports
  Manual = 5, // Manual corrections
}

/** OHLCV candle data */
export interface OHLCVCandle {
  time: Date;
  instrumentId: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  trades?: number;
  metadata?: Record<string, unknown>;
}

/** Ingestion error codes */
export enum IngestionErrorCode {
  /** Attempted to update compressed chunk (>7d old) */
  COMPRESSED_CHUNK_UPDATE = "COMPRESSED_CHUNK_UPDATE",
  /** Candle timestamp is too far in the future (>5min) */
  FUTURE_DATED_CANDLE = "FUTURE_DATED_CANDLE",
  /** Candle is outside mutable window (>72h old) but still updatable */
  OUTSIDE_MUTABLE_WINDOW = "OUTSIDE_MUTABLE_WINDOW",
  /** Unknown data source code */
  INVALID_DATA_SOURCE = "INVALID_DATA_SOURCE",
  /** Conflict was resolved via merge policy */
  CONFLICT_RESOLVED = "CONFLICT_RESOLVED",
  /** Timestamp is not normalized to candle open time (seconds/ms must be 0) */
  INVALID_TIMESTAMP = "INVALID_TIMESTAMP",
}

/** Ingestion result */
export interface IngestionResult {
  /** Whether the ingestion succeeded */
  success: boolean;
  /** Warning code (non-fatal, data was still ingested) */
  warning?: IngestionErrorCode;
  /** Error code (fatal, data was NOT ingested) */
  error?: IngestionErrorCode;
  /** Human-readable message */
  message?: string;
}

/** Database interface abstraction (for testing/mocking) */
export interface DatabaseAdapter {
  /**
   * Execute a SQL query with parameters
   * @param sql - SQL query with $1, $2, ... placeholders
   * @param params - Query parameters
   */
  query<T = unknown>(sql: string, params?: unknown[]): Promise<T>;

  /**
   * Execute multiple queries in a transaction
   * @param fn - Callback that executes queries within transaction
   */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}
