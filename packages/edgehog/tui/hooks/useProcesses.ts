// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from "react";
import {
  getProcesses,
  getSystemStatus,
  type Process,
  type SystemStatus,
} from "../../lib/process-manager.js";

export function useProcesses(refreshInterval = 2000) {
  const [processes, setProcesses] = useState<Process[]>([]);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const [procs, status] = await Promise.all([
          getProcesses(),
          getSystemStatus(),
        ]);
        setProcesses(procs);
        setSystemStatus(status);
        setLoading(false);
      } catch (error) {
        console.error("Error fetching data:", error);
        setLoading(false);
      }
    }

    fetchData();
    const interval = setInterval(fetchData, refreshInterval);

    return () => clearInterval(interval);
  }, [refreshInterval]);

  return { processes, systemStatus, loading };
}
