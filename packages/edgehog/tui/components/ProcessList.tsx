// SPDX-FileCopyrightText: 2025-present EdgeHog
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Box, Text } from "ink";
import type { Process } from "../../lib/process-manager.js";

interface ProcessListProps {
  processes: Process[];
}

export function ProcessList({ processes }: ProcessListProps) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold underline>
        Running Processes
      </Text>

      {processes.length === 0 ? (
        <Box marginTop={1}>
          <Text dimColor>No processes running</Text>
        </Box>
      ) : (
        <Box flexDirection="column" marginTop={1}>
          {processes.map((process) => (
            <Box key={process.id} gap={2}>
              <Text color={process.status === "running" ? "green" : "red"}>
                {process.status === "running" ? "●" : "○"}
              </Text>
              <Text bold>{process.name}</Text>
              <Text dimColor>│</Text>
              <Text>{process.status}</Text>
              <Text dimColor>│</Text>
              <Text dimColor>{process.uptime}</Text>
              {process.pnl && (
                <>
                  <Text dimColor>│</Text>
                  <Text
                    color={process.pnl.startsWith("+") ? "green" : "red"}
                    bold
                  >
                    {process.pnl}
                  </Text>
                </>
              )}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
