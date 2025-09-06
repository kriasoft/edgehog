// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Integration tests for OHLCV ingestion pipeline (ADR-003)
 *
 * Tests:
 * - Concurrent inserts from multiple sources
 * - Precedence-based conflict resolution
 * - Mutable window enforcement
 * - Batch operations
 * - Error handling
 */

import { test, expect, describe, beforeEach } from "bun:test";
import { IngestionPipeline } from "./pipeline.ts";
import { DataSource, DataPrecedence, IngestionErrorCode } from "./types.ts";
import type { DatabaseAdapter, OHLCVCandle } from "./types.ts";
import { normalizeToOpenTime } from "./utils.ts";

// Mock precedence lookup (simulates market.data_sources table)
const MOCK_PRECEDENCE: Record<string, number> = {
  websocket: DataPrecedence.WebSocket,
  rest_api: DataPrecedence.RestApi,
  backfill: DataPrecedence.Backfill,
  csv_import: DataPrecedence.CsvImport,
  manual: DataPrecedence.Manual,
};

// Mock database adapter for unit tests
class MockDatabaseAdapter implements DatabaseAdapter {
  private data = new Map<string, any>();
  public queries: Array<{ sql: string; params?: unknown[] }> = [];

  async query<T = unknown>(sql: string, params?: unknown[]): Promise<T> {
    this.queries.push({ sql, params });

    // Mock upsert behavior (precedence now derived from sourceCode)
    if (sql.includes("market.ohlcv_1m_upsert")) {
      const [time, instrumentId, open, high, low, close, volume, sourceCode] =
        params as any[];
      const precedence = MOCK_PRECEDENCE[sourceCode as string];

      if (!precedence) {
        throw new Error(`Unknown data source code: ${sourceCode}`);
      }

      const key = `${instrumentId}-${time.toISOString()}`;

      const existing = this.data.get(key);
      if (existing) {
        // Simulate merge logic (ADR-003 §4)
        this.data.set(key, {
          ...existing,
          high: Math.max(existing.high, high),
          low: Math.min(existing.low, low),
          volume: Math.max(existing.volume, volume),
          close: precedence <= existing.precedence ? close : existing.close,
          precedence: Math.min(precedence, existing.precedence),
        });
      } else {
        this.data.set(key, {
          time,
          instrumentId,
          open,
          high,
          low,
          close,
          volume,
          precedence,
        });
      }

      return undefined as T;
    }

    throw new Error(`Unmocked query: ${sql}`);
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }

  getData(instrumentId: number, time: Date): any {
    const key = `${instrumentId}-${time.toISOString()}`;
    return this.data.get(key);
  }

  reset() {
    this.data.clear();
    this.queries = [];
  }
}

describe("IngestionPipeline", () => {
  let db: MockDatabaseAdapter;
  let pipeline: IngestionPipeline;

  const baseCandle: OHLCVCandle = {
    time: new Date("2024-01-01T09:30:00Z"),
    instrumentId: 123,
    open: 100,
    high: 102,
    low: 99,
    close: 101,
    volume: 5000,
  };

  beforeEach(() => {
    db = new MockDatabaseAdapter();
    pipeline = new IngestionPipeline({ db });
  });

  test("single ingest succeeds", async () => {
    const result = await pipeline.ingest(baseCandle, DataSource.WebSocket);

    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
    expect(db.queries).toHaveLength(1);
  });

  test("precedence-based conflict resolution: WebSocket > REST", async () => {
    // Insert WebSocket data first
    await pipeline.ingest({ ...baseCandle, close: 101 }, DataSource.WebSocket);

    // Insert REST data (should not overwrite close)
    await pipeline.ingest({ ...baseCandle, close: 102 }, DataSource.RestApi);

    const data = db.getData(123, new Date("2024-01-01T09:30:00Z"));
    expect(data.close).toBe(101); // WebSocket close preserved
    expect(data.precedence).toBe(DataPrecedence.WebSocket); // Highest precedence
  });

  test("precedence-based conflict resolution: REST > Backfill", async () => {
    // Insert Backfill data first
    await pipeline.ingest({ ...baseCandle, close: 100 }, DataSource.Backfill);

    // Insert REST data (should overwrite close)
    await pipeline.ingest({ ...baseCandle, close: 101 }, DataSource.RestApi);

    const data = db.getData(123, new Date("2024-01-01T09:30:00Z"));
    expect(data.close).toBe(101); // REST close wins
    expect(data.precedence).toBe(DataPrecedence.RestApi);
  });

  test("merge semantics: high=max, low=min, volume=max", async () => {
    // First source: high=102, low=99, volume=5000
    await pipeline.ingest(
      { ...baseCandle, high: 102, low: 99, volume: 5000 },
      DataSource.WebSocket,
    );

    // Second source: high=103, low=98, volume=4500
    await pipeline.ingest(
      { ...baseCandle, high: 103, low: 98, volume: 4500 },
      DataSource.RestApi,
    );

    const data = db.getData(123, new Date("2024-01-01T09:30:00Z"));
    expect(data.high).toBe(103); // Max
    expect(data.low).toBe(98); // Min
    expect(data.volume).toBe(5000); // Max
  });

  test("future-dated candle rejected", async () => {
    const futureCandle = {
      ...baseCandle,
      time: normalizeToOpenTime(Date.now() + 10 * 60 * 1000), // 10 minutes in future (normalized)
    };

    const result = await pipeline.ingest(futureCandle, DataSource.WebSocket);

    expect(result.success).toBe(false);
    expect(result.error).toBe(IngestionErrorCode.FUTURE_DATED_CANDLE);
  });

  test("mutable window warning (non-strict mode)", async () => {
    const oldCandle = {
      ...baseCandle,
      time: normalizeToOpenTime(Date.now() - 100 * 60 * 60 * 1000), // 100 hours old (normalized)
    };

    const result = await pipeline.ingest(oldCandle, DataSource.WebSocket);

    expect(result.success).toBe(true); // Still ingested
    expect(result.warning).toBe(IngestionErrorCode.OUTSIDE_MUTABLE_WINDOW);
  });

  test("mutable window rejection (strict mode)", async () => {
    pipeline = new IngestionPipeline({ db, strictMode: true });

    const oldCandle = {
      ...baseCandle,
      time: normalizeToOpenTime(Date.now() - 100 * 60 * 60 * 1000), // 100 hours old (normalized)
    };

    const result = await pipeline.ingest(oldCandle, DataSource.WebSocket);

    expect(result.success).toBe(false);
    expect(result.error).toBe(IngestionErrorCode.OUTSIDE_MUTABLE_WINDOW);
  });

  test("mutable window boundary: exactly 72 hours ± 1 minute", async () => {
    // ADR-003: Mutable window is 72 hours (not 7 days compression boundary)
    // Boundary semantics: age > 72h is outside window (so exactly 72h is OUTSIDE)
    // Note: Use minute boundaries since timestamps are normalized to candle open times
    const now = Date.now();
    const exactBoundary = normalizeToOpenTime(now - 72 * 60 * 60 * 1000); // Exactly 72h
    const justInside = normalizeToOpenTime(now - (71 * 60 + 59) * 60 * 1000); // 71h 59m
    const justOutside = normalizeToOpenTime(now - (72 * 60 + 1) * 60 * 1000); // 72h 1m

    pipeline = new IngestionPipeline({ db, strictMode: true });

    // Just inside window (71h 59m): should succeed
    const insideResult = await pipeline.ingest(
      { ...baseCandle, time: justInside },
      DataSource.WebSocket,
    );
    expect(insideResult.success).toBe(true);
    expect(insideResult.warning).toBeUndefined();

    // Exactly at boundary (72h): should fail (boundary is exclusive: age > 72h)
    const boundaryResult = await pipeline.ingest(
      { ...baseCandle, time: exactBoundary },
      DataSource.WebSocket,
    );
    expect(boundaryResult.success).toBe(false);
    expect(boundaryResult.error).toBe(
      IngestionErrorCode.OUTSIDE_MUTABLE_WINDOW,
    );

    // Just outside window (72h 1m): should fail
    const outsideResult = await pipeline.ingest(
      { ...baseCandle, time: justOutside },
      DataSource.WebSocket,
    );
    expect(outsideResult.success).toBe(false);
    expect(outsideResult.error).toBe(IngestionErrorCode.OUTSIDE_MUTABLE_WINDOW);
  });

  test("batch ingest succeeds", async () => {
    const candles = [
      {
        candle: { ...baseCandle, time: new Date("2024-01-01T09:30:00Z") },
        sourceCode: DataSource.WebSocket,
      },
      {
        candle: { ...baseCandle, time: new Date("2024-01-01T09:31:00Z") },
        sourceCode: DataSource.WebSocket,
      },
      {
        candle: { ...baseCandle, time: new Date("2024-01-01T09:32:00Z") },
        sourceCode: DataSource.WebSocket,
      },
    ];

    const results = await pipeline.ingestBatch(candles);

    expect(results).toHaveLength(3);
    expect(results.every((r) => r.success)).toBe(true);
  });

  test("concurrent inserts resolve correctly", async () => {
    // Simulate concurrent WebSocket + REST ingestion
    const promises = [
      pipeline.ingest(
        { ...baseCandle, high: 102, close: 101 },
        DataSource.WebSocket,
      ),
      pipeline.ingest(
        { ...baseCandle, high: 103, close: 102 },
        DataSource.RestApi,
      ),
    ];

    await Promise.all(promises);

    const data = db.getData(123, new Date("2024-01-01T09:30:00Z"));
    expect(data.high).toBe(103); // Max from both sources
    expect(data.close).toBe(101); // WebSocket wins (precedence=1)
    expect(data.precedence).toBe(DataPrecedence.WebSocket);
  });

  test("reject un-normalized timestamp with seconds", async () => {
    const invalidCandle = {
      ...baseCandle,
      time: new Date("2024-01-01T09:30:45.000Z"), // Has seconds = 45
    };

    const result = await pipeline.ingest(invalidCandle, DataSource.WebSocket);

    expect(result.success).toBe(false);
    expect(result.error).toBe(IngestionErrorCode.INVALID_TIMESTAMP);
    expect(result.message).toContain("not normalized");
    expect(result.message).toContain("normalizeToOpenTime()");
  });

  test("reject un-normalized timestamp with milliseconds", async () => {
    const invalidCandle = {
      ...baseCandle,
      time: new Date("2024-01-01T09:30:00.123Z"), // Has milliseconds = 123
    };

    const result = await pipeline.ingest(invalidCandle, DataSource.WebSocket);

    expect(result.success).toBe(false);
    expect(result.error).toBe(IngestionErrorCode.INVALID_TIMESTAMP);
  });

  test("accept properly normalized timestamp", async () => {
    const validCandle = {
      ...baseCandle,
      time: new Date("2024-01-01T09:30:00.000Z"), // Properly normalized
    };

    const result = await pipeline.ingest(validCandle, DataSource.WebSocket);

    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
  });

  test("batch: reject if any timestamp is un-normalized", async () => {
    const candles = [
      {
        candle: { ...baseCandle, time: new Date("2024-01-01T09:30:00.000Z") },
        sourceCode: DataSource.WebSocket,
      },
      {
        candle: { ...baseCandle, time: new Date("2024-01-01T09:31:45.000Z") },
        sourceCode: DataSource.WebSocket,
      }, // Invalid!
      {
        candle: { ...baseCandle, time: new Date("2024-01-01T09:32:00.000Z") },
        sourceCode: DataSource.WebSocket,
      },
    ];

    const results = await pipeline.ingestBatch(candles);

    expect(results).toHaveLength(3);
    expect(results[0].success).toBe(false);
    expect(results[1].success).toBe(false);
    expect(results[1].error).toBe(IngestionErrorCode.INVALID_TIMESTAMP);
    expect(results[1].message).toContain("Candle[1]");
    expect(results[2].success).toBe(false);
  });
});
