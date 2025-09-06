#!/usr/bin/env bun
// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

/**
 * EdgeHog CLI Executable Entry Point
 * This file is used as the bin target in package.json
 */

import { cli } from "./index.ts";

cli().catch((err) => {
  console.error(err);
  process.exit(1);
});
