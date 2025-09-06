// SPDX-FileCopyrightText: 2025-present EdgeHog
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Box, Text, useApp } from "ink";
import { useState } from "react";
import { version } from "../package.json";
import { CommandInput } from "./components/CommandInput.js";
import { Header } from "./components/Header.js";
import { ProcessList } from "./components/ProcessList.js";
import { SystemStatus } from "./components/SystemStatus.js";
import { useProcesses } from "./hooks/useProcesses.js";

export function Dashboard() {
  const { processes, systemStatus, loading } = useProcesses();
  const { exit } = useApp();
  const [lastRefresh, setLastRefresh] = useState(new Date());

  const handleRefresh = () => {
    setLastRefresh(new Date());
  };

  if (loading) {
    return (
      <Box padding={1}>
        <Text>Loading EdgeHog dashboard...</Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" padding={1}>
      <Header version={version} />

      <ProcessList processes={processes} />

      <SystemStatus status={systemStatus} />

      <Box marginTop={1} marginBottom={1}>
        <Text dimColor>Last refresh: {lastRefresh.toLocaleTimeString()}</Text>
      </Box>

      <CommandInput onExit={exit} onRefresh={handleRefresh} />
    </Box>
  );
}
