// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * Timestamp normalization utilities (ADR-003 §1)
 *
 * All incoming data MUST be normalized to candle open timestamps in UTC.
 */

/**
 * Normalize timestamp to candle open time (round down to nearest minute, UTC)
 *
 * Exchange APIs (Bybit, Binance, etc.) have inconsistent timestamp semantics.
 * This function normalizes any timestamp to candle open time by:
 * - Rounding down to the nearest minute (zeroes seconds and milliseconds)
 * - Ensuring UTC timezone
 *
 * @param timestamp - Timestamp to normalize (Date, milliseconds since epoch, or ISO string)
 * @returns Date object representing candle open time in UTC
 *
 * @example
 * ```ts
 * // From Bybit/Binance millisecond timestamp
 * normalizeToOpenTime(1704096645123); // 2024-01-01T08:10:00.000Z
 *
 * // From Date object
 * normalizeToOpenTime(new Date('2024-01-01T08:10:45.123Z')); // 2024-01-01T08:10:00.000Z
 *
 * // From ISO string
 * normalizeToOpenTime('2024-01-01T08:10:45.123Z'); // 2024-01-01T08:10:00.000Z
 * ```
 */
export function normalizeToOpenTime(timestamp: Date | number | string): Date {
  // Convert to Date object if needed
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);

  // Round down to nearest minute (zero out seconds and milliseconds)
  const normalized = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      date.getUTCHours(),
      date.getUTCMinutes(),
      0, // seconds = 0
      0, // milliseconds = 0
    ),
  );

  return normalized;
}
