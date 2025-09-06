// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import type { sql } from "bun";

export async function introspect(db: typeof sql) {
  const tables = await db`
    SELECT tablename
    FROM pg_catalog.pg_tables
    WHERE schemaname != 'pg_catalog' AND schemaname != 'information_schema';
  `;
  return tables.map((table: any) => table.tablename);
}
