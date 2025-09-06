// SPDX-FileCopyrightText: 2025-present EdgeHog
// SPDX-License-Identifier: AGPL-3.0-or-later

import { TextInput } from "@inkjs/ui";
import { Box, Text } from "ink";
import { useState } from "react";
import {
  getCommandSuggestions,
  parseCommand,
} from "../../lib/command-parser.js";

interface CommandInputProps {
  onExit: () => void;
  onRefresh: () => void;
}

export function CommandInput({ onExit, onRefresh }: CommandInputProps) {
  const [value, setValue] = useState("");
  const [feedback, setFeedback] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const suggestions = getCommandSuggestions(value);

  const handleSubmit = async () => {
    if (!value.trim()) {
      return;
    }

    const { command, args, error } = parseCommand(value);

    if (error) {
      setFeedback({ message: error, type: "error" });
      setTimeout(() => setFeedback(null), 3000);
      return;
    }

    if (!command) {
      setFeedback({ message: "Unknown command", type: "error" });
      setTimeout(() => setFeedback(null), 3000);
      return;
    }

    // Handle special commands
    if (command.name === "/exit" || command.name === "/quit") {
      onExit();
      return;
    }

    if (command.name === "/refresh") {
      onRefresh();
      setFeedback({ message: "Refreshed", type: "success" });
      setTimeout(() => setFeedback(null), 2000);
      setValue("");
      return;
    }

    // Execute command
    try {
      await command.action(args);
      setFeedback({
        message: `Executed: ${command.name} ${args.join(" ")}`,
        type: "success",
      });
      setTimeout(() => setFeedback(null), 3000);
      setValue("");
    } catch (err) {
      setFeedback({
        message: `Error: ${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  return (
    <Box flexDirection="column">
      {feedback && (
        <Box marginBottom={1}>
          <Text color={feedback.type === "error" ? "red" : "green"}>
            {feedback.message}
          </Text>
        </Box>
      )}

      <Box
        borderStyle="round"
        borderColor="gray"
        paddingX={1}
        flexDirection="column"
      >
        <Box>
          <Text dimColor>&gt; </Text>
          <TextInput
            value={value}
            onChange={setValue}
            onSubmit={handleSubmit}
            placeholder="Type / to see commands..."
            suggestions={suggestions}
          />
        </Box>

        {suggestions.length > 0 && value.trim() && (
          <Box marginTop={1} gap={1}>
            {suggestions.slice(0, 5).map((suggestion, index) => (
              <Text key={index} dimColor>
                {suggestion}
              </Text>
            ))}
            {suggestions.length > 5 && (
              <Text dimColor>...{suggestions.length - 5} more</Text>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}
