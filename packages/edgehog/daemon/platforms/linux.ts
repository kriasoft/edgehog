// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";

export async function start(daemonPath: string): Promise<void> {
  const home = homedir();
  const servicePath = `${home}/.config/systemd/user/edgehog.service`;

  // Detect if using compiled executable or dev mode (bun + .ts)
  const isCompiled = !daemonPath.endsWith(".ts");
  let execStart: string;

  if (isCompiled) {
    // Production: Use standalone executable
    execStart = daemonPath;
  } else {
    // Development: Use bun to execute TypeScript
    const bunPath = (await Bun.$`which bun`.text()).trim();
    execStart = `${bunPath} ${daemonPath}`;
  }

  const service = `[Unit]
Description=EdgeHog Daemon
After=network.target

[Service]
Type=simple
ExecStart=${execStart}
Restart=always
RestartSec=3

[Install]
WantedBy=default.target`;

  await mkdir(`${home}/.config/systemd/user`, { recursive: true });
  await Bun.write(servicePath, service.trim());
  await Bun.$`systemctl --user daemon-reload`;
  await Bun.$`systemctl --user enable --now edgehog`;

  // Enable linger to ensure service starts on boot (even without user login)
  await Bun.$`loginctl enable-linger $USER`.nothrow();
}

export async function stop(): Promise<void> {
  await Bun.$`systemctl --user stop edgehog`;
}

export async function isRunning(): Promise<boolean> {
  const result = await Bun.$`systemctl --user is-active edgehog`
    .quiet()
    .nothrow();
  return result.text().trim() === "active";
}
