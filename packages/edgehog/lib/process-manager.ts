// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

export interface Process {
  id: string;
  name: string;
  status: "running" | "stopped" | "error";
  uptime: string;
  pnl?: string;
}

export interface SystemStatus {
  database: {
    connected: boolean;
    type: string;
    trades: number;
  };
  uptime: string;
}

/**
 * Get list of running EdgeHog processes
 * TODO: Replace with real process data from daemon/DB
 */
export async function getProcesses(): Promise<Process[]> {
  // Mock data for now
  return [
    {
      id: "1",
      name: "trade-btc-usdt",
      status: "running",
      uptime: "2h 15m",
      pnl: "+2.3%",
    },
    {
      id: "2",
      name: "backtest-eth",
      status: "running",
      uptime: "45m",
    },
  ];
}

/**
 * Get system status information
 * TODO: Connect to real database and system metrics
 */
export async function getSystemStatus(): Promise<SystemStatus> {
  // Mock data for now
  return {
    database: {
      connected: true,
      type: "SQLite",
      trades: 1247,
    },
    uptime: "5d 3h 22m",
  };
}
