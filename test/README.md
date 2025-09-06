# EdgeHog Test Suite

Comprehensive testing strategy using **Bun's native test runner** for speed and developer experience, with **Node.js/Deno compatibility validation** in CI/CD.

## Test Organization

```bash
packages/
├── db/
│   ├── index.test.ts              # Unit tests (source code)
│   └── index.node.test.ts         # Node.js compatibility tests (dist/)
├── market/
│   ├── ingestion/
│   │   ├── pipeline.test.ts
│   │   └── utils.test.ts
│   └── scripts/
│       └── introspect.test.ts
└── ...

test/
├── integration/
│   └── db.test.ts                 # Integration tests (PostgreSQL)
└── README.md
```

## Quick Start

### Unit Tests (Bun)

Run all unit tests locally:

```bash
# Run all unit tests
bun test

# Run unit tests with watch mode
bun test --watch

# Run specific test file
bun test packages/db/index.test.ts

# Run tests matching a pattern
bun test --grep "extractErrorDetails"
```

### Node.js Compatibility Tests

Validate that compiled `dist/` output works in Node.js:

```bash
# Run Node.js compatibility tests only
bun test --grep "Node.js"

# Or for a specific package
cd packages/db
bun test --grep "Node.js"
```

### Integration Tests

Integration tests require PostgreSQL 17 + TimescaleDB.

#### Setup PostgreSQL

**macOS:**

```bash
brew tap timescale/tap
brew install postgresql@17 timescaledb
brew services start postgresql@17
```

**Linux (Ubuntu/Debian):**

```bash
sudo apt install postgresql-17 postgresql-17-timescaledb
sudo systemctl start postgresql
```

**Docker (Recommended):**

```bash
docker run -d \
  --name timescaledb \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -p 5432:5432 \
  timescale/timescaledb-ha:latest-pg17
```

#### Run Integration Tests

```bash
# Create test database
psql -U postgres -c "CREATE DATABASE edgehog_test;"

# Run integration tests
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/edgehog_test bun test test/integration/**/*.test.ts

# Or run just database integration tests
bun test test/integration/db.test.ts

# With verbose output
bun test --verbose test/integration/db.test.ts
```

## Testing Strategy

### 1. Unit Tests (Source Code)

**Location:** `packages/*/index.test.ts`
**Runtime:** Bun
**Speed:** ⚡ Fast (ms)

Tests core logic using source TypeScript files:

- Function behavior and edge cases
- Error handling
- Data transformations
- Type safety

```bash
bun test packages/db/index.test.ts
```

### 2. Node.js Compatibility Tests (Compiled Build)

**Location:** `packages/*/index.node.test.ts`
**Runtime:** Bun (testing dist/ output)
**Speed:** ⚡ Fast (ms)

Validates that the compiled `dist/` output works correctly in Node.js environments:

- Imports from `dist/` work
- Path resolution works from dist/ location
- Type definitions are correct
- Package.json exports are valid
- Real Node.js subprocess execution

```bash
bun test --grep "Node.js"
```

This tests the actual `dist/` build output without needing separate Node.js tooling, keeping the test runner fast and simple.

### 3. Integration Tests

**Location:** `test/integration/`
**Runtime:** Bun (with PostgreSQL service)
**Speed:** 🐢 Slow (seconds, requires external service)

Tests against real PostgreSQL + TimescaleDB:

- Database schema creation
- Migration execution
- CLI command integration
- Data persistence

```bash
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/edgehog_test bun test test/integration/**/*.test.ts
```

## Test Scripts

### Root Package

```bash
bun test              # Run all tests
bun test --watch     # Watch mode
```

### Individual Packages

```bash
cd packages/db

bun test             # All tests (unit + Node.js compat)
bun test --unit      # Unit tests only
bun test --node      # Node.js compatibility tests only
bun test --watch     # Watch mode
```

## CI/CD Integration

GitHub Actions workflow (`.github/workflows/test.yml`) runs:

1. **Bun Tests** (macOS + Ubuntu)
   - Latest and 1.3.x versions
   - Full test suite (unit + compat + integration)

2. **Node.js Compatibility** (Ubuntu only)
   - Node.js 20 and 22
   - Validates package exports
   - Tests dist/ build

3. **Deno Compatibility** (Ubuntu only)
   - Latest Deno version
   - Basic compatibility check

All jobs run in parallel with shared PostgreSQL service.

## Best Practices

### Writing Tests

1. **Use descriptive test names:**

   ```typescript
   test("should extract ERROR and LINE keywords from stderr", () => {
     // ...
   });
   ```

2. **Organize with describe blocks:**

   ```typescript
   describe("getMigrationFiles", () => {
     test("should return array of SQL files", () => {});
     test("should return files in sorted order", () => {});
   });
   ```

3. **Keep tests independent:**

   ```typescript
   // ✅ Good: Each test can run alone
   test("should handle empty input", () => {
     expect(parse("")).toEqual([]);
   });

   // ❌ Bad: Depends on previous test
   test("should handle input", () => {
     data = process(data); // Uses state from previous test
   });
   ```

4. **Test both success and failure:**

   ```typescript
   describe("executeMigration", () => {
     test("should execute valid migration", () => {});
     test("should throw on SQL error", () => {});
     test("should timeout on long-running migration", () => {});
   });
   ```

### Writing Node.js Compatibility Tests

When adding a new Node.js compat test:

1. **Test from dist/:**

   ```typescript
   test("should work from dist/", async () => {
     const { getMigrationFiles } = await import("./dist/index.js");
     // Test the compiled output
   });
   ```

2. **Validate package.json exports:**

   ```typescript
   test("package.json exports are correct", () => {
     const pkg = JSON.parse(readFileSync("package.json", "utf-8"));
     expect(pkg.exports["."].node.import).toBe("./dist/index.js");
   });
   ```

3. **Test subprocess execution (if critical):**

   ```typescript
   test("works in real Node.js subprocess", async () => {
     const script = `import { fn } from "@edgehog/db"; console.log(await fn());`;
     await Bun.write("/tmp/test.mjs", script);
     const result = await Bun.$`node /tmp/test.mjs`;
     expect(result.exitCode).toBe(0);
   });
   ```

## Test Database Cleanup

Tests automatically clean up database schemas after running. The test database itself is not dropped.

**Manual cleanup:**

```bash
psql -U postgres -c "DROP DATABASE edgehog_test;"
```

## Troubleshooting

### Tests hang on integration tests

**Problem:** PostgreSQL service not running or not accessible  
**Solution:**

```bash
# Check if PostgreSQL is running
psql -U postgres -c "SELECT 1;"

# Restart PostgreSQL
brew services restart postgresql@17  # macOS
sudo systemctl restart postgresql    # Linux
```

### `dist/` not found in Node.js tests

**Problem:** dist/ build doesn't exist  
**Solution:**

```bash
# Build packages first
bun run build

# Then run tests
bun test
```

### Tests timeout in CI/CD

**Problem:** PostgreSQL service slow to start  
**Solution:** Configured in CI/CD with health checks and 30s timeout

### Import errors in Node.js tests

**Problem:** package.json exports misconfigured  
**Solution:** Verify exports point to correct files:

```json
"exports": {
  ".": {
    "node": { "import": "./dist/index.js" },
    "bun": { "import": "./index.ts" },
    "default": { "import": "./dist/index.js" }
  }
}
```

## Contributing

When adding new features:

1. ✅ Add unit tests in `*.test.ts`
2. ✅ Add Node.js compat tests in `*.node.test.ts` if package has dist build
3. ✅ Add integration tests if feature touches database
4. ✅ Ensure all tests pass: `bun test`
5. ✅ Test locally before pushing

```bash
# Run everything
bun test

# Or run specific suites
bun test packages/db/index.test.ts
bun test --grep "Node.js"
bun test test/integration/db.test.ts
```
