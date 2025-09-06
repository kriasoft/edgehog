# @edgehog/types

Shared TypeScript types for EdgeHog trading platform.

## Overview

This package provides shared type definitions used across all EdgeHog packages:

- **Market data types**: OHLCV, trades, order book
- **Trading types**: Orders, positions, executions
- **Exchange types**: Exchange info, instrument definitions
- **Common types**: Timestamps, currencies, intervals

## Usage

```typescript
import type { OHLCV, Order, Position } from "@edgehog/types";
```

## Package Structure

```
packages/types/
├── index.ts         # TypeScript exports
└── package.json
```
