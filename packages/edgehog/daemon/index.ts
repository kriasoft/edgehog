#!/usr/bin/env bun
// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

import { homedir } from "node:os";
import { mkdir, chmod } from "node:fs/promises";
import { randomBytes } from "node:crypto";

const home = homedir();
const edgehogDir = `${home}/.edgehog`;

// Ensure ~/.edgehog directory exists
await mkdir(edgehogDir, { recursive: true });

// Generate random token for auth
const token = randomBytes(32).toString("hex");
const tokenPath = `${edgehogDir}/daemon.token`;
await Bun.write(tokenPath, token);
await chmod(tokenPath, 0o600);

// Graceful shutdown
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

// WebSocket server for TUI/CLI/Web communication
const server = Bun.serve({
  port: 0, // Auto-assign ephemeral port
  hostname: "127.0.0.1", // Localhost only

  fetch(req, server) {
    // Validate token before WebSocket upgrade
    const url = new URL(req.url);
    const clientToken = url.searchParams.get("token");

    if (clientToken !== token) {
      return new Response("Unauthorized", { status: 401 });
    }

    // Upgrade to WebSocket
    if (server.upgrade(req)) {
      return; // Upgraded
    }
    return new Response("EdgeHog Daemon", { status: 200 });
  },

  websocket: {
    message(ws, message) {
      // Handle commands from TUI/CLI
      console.log("Received:", message);
      ws.send(JSON.stringify({ status: "ok" }));
    },
    open(ws) {
      console.log("Client connected");
    },
    close(ws) {
      console.log("Client disconnected");
    },
  },
});

// Write assigned port to file
const portPath = `${edgehogDir}/daemon.port`;
await Bun.write(portPath, server.port.toString());

console.log(`EdgeHog daemon running on 127.0.0.1:${server.port}`);

// Keep process alive
await new Promise(() => {});
