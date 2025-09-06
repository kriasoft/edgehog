// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

export async function shell(): Promise<void> {
  console.log("Welcome to EdgeHog Shell. Type 'exit' to quit.");

  const { stdin, stdout } = process;

  stdout.write("> ");

  for await (const line of console) {
    if (line.trim() === "exit") {
      break;
    }
    console.log(`You entered: ${line}`);
    stdout.write("> ");
  }

  console.log("Exiting EdgeHog Shell.");
}
