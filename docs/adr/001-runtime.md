# ADR-001: Bun as Primary Runtime

## Metadata

- **Date**: 2025-10-19
- **Status**: Accepted
- **Tags**: runtime, performance, developer-experience, tooling

## Context

EdgeHog requires a high-performance runtime environment for building a production-grade algorithmic trading SDK. The runtime needs to support:

- High-throughput market data processing with minimal latency
- WebSocket connections for real-time exchange data feeds
- Fast startup times for CLI commands
- Built-in TypeScript support without compilation overhead
- Native SQLite/PostgreSQL 17 connectivity for market data storage
- Efficient file I/O for historical data management
- Modern JavaScript/TypeScript features
- Potential integration with native C/C++ libraries for performance-critical operations

While modern Node.js (v20+) can execute TypeScript files with type stripping, it still has slower startup times, requires external dependencies for many core features we need, and lacks the integrated tooling that comes with Bun.

## Decision

We have chosen **Bun** as the primary runtime for EdgeHog. Bun is an all-in-one JavaScript runtime that includes:

- Native TypeScript execution with full type checking (not just type stripping)
- Built-in test runner, package manager, and bundler
- Significantly faster startup times (4-10x faster than Node.js)
- Native SQLite support via `bun:sqlite`
- PostgreSQL 17 support via `Bun.sql`
- Built-in WebSocket server with better performance
- Native file I/O APIs optimized for speed
- Foreign Function Interface (FFI) via `bun:ffi` for calling native C/C++ libraries without compilation
- Compatible with most npm packages

This choice aligns with our goal of providing a high-performance trading SDK with excellent developer experience.

## Alternatives Considered

### Node.js (v20+) with native TypeScript support

- **Pros**: Mature ecosystem, wide adoption, extensive documentation, native .ts file execution with type stripping
- **Cons**: Slower startup times, requires external dependencies for WebSockets/SQLite/PostgreSQL 17, separate tools for testing/bundling/package management, no built-in FFI (requires node-ffi-napi or similar with complex setup)

### Deno

- **Pros**: Built-in TypeScript, secure by default, modern APIs
- **Cons**: Smaller ecosystem, incompatible with some npm packages, different module system

## Consequences

### Benefits

- **Performance**: 4-10x faster startup for CLI commands, crucial for responsive trading tools
- **Developer Experience**: No build step for TypeScript, integrated tooling reduces configuration
- **Reduced Dependencies**: Built-in features eliminate need for ws, node-sqlite3, postgres, and build tools
- **Unified Tooling**: Single runtime for development, testing, and production
- **Cost Efficiency**: Lower resource usage for high-frequency operations
- **Native Integration**: `bun:ffi` enables direct calls to C/C++ libraries (e.g., TA-Lib for technical indicators) without compilation or bindings, critical for performance-sensitive trading algorithms

### Risks

- **Ecosystem Maturity**: Bun is newer than Node.js, may have undiscovered edge cases
- **Compatibility**: Some npm packages may not work correctly (though compatibility is high)
- **Team Familiarity**: Developers may need to learn Bun-specific APIs

### Mitigations

- Maintain compatibility layer for critical Node.js APIs if needed
- Document Bun-specific patterns and gotchas
- Monitor Bun's stability and have contingency plan to migrate if necessary
- Test thoroughly with our target npm dependencies

## References

- [Bun Documentation](https://bun.com/docs)
- [Node.js Compatibility](https://bun.com/docs/runtime/nodejs-apis)
- [Bun FFI Documentation](https://bun.com/reference/bun/ffi)
