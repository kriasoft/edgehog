// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { Glob, sql } from "bun";
import { bybit } from "ccxt";
import { join } from "node:path";

// Drop existing tables
await sql`DROP SCHEMA IF EXISTS market CASCADE;`;

const schemaDir = join(import.meta.dir, "../schema");
const schemaFiles = (
  await Array.fromAsync(
    new Glob("*.sql").scan({
      cwd: schemaDir,
      onlyFiles: true,
      absolute: false,
    }),
  )
).sort();

// Execute schema files using psql
// This avoids transaction wrapping issues with continuous aggregates
for (const filename of schemaFiles) {
  const filePath = join(schemaDir, filename);
  console.log(`Executing schema file: ${filename}`);

  await Bun.$`psql ${process.env.DATABASE_URL} -f ${filePath}`;
}

console.log("✓ Database schema pushed successfully");

const exchangeId = 1;
const exchange = new bybit({ enableRateLimit: true });

// Insert exchange with explicit id, code, and name
await sql`INSERT INTO market.exchanges (id, code, name) OVERRIDING SYSTEM VALUE VALUES (${exchangeId}, ${exchange.id}, ${exchange.name});`;

const markets = await exchange.loadMarkets();

for (const symbol in markets) {
  const market = markets[symbol]!;

  // Extract limits and precision from market data
  const minQty = market.limits?.amount?.min ?? null;
  const maxQty = market.limits?.amount?.max ?? null;
  const minNotional = market.limits?.cost?.min ?? null;
  const maxNotional = market.limits?.cost?.max ?? null;
  const tickSize = market.precision?.price ?? null;
  const lotStep = market.precision?.amount ?? null;

  // Settlement asset for derivatives (futures/inverse); null for spot
  const settlementAsset = market.settleId ?? null;

  // Contract size for derivatives; null for spot
  const contractSize = market.contractSize ?? null;

  await sql`
    INSERT INTO market.instruments (
      exchange_id,
      code,
      symbol,
      base_asset,
      quote_asset,
      kind,
      margin_enabled,
      contract,
      settlement_asset,
      maker_fee,
      taker_fee,
      tick_size,
      lot_step,
      min_qty,
      max_qty,
      min_notional,
      max_notional,
      contract_size,
      is_active,
      metadata
    ) VALUES (
      ${exchangeId},
      ${market.id},
      ${market.symbol},
      ${market.base},
      ${market.quote},
      ${market.type},
      ${market.margin === true},
      ${market.contract === true},
      ${settlementAsset},
      ${market.maker ?? null},
      ${market.taker ?? null},
      ${tickSize},
      ${lotStep},
      ${minQty},
      ${maxQty},
      ${minNotional},
      ${maxNotional},
      ${contractSize},
      ${market.active},
      ${JSON.stringify(market.info)}
    );
  `;
}
