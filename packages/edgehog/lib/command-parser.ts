// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

export interface Command {
  name: string;
  description: string;
  syntax: string;
  action: (args: string[]) => Promise<void> | void;
}

export const COMMANDS: Command[] = [
  {
    name: "/start",
    description: "Start a trading process",
    syntax: "/start [process]",
    action: async (args) => {
      console.log(`Starting ${args[0] || "all processes"}...`);
      // TODO: Implement start logic
    },
  },
  {
    name: "/stop",
    description: "Stop a trading process",
    syntax: "/stop [process]",
    action: async (args) => {
      console.log(`Stopping ${args[0] || "all processes"}...`);
      // TODO: Implement stop logic
    },
  },
  {
    name: "/restart",
    description: "Restart a trading process",
    syntax: "/restart [process]",
    action: async (args) => {
      console.log(`Restarting ${args[0] || "all processes"}...`);
      // TODO: Implement restart logic
    },
  },
  {
    name: "/backtest",
    description: "Run backtesting",
    syntax: "/backtest [strategy]",
    action: async (args) => {
      console.log(`Running backtest for ${args[0] || "default strategy"}...`);
      // TODO: Implement backtest logic
    },
  },
  {
    name: "/trade",
    description: "Start live trading",
    syntax: "/trade [strategy]",
    action: async (args) => {
      console.log(
        `Starting live trading with ${args[0] || "default strategy"}...`,
      );
      // TODO: Implement trade logic
    },
  },
  {
    name: "/logs",
    description: "Show process logs",
    syntax: "/logs [process]",
    action: async (args) => {
      console.log(`Showing logs for ${args[0] || "all processes"}...`);
      // TODO: Implement logs logic
    },
  },
  {
    name: "/shell",
    description: "Open interactive shell",
    syntax: "/shell",
    action: async () => {
      console.log("Opening shell...");
      // TODO: Implement shell logic
    },
  },
  {
    name: "/refresh",
    description: "Refresh dashboard data",
    syntax: "/refresh",
    action: () => {
      console.log("Refreshing...");
      // Handled by Dashboard component
    },
  },
  {
    name: "/clear",
    description: "Clear console",
    syntax: "/clear",
    action: () => {
      console.clear();
    },
  },
  {
    name: "/exit",
    description: "Exit dashboard",
    syntax: "/exit",
    action: () => {
      // Handled by Dashboard component
    },
  },
  {
    name: "/quit",
    description: "Exit dashboard",
    syntax: "/quit",
    action: () => {
      // Handled by Dashboard component
    },
  },
];

/**
 * Parse command string and extract command name and arguments
 */
export function parseCommand(input: string): {
  command: Command | null;
  args: string[];
  error?: string;
} {
  const trimmed = input.trim();

  if (!trimmed.startsWith("/")) {
    return {
      command: null,
      args: [],
      error: 'Commands must start with "/"',
    };
  }

  const parts = trimmed.split(/\s+/);
  const commandName = parts[0].toLowerCase();
  const args = parts.slice(1);

  const command = COMMANDS.find((cmd) => cmd.name === commandName);

  if (!command) {
    return {
      command: null,
      args,
      error: `Unknown command: ${commandName}`,
    };
  }

  return { command, args };
}

/**
 * Get autocomplete suggestions based on input
 */
export function getCommandSuggestions(input: string): string[] {
  const trimmed = input.trim().toLowerCase();

  if (!trimmed || trimmed === "/") {
    // Show all commands
    return COMMANDS.map((cmd) => cmd.syntax);
  }

  // Filter commands that start with the input
  return COMMANDS.filter((cmd) => cmd.name.startsWith(trimmed)).map(
    (cmd) => cmd.syntax,
  );
}
