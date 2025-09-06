# EdgeHog

> **Status: Work in progress.** APIs will change. Not suitable for production use.

Open-source algorithmic trading SDK for TypeScript and [Bun](https://bun.sh/). Build, backtest, and run crypto trading strategies — backed by [TimescaleDB](https://www.timescale.com/) for time-series storage.

## Packages

| Package | Description |
| --- | --- |
| [`edgehog`](./packages/edgehog/) | CLI and meta package |
| [`@edgehog/market`](./packages/market/) | Market data ingestion, backfill, and queries |
| [`@edgehog/backtest`](./packages/backtest/) | Backtesting engine |
| [`@edgehog/trading`](./packages/trading/) | Trading ledger and execution engine |
| [`@edgehog/db`](./packages/db/) | Database migrations and schema management |
| [`@edgehog/types`](./packages/types/) | Shared TypeScript types |
| [`@edgehog/utils`](./packages/utils/) | Shared utilities |

## Requirements

- [Bun](https://bun.sh/) v1.3+
- [PostgreSQL](https://www.postgresql.org/) 17 with [TimescaleDB](https://www.timescale.com/) extension

## Getting Started

```bash
# Install dependencies
bun install

# Create and migrate the database
bun edgehog db create
```

## License

Source code is available under the [Apache 2.0 License](./LICENSE).
Copyright © 2025-present [Kriasoft](https://kriasoft.com).
