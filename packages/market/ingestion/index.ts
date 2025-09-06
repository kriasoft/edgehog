// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * @edgehog/market-data — Ingestion Module
 *
 * Public API for OHLCV data ingestion with precedence-based conflict resolution.
 *
 * @example
 * ```ts
 * import { IngestionPipeline, DataSource, normalizeToOpenTime } from '@edgehog/market-data/ingestion';
 *
 * const pipeline = new IngestionPipeline({ db });
 *
 * // Normalize exchange timestamp to candle open time (UTC)
 * const candleOpenTime = normalizeToOpenTime(exchangeTimestamp);
 *
 * // Precedence is automatically derived from market.data_sources table
 * await pipeline.ingest({ time: candleOpenTime, ... }, DataSource.WebSocket);
 * ```
 */

export { IngestionPipeline } from "./pipeline.ts";
export type { IngestionConfig } from "./pipeline.ts";
export { DataSource, DataPrecedence, IngestionErrorCode } from "./types.ts";
export type {
  DataSourceCode,
  OHLCVCandle,
  IngestionResult,
  DatabaseAdapter,
} from "./types.ts";
export { normalizeToOpenTime } from "./utils.ts";
