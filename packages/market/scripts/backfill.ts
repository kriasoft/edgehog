// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { bybit } from "ccxt";

const exchangeId = 1;
const exchange = new bybit({ enableRateLimit: true });
