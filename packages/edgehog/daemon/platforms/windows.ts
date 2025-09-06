// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { homedir } from "node:os";

export async function start(daemonPath: string): Promise<void> {
  const home = homedir();
  const edgehogDir = `${home}\\.edgehog`;

  // Determine binary path (compiled .exe or bun + .ts in dev mode)
  const isCompiled = daemonPath.endsWith(".exe");
  let binPath: string;

  if (isCompiled) {
    // Production: Use standalone executable
    binPath = daemonPath;
  } else {
    // Development: Use bun to execute TypeScript
    const bunPath = (await Bun.$`where bun`.text()).trim();
    binPath = `"${bunPath}" "${daemonPath}"`;
  }

  // Create service using sc.exe
  await Bun.$`sc create EdgeHog binPath= "${binPath}" start= auto`.nothrow();

  // Configure failure recovery (auto-restart on crash)
  await Bun.$`sc failure EdgeHog reset= 86400 actions= restart/5000/restart/5000/restart/5000`.nothrow();

  // Start the service
  await Bun.$`sc start EdgeHog`;
}

export async function stop(): Promise<void> {
  await Bun.$`sc stop EdgeHog`;
}

export async function isRunning(): Promise<boolean> {
  const result = await Bun.$`sc query EdgeHog`.quiet().nothrow();
  return result.text().includes("RUNNING");
}
