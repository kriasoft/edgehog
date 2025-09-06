---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
  name: "EdgeHog"
  text: "Algo trading toolkit for TypeScript developers"
  tagline: "Built on Bun for sub-millisecond performance. PostgreSQL 17 + TimescaleDB for market data. 100+ exchanges via CCXT."
  actions:
    - theme: brand
      text: Get Started
      link: /getting-started
    - theme: alt
      text: View on GitHub
      link: https://github.com/kriasoft/edgehog

features:
  - icon: 🚀
    title: Bun-Powered Performance
    details: Built on Bun runtime for sub-millisecond startup times and 3-4x faster execution than Node.js. Zero configuration TypeScript support with native database drivers.
  - icon: 🌐
    title: 100+ Exchange Support
    details: Trade across all major exchanges via CCXT foundation. Unified API with WebSocket streaming for real-time market data and order updates.
  - icon: 📊
    title: Time-Series Market Data
    details: PostgreSQL 17 + TimescaleDB for optimized market data storage. 10-100x faster time-range queries with automatic compression reducing disk usage by 90%.
  - icon: 🎯
    title: Event-Sourced Architecture
    details: Complete audit trail with immutable event sourcing. Perfect backtesting accuracy through deterministic event replay and time-travel debugging.
  - icon: 🔧
    title: TypeScript-First Development
    details: Strict TypeScript with full type safety across the entire stack. Modern async/await patterns with Bun's native ESM support.
  - icon: 🧪
    title: Advanced Backtesting
    details: Event-driven backtesting engine that replays historical scenarios with exact precision. No look-ahead bias with portfolio reconciliation from execution history.
---
