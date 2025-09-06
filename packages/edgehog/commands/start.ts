// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { start as startDaemon } from "../daemon/service.js";

export async function start(): Promise<void> {
  await startDaemon();
}
