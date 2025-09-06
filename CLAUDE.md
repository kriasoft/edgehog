EdgeHog is an open-source algo trading SDK for TypeScript, Bun and TimescaleDB. Build, backtest, and run trading strategies with edge.

## Project Structure

```bash
edgehog/
├── docs/                   # Documentation
│   ├── adr/                # Architecture Decision Records
│   │   ├── 000-template.md # ADR template
│   │   ├── 001-runtime.md  # Execution runtime decision
│   │   └── ...
│   └── specs/              # Component specifications
│       └── slug.md
├── packages/
│   ├── edgehog/            # EdgeHog CLI (meta package)
│   ├── backtest/           # Backtesting engine
│   ├── db/                 # database migrations and schema management
│   ├── market/             # ingestion/backfill/query
│   ├── trading/            # trading ledger and execution engine
│   ├── types/              # shared types
│   └── utils/              # shared utilities
├── test/
│   ├── unit/               # Unit tests
│   ├── integration/        # Integration tests
│   ├── e2e/                # End-to-end tests
│   └── performance/        # Performance benchmarks
└── scripts/                # Build and packaging scripts
```

## Documentation

**ADRs** (`docs/adr/NNN-slug.md`): Architectural decisions (reference as ADR-NNN)  
**SPECs** (`docs/specs/slug.md`): Component specifications (reference as docs/specs/slug.md)

## Command

Use Bun instead of Node.js/npm/yarn/pnpm.

- `bun <file>` instead of `node <file>` or `ts-node <file>`
- `bun run <script>` instead of `npm run <script>`
- `bun install` instead of `npm install`
