# TypeScript Configuration for EdgeHog Monorepo

## Overview

This document explains the TypeScript configuration structure for the EdgeHog monorepo. The configuration uses **TypeScript Project References** with a shared base configuration to optimize type checking, IDE performance, and enforce architectural boundaries between packages.

**Key Design Decision:** TypeScript files are published directly to NPM (targeting Bun runtime). No compilation step is needed. All packages export `.ts` files directly without a `dist/` directory.

## Configuration Files

### 1. **tsconfig.base.json** (Root level)

Shared base configuration extended by all other tsconfig files. Contains common compiler options for the entire monorepo.

**Key features:**

- ESNext target and module preservation for Bun runtime
- Strict type checking enabled
- Path aliases for clean inter-package imports (`@edgehog/*`)
- Bundler module resolution for modern tooling

```json
{
  "compilerOptions": {
    "lib": ["ESNext"],
    "target": "ESNext",
    "module": "Preserve",
    "moduleDetection": "force",
    "strict": true,
    "paths": {
      "@edgehog/types": ["packages/types/index.ts"],
      "@edgehog/utils": ["packages/utils/index.ts"],
      "@edgehog/db": ["packages/db/index.ts"],
      "@edgehog/market": ["packages/market/index.ts"],
      "@edgehog/trading": ["packages/trading/index.ts"],
      "@edgehog/backtest": ["packages/backtest/index.ts"],
      "edgehog": ["packages/edgehog/index.ts"]
    }
  }
}
```

### 2. **tsconfig.json** (Root level)

Enables TypeScript Project References for the entire monorepo. This file defines the dependency graph between packages.

**Key features:**

- Extends `tsconfig.base.json`
- Sets `composite: true` to enable project references
- Defines references to all packages in dependency order
- Empty `include` array (root doesn't contain source code)

**Dependency ordering** (types → utilities → infrastructure → features → CLI):

```
packages/types (foundation - no dependencies)
  ↓
packages/utils (depends on types)
  ↓
packages/db (depends on types, utils)
  ↓
packages/market (depends on types, utils, db)
packages/trading (depends on types, utils, db)
packages/backtest (depends on types, utils, db, market)
  ↓
packages/edgehog (meta package - depends on all packages)
```

### 3. **tsconfig.test.json** (Root level)

Test configuration file extending the base configuration with test-specific settings.

**Key features:**

- Includes additional DOM types for test utilities
- Configured for Bun test types
- Matches `**/*.test.ts` and `**/*.spec.ts` files
- Can be used with: `tsc --project tsconfig.test.json --noEmit`

```json
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "types": ["bun"]
  },
  "include": ["**/*.test.ts", "**/*.spec.ts"]
}
```

### 4. **packages/\*/tsconfig.json** (Package level)

Each package has its own tsconfig file extending the base configuration with package-specific settings and project references.

**Common pattern:**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "composite": true
  },
  "references": [{ "path": "../types" }, { "path": "../utils" }],
  "include": ["**/*.ts", "**/*.json"],
  "exclude": ["node_modules", "**/*.test.ts", "**/*.spec.ts"]
}
```

**Key settings per package:**

- `composite: true` - enables incremental builds and project references
- `references` - declares dependencies on other packages (in order)
- `include` - includes all `.ts` and `.json` files (published directly, no compilation)
- `exclude` - excludes test files, node_modules, and type definition files

**Package structure:**
Each package should have:

- `index.ts` - main entry point (exported by package.json)
- `package.json` - with exports pointing to `.ts` files directly (no `dist/`)
- Other `.ts` files at root level or organized in subdirectories

## Packages Structure

| Package             | Dependencies             | Purpose                                   |
| ------------------- | ------------------------ | ----------------------------------------- |
| `@edgehog/types`    | None                     | Shared TypeScript types and interfaces    |
| `@edgehog/utils`    | types                    | Shared utility functions and helpers      |
| `@edgehog/db`       | types, utils             | Database migrations and schema management |
| `@edgehog/market`   | types, utils, db         | Market data ingestion and querying        |
| `@edgehog/trading`  | types, utils, db         | Trading ledger and execution engine       |
| `@edgehog/backtest` | types, utils, db, market | Backtesting engine for strategies         |
| `edgehog`           | all above                | CLI and main package (meta package)       |

## Usage

### Type checking the entire monorepo

```bash
# Check all projects
bunx tsc --noEmit

# Check with incremental build (faster on subsequent runs)
bunx tsc --incremental --noEmit
```

### Type checking individual packages

```bash
# Type check specific package
bunx tsc --noEmit --project packages/market/tsconfig.json

# With incremental builds
bunx tsc --incremental --noEmit --project packages/market/tsconfig.json
```

### Type checking tests

```bash
# Check all test files
bunx tsc --noEmit --project tsconfig.test.json
```

### IDE Integration

Most TypeScript-aware IDEs (VS Code, WebStorm, etc.) automatically detect and use the appropriate tsconfig files:

- For files in `packages/*/src/**/*.ts`, the IDE uses `packages/*/tsconfig.json`
- For test files, the IDE may use `tsconfig.test.json`
- Path aliases from `tsconfig.base.json` are recognized for intellisense and navigation

## Benefits

### 1. **Type Safety & Isolation**

- Each package is type-checked in isolation
- Changes in one package don't trigger full re-type-check
- Circular dependencies are caught immediately

### 2. **IDE Performance**

- Faster IDE responsiveness due to incremental type checking
- Better symbol navigation and autocomplete
- Reduced memory usage for large monorepos

### 3. **Build Optimization**

- Only modified packages are re-checked
- Parallel type checking across packages
- Faster CI/CD pipelines

### 4. **Architectural Enforcement**

- Project references make the dependency graph explicit
- Prevents accidental circular dependencies
- Clear contract between packages via public types

### 5. **DRY Principle**

- `tsconfig.base.json` is the single source of truth
- Changes to compiler options apply to all packages automatically
- Per-package overrides when needed

## Path Aliases

All packages use `@edgehog/*` path aliases for clean imports, with the main package using `edgehog`:

```typescript
// Instead of
import { Market } from "../../../market/src/index";

// Use
import { Market } from "@edgehog/market";

// For the main package
import { cli } from "edgehog";
```

Path aliases are defined in `tsconfig.base.json` and inherited by all package configurations.

## Best Practices

1. **Use path aliases** - Always import from `@edgehog/*` packages instead of relative paths
2. **Update references** - When a package gains a new dependency, add it to the `references` array
3. **Declare dependencies** - Update `package.json` dependencies when adding cross-package imports
4. **Exclude tests** - Tests are excluded from compilation (handled by Bun test runner)
5. **Use composite mode** - Keep `composite: true` in all package tsconfig files

## Troubleshooting

### Type errors for @edgehog/\* imports

**Issue:** "Cannot find module" error for @edgehog/\* imports

**Solution:**

1. Verify the path alias is defined in `tsconfig.base.json`
2. Check that the imported package has an `index.ts` file
3. Ensure the imported package is in the `references` array of your package's tsconfig.json
4. Rebuild type definitions: `bunx tsc --build --force`

### IDE not recognizing imports

**Issue:** IDE shows red squiggles for valid imports

**Solution:**

1. Reload the TypeScript language server (Ctrl+Shift+P → "TypeScript: Restart TS Server")
2. Clear IDE cache (delete `.vscode/` folder or equivalent)
3. Verify `tsconfig.json` is at the correct location

### Slow type checking

**Issue:** `bunx tsc --noEmit` takes too long

**Solution:**

1. Use incremental builds: `bunx tsc --incremental --noEmit`
2. Check for circular dependencies: `bunx tsc --listFilesOnly`
3. Consider increasing Node.js max memory if needed

## References

- [TypeScript Project References Documentation](https://www.typescriptlang.org/docs/handbook/project-references.html)
- [TypeScript Compiler Options](https://www.typescriptlang.org/tsconfig)
- [Bun Runtime Documentation](https://bun.sh/docs)
