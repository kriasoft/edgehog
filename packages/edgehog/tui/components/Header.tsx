// SPDX-FileCopyrightText: 2025-present EdgeHog
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Box, Text } from "ink";

interface HeaderProps {
  version: string;
}

export function Header({ version }: HeaderProps) {
  return (
    <Box
      borderStyle="round"
      borderColor="cyan"
      paddingX={2}
      paddingY={0}
      marginBottom={1}
    >
      <Text bold color="cyan">
        EdgeHog Dashboard
      </Text>
      <Text dimColor> v{version}</Text>
    </Box>
  );
}
