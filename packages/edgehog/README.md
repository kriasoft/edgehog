# EdgeHog

Open-source algo trading SDK for TypeScript & Bun.

## Installation

```bash
bun install edgehog
```

## Usage

```bash
# Launch TUI dashboard
edgehog

# Start EdgeHog Daemon
edgehog start

# Stop EdgeHog Daemon
edgehog stop

# Launch web dashboard
edgehog app

# Database operations
edgehog db create
edgehog db migrate
edgehog db reset
```

## Commands

- `edgehog` - Launch TUI dashboard (launches EdgeHog Daemon if not running)
- `edgehog start` - Start EdgeHog Daemon
- `edgehog stop` - Stop EdgeHog Daemon
- `edgehog app` - Launch web dashboard (https://edgehog.app)
- `edgehog db create` - Create database schema
- `edgehog db migrate` - Run database migrations
- `edgehog db reset` - Drop and recreate database

## Package Structure

```
packages/edgehog/
├── commands/        # CLI commands
├── daemon/          # Daemon process management
├── lib/             # Library utilities
├── tui/             # Terminal UI components
├── index.ts         # TypeScript exports
├── cli.ts           # CLI entry point
└── package.json
```
