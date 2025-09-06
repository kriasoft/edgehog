# @edgehog/backtest

Backtesting engine for EdgeHog trading strategies.

## Overview

This package provides the backtesting engine for testing trading strategies against historical data with:

- **Historical simulation**: Replay strategies against past market data
- **Performance metrics**: Calculate returns, Sharpe ratio, drawdowns
- **Trade replay**: Step-by-step execution replay
- **Multiple timeframes**: Test across different time intervals

## Usage

```typescript
import { backtest } from "@edgehog/backtest";
```

## Package Structure

```
packages/backtest/
├── index.ts         # TypeScript exports
└── package.json
```
