// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { test, expect } from "bun:test";
import { normalizeToOpenTime } from "./utils.ts";

test("normalizeToOpenTime: milliseconds timestamp", () => {
  // Bybit/Binance format: milliseconds since epoch
  // 1704096645123 = 2024-01-01T08:10:45.123Z
  const result = normalizeToOpenTime(1704096645123);
  expect(result.toISOString()).toBe("2024-01-01T08:10:00.000Z");
});

test("normalizeToOpenTime: Date object", () => {
  const input = new Date("2024-01-01T09:30:45.123Z");
  const result = normalizeToOpenTime(input);
  expect(result.toISOString()).toBe("2024-01-01T09:30:00.000Z");
});

test("normalizeToOpenTime: ISO string", () => {
  const result = normalizeToOpenTime("2024-01-01T09:30:45.123Z");
  expect(result.toISOString()).toBe("2024-01-01T09:30:00.000Z");
});

test("normalizeToOpenTime: rounds down to nearest minute", () => {
  const result = normalizeToOpenTime("2024-01-01T09:30:59.999Z");
  expect(result.toISOString()).toBe("2024-01-01T09:30:00.000Z");
});

test("normalizeToOpenTime: handles exact minute boundary", () => {
  const result = normalizeToOpenTime("2024-01-01T09:30:00.000Z");
  expect(result.toISOString()).toBe("2024-01-01T09:30:00.000Z");
});

test("normalizeToOpenTime: preserves UTC timezone", () => {
  // Test with different timezone input (should still normalize to UTC)
  const result = normalizeToOpenTime(1704096645123);
  expect(result.getTimezoneOffset()).toBe(0); // UTC has zero offset
  expect(result.toISOString()).toBe("2024-01-01T08:10:00.000Z");
});
