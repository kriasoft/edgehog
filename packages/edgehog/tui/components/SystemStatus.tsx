// SPDX-FileCopyrightText: 2025-present EdgeHog
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Box, Text } from "ink";
import type { SystemStatus as SystemStatusType } from "../../lib/process-manager.js";

interface SystemStatusProps {
  status: SystemStatusType | null;
}

export function SystemStatus({ status }: SystemStatusProps) {
  if (!status) {
    return (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold underline>
          System Status
        </Text>
        <Box marginTop={1}>
          <Text dimColor>Loading...</Text>
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold underline>
        System Status
      </Text>

      <Box marginTop={1} flexDirection="column">
        <Box gap={1}>
          <Text color={status.database.connected ? "green" : "red"}>
            {status.database.connected ? "✓" : "✗"}
          </Text>
          <Text>Database:</Text>
          <Text bold>{status.database.type}</Text>
          <Text dimColor>│</Text>
          <Text dimColor>{status.database.trades.toLocaleString()} trades</Text>
        </Box>

        <Box gap={1} marginTop={1}>
          <Text dimColor>Uptime:</Text>
          <Text>{status.uptime}</Text>
        </Box>
      </Box>
    </Box>
  );
}
