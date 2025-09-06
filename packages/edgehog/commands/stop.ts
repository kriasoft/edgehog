// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { stop as stopDaemon } from "../daemon/service.js";

export async function stop(): Promise<void> {
  try {
    await stopDaemon();
  } catch (error) {
    console.error("✗ Failed to stop daemon:", error);
    process.exit(1);
  }
}
