// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import * as darwin from "./platforms/darwin.js";
import * as linux from "./platforms/linux.js";
import * as windows from "./platforms/windows.js";

const PLATFORM_MANAGERS = {
  darwin,
  linux,
  win32: windows,
} as const;

type Platform = keyof typeof PLATFORM_MANAGERS;

function getPlatformManager() {
  const platform = process.platform as Platform;
  const manager = PLATFORM_MANAGERS[platform];

  if (!manager) {
    throw new Error(`Unsupported platform: ${platform}`);
  }

  return manager;
}

export async function start(): Promise<void> {
  const home = homedir();

  // Detect if running as compiled binary or dev mode
  const isCompiled = !import.meta.path.endsWith(".ts");
  const daemonPath = isCompiled
    ? process.execPath // Use compiled executable path
    : resolve(import.meta.dir, "./index.ts"); // Use TypeScript source (dev mode)

  // Ensure ~/.edgehog directory exists
  await mkdir(`${home}/.edgehog`, { recursive: true });

  const manager = getPlatformManager();
  await manager.start(daemonPath);

  const platformName =
    process.platform === "darwin"
      ? "launchd"
      : process.platform === "linux"
        ? "systemd"
        : "sc.exe";

  console.log(`✓ EdgeHog daemon started (${platformName})`);
}

export async function stop(): Promise<void> {
  const manager = getPlatformManager();
  await manager.stop();

  const platformName =
    process.platform === "darwin"
      ? "launchd"
      : process.platform === "linux"
        ? "systemd"
        : "sc.exe";

  console.log(`✓ EdgeHog daemon stopped (${platformName})`);
}

export async function isRunning(): Promise<boolean> {
  const manager = getPlatformManager();
  return await manager.isRunning();
}

export async function status(): Promise<"running" | "stopped"> {
  return (await isRunning()) ? "running" : "stopped";
}
