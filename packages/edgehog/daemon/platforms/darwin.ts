// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";

export async function start(daemonPath: string): Promise<void> {
  const home = homedir();
  const plistPath = `${home}/Library/LaunchAgents/dev.edgehog.daemon.plist`;

  // Detect if using compiled executable or dev mode (bun + .ts)
  const isCompiled = !daemonPath.endsWith(".ts");
  let programArgs: string;

  if (isCompiled) {
    // Production: Use standalone executable
    programArgs = `  <array>
    <string>${daemonPath}</string>
  </array>`;
  } else {
    // Development: Use bun to execute TypeScript
    const bunPath = (await Bun.$`which bun`.text()).trim();
    programArgs = `  <array>
    <string>${bunPath}</string>
    <string>${daemonPath}</string>
  </array>`;
  }

  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.edgehog.daemon</string>
  <key>ProgramArguments</key>
${programArgs}
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${home}/.edgehog/daemon.log</string>
  <key>StandardErrorPath</key>
  <string>${home}/.edgehog/daemon.error.log</string>
</dict>
</plist>`;

  await mkdir(`${home}/Library/LaunchAgents`, { recursive: true });
  await Bun.write(plistPath, plist.trim());
  await Bun.$`launchctl load ${plistPath}`;
}

export async function stop(): Promise<void> {
  const home = homedir();
  const plistPath = `${home}/Library/LaunchAgents/dev.edgehog.daemon.plist`;
  await Bun.$`launchctl unload ${plistPath}`;
}

export async function isRunning(): Promise<boolean> {
  const result = await Bun.$`launchctl list`.quiet().nothrow();
  return result.text().includes("dev.edgehog.daemon");
}
