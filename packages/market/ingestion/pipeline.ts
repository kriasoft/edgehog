// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * OHLCV Ingestion Pipeline (ADR-003)
 *
 * Two-layer hybrid architecture:
 * - Layer 1 (SQL): Core merge logic (market.ohlcv_1m_upsert)
 * - Layer 2 (TypeScript): Business policies (mutable window, validation, logging)
 *
 * TIME SEMANTICS (NORMATIVE RULE):
 * All incoming data MUST be normalized to candle **open** timestamps in UTC before ingestion.
 * Use normalizeToOpenTime() to convert Bybit/Binance timestamps to open-aligned minutes.
 *
 * @example
 * ```ts
 * import { IngestionPipeline, normalizeToOpenTime } from '@edgehog/market-data/ingestion';
 *
 * const pipeline = new IngestionPipeline({ db });
 *
 * // Normalize exchange timestamp to candle open time (UTC)
 * const exchangeTimestamp = 1704096645123; // Bybit/Binance timestamp (ms)
 * const candleOpenTime = normalizeToOpenTime(exchangeTimestamp); // 2024-01-01T08:10:00.000Z
 *
 * // WebSocket data (real-time, highest precedence derived from source)
 * await pipeline.ingest({
 *   time: candleOpenTime,
 *   instrumentId: 123,
 *   open: 100, high: 102.5, low: 99.5, close: 101, volume: 5000,
 * }, DataSource.WebSocket);
 *
 * // Batch ingestion (more efficient)
 * await pipeline.ingestBatch([
 *   { candle: {...}, sourceCode: DataSource.RestApi },
 *   { candle: {...}, sourceCode: DataSource.RestApi },
 * ]);
 * ```
 */

import type {
  DatabaseAdapter,
  DataSourceCode,
  OHLCVCandle,
  IngestionResult,
} from "./types.ts";
import { IngestionErrorCode } from "./types.ts";

/** Ingestion configuration */
export interface IngestionConfig {
  /** Database adapter (Bun.sql, pg, or mock for testing) */
  db: DatabaseAdapter;
  /** Mutable window in milliseconds (default: 72h per ADR-003 §5) */
  mutableWindowMs?: number;
  /** Max future timestamp tolerance in milliseconds (default: 5min) */
  maxFutureMs?: number;
  /** Enable strict mode (reject data outside mutable window) */
  strictMode?: boolean;
}

const DEFAULT_CONFIG = {
  mutableWindowMs: 72 * 60 * 60 * 1000, // 72 hours
  maxFutureMs: 5 * 60 * 1000, // 5 minutes
  strictMode: false, // Allow updates outside mutable window with warning
};

/**
 * Ingestion pipeline with mutable window enforcement (ADR-003)
 */
export class IngestionPipeline {
  private config: Required<IngestionConfig>;

  constructor(config: IngestionConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Ingest single OHLCV candle with precedence-based conflict resolution
   *
   * IMPORTANT: candle.time MUST be normalized to candle open timestamp (UTC) using normalizeToOpenTime()
   * before calling this method. Exchange-specific timestamps (Bybit/Binance) are NOT accepted.
   *
   * @param candle - OHLCV candle data with normalized open timestamp
   * @param sourceCode - Data source code (from DataSource); precedence is derived from market.data_sources table
   * @returns Ingestion result with success/warning/error
   */
  async ingest(
    candle: OHLCVCandle,
    sourceCode: DataSourceCode,
  ): Promise<IngestionResult> {
    const now = Date.now();
    const candleTime = candle.time.getTime();
    const ageMs = now - candleTime;

    // Runtime assertion: verify timestamp is normalized to candle open time
    // Prevents silent errors from un-normalized exchange timestamps (ADR-003 §1)
    if (
      candle.time.getUTCSeconds() !== 0 ||
      candle.time.getUTCMilliseconds() !== 0
    ) {
      return {
        success: false,
        error: IngestionErrorCode.INVALID_TIMESTAMP,
        message: `Timestamp not normalized to candle open time. Use normalizeToOpenTime() before ingestion. Got: ${candle.time.toISOString()}`,
      };
    }

    // Validation: reject future-dated candles beyond tolerance
    if (candleTime > now + this.config.maxFutureMs) {
      return {
        success: false,
        error: IngestionErrorCode.FUTURE_DATED_CANDLE,
        message: `Candle is ${Math.round(
          (candleTime - now) / 1000,
        )}s in the future (max: ${this.config.maxFutureMs / 1000}s)`,
      };
    }

    // Policy: check mutable window (warn or reject based on strictMode)
    let warning: IngestionErrorCode | undefined;
    if (ageMs > this.config.mutableWindowMs) {
      if (this.config.strictMode) {
        return {
          success: false,
          error: IngestionErrorCode.OUTSIDE_MUTABLE_WINDOW,
          message: `Candle age ${Math.round(
            ageMs / 3600000,
          )}h exceeds mutable window ${this.config.mutableWindowMs / 3600000}h (strict mode)`,
        };
      }
      warning = IngestionErrorCode.OUTSIDE_MUTABLE_WINDOW;
    }

    try {
      // Call SQL upsert function (ADR-003 Layer 1)
      // Precedence is derived from market.data_sources table by the SQL function
      await this.config.db.query(
        `SELECT market.ohlcv_1m_upsert($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
        [
          candle.time,
          candle.instrumentId,
          candle.open,
          candle.high,
          candle.low,
          candle.close,
          candle.volume,
          sourceCode,
          candle.trades ?? null,
          candle.metadata ? JSON.stringify(candle.metadata) : "{}",
        ],
      );

      return {
        success: true,
        warning,
        message: warning
          ? `Ingested with warning: ${warning} (age: ${Math.round(ageMs / 3600000)}h)`
          : undefined,
      };
    } catch (err) {
      return this.handleSQLError(err, ageMs);
    }
  }

  /**
   * Batch ingest multiple candles (more efficient than individual calls)
   *
   * Uses SQL UNNEST for efficient multi-row insert.
   *
   * IMPORTANT: All candle.time values MUST be normalized to candle open timestamps (UTC) using
   * normalizeToOpenTime() before calling this method. Exchange-specific timestamps are NOT accepted.
   *
   * @param candles - Array of candles with source code and normalized open timestamps
   * @returns Array of ingestion results
   */
  async ingestBatch(
    candles: Array<{
      candle: OHLCVCandle;
      sourceCode: DataSourceCode;
    }>,
  ): Promise<IngestionResult[]> {
    if (candles.length === 0) {
      return [];
    }

    // Runtime assertion: verify all timestamps are normalized to candle open time
    // Prevents silent errors from un-normalized exchange timestamps (ADR-003 §1)
    for (let i = 0; i < candles.length; i++) {
      const item = candles[i]!;
      if (
        item.candle.time.getUTCSeconds() !== 0 ||
        item.candle.time.getUTCMilliseconds() !== 0
      ) {
        return candles.map((_, idx) =>
          idx === i
            ? {
                success: false,
                error: IngestionErrorCode.INVALID_TIMESTAMP,
                message: `Candle[${i}]: Timestamp not normalized to candle open time. Use normalizeToOpenTime() before ingestion. Got: ${item.candle.time.toISOString()}`,
              }
            : {
                success: false,
                error: IngestionErrorCode.INVALID_TIMESTAMP,
                message: "Batch aborted due to invalid timestamp",
              },
        );
      }
    }

    // Build parallel arrays for UNNEST
    const times: Date[] = [];
    const instrumentIds: number[] = [];
    const opens: number[] = [];
    const highs: number[] = [];
    const lows: number[] = [];
    const closes: number[] = [];
    const volumes: number[] = [];
    const sourceCodes: DataSourceCode[] = [];
    const trades: (number | null)[] = [];
    const metadatas: string[] = [];

    for (const { candle, sourceCode } of candles) {
      times.push(candle.time);
      instrumentIds.push(candle.instrumentId);
      opens.push(candle.open);
      highs.push(candle.high);
      lows.push(candle.low);
      closes.push(candle.close);
      volumes.push(candle.volume);
      sourceCodes.push(sourceCode);
      trades.push(candle.trades ?? null);
      metadatas.push(candle.metadata ? JSON.stringify(candle.metadata) : "{}");
    }

    try {
      // Batch upsert via UNNEST (efficient multi-row operation)
      // Precedence is derived from market.data_sources table by the SQL function
      await this.config.db.query(
        `
        SELECT market.ohlcv_1m_upsert(
          time, instrument_id, open, high, low, close, volume,
          source_code, trades, metadata::jsonb
        )
        FROM UNNEST(
          $1::timestamptz[], $2::int[], $3::numeric[], $4::numeric[], $5::numeric[],
          $6::numeric[], $7::numeric[], $8::text[], $9::int[], $10::text[]
        ) AS t(time, instrument_id, open, high, low, close, volume, source_code, trades, metadata)
        `,
        [
          times,
          instrumentIds,
          opens,
          highs,
          lows,
          closes,
          volumes,
          sourceCodes,
          trades,
          metadatas,
        ],
      );

      // All succeeded (batch operations don't provide per-row status)
      return candles.map(() => ({ success: true }));
    } catch (err) {
      // Batch failed; fall back to individual ingestion for detailed errors
      return this.config.db.transaction(async () => {
        return Promise.all(
          candles.map((c) => this.ingest(c.candle, c.sourceCode)),
        );
      });
    }
  }

  /**
   * Map SQL errors to structured error codes (ADR-003)
   */
  private handleSQLError(err: unknown, ageMs: number): IngestionResult {
    if (!(err instanceof Error)) {
      throw err;
    }

    const message = err.message.toLowerCase();

    // Compressed chunk update (TimescaleDB-specific)
    if (
      message.includes("compressed chunk") ||
      message.includes("compress_chunk")
    ) {
      return {
        success: false,
        error: IngestionErrorCode.COMPRESSED_CHUNK_UPDATE,
        message: `Candle age ${Math.round(
          ageMs / 86400000,
        )}d exceeds compression threshold (7d). Manual decompression required.`,
      };
    }

    // Invalid data source code
    if (
      message.includes("unknown data source") ||
      message.includes("invalid_parameter_value")
    ) {
      return {
        success: false,
        error: IngestionErrorCode.INVALID_DATA_SOURCE,
        message: err.message,
      };
    }

    // Unknown error (rethrow for debugging)
    throw err;
  }
}
