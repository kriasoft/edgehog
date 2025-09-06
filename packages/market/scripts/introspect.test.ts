// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "bun:test";
import { SQL } from "bun";
import { introspect } from "./introspect";

const sql = new SQL(process.env.DATABASE_URL!);

test("introspect should return table information", async () => {
  await sql`CREATE TABLE IF NOT EXISTS test_users (id serial primary key, name text)`;

  const tables = await introspect(sql);

  expect(tables).toContain("test_users");

  await sql`DROP TABLE test_users`;
});
