# EdgeHog TimescaleDB Docker Images

Lightweight, optimized Docker images for EdgeHog's CI/CD pipeline.

## What's Included

- **PostgreSQL 17** (default, fully supported)
- **TimescaleDB** with pre-compiled **Toolkit**
- **All extensions**: PostGIS, pgvector, h3, cron, and 20+ others
- **Optimized size**: ~800MB (60% smaller than official HA)

## Quick Start

**Build locally:**

```bash
docker build -f .github/docker/Dockerfile.timescaledb -t edgehog-postgres .
```

**Use in docker-compose:**

```yaml
services:
  postgres:
    image: edgehog-postgres
    environment:
      POSTGRES_DB: edgehog_test
      POSTGRES_HOST_AUTH_METHOD: trust
    ports:
      - 5432:5432
```

**Use in GitHub Actions:**

```yaml
services:
  postgres:
    image: timescale/timescaledb-ha:latest-pg17
    # OR use custom pre-built image: ghcr.io/username/edgehog-postgres:latest
```

### Image Comparison

| Feature       | timescaledb | timescaledb-ha | edgehog-postgres | Notes                          |
| ------------- | ----------- | -------------- | ---------------- | ------------------------------ |
| Base OS       | Alpine      | Ubuntu         | Ubuntu           | Based on official HA           |
| Actual Size   | ~1.1GB      | ~2GB           | **~800MB**       | ✅ Smallest production-ready   |
| PostgreSQL 17 | ✓           | ✓              | ✓                | All support PG17               |
| TimescaleDB   | ✓           | ✓              | ✓                | Pre-compiled                   |
| Toolkit       | ✗ Manual    | ✓              | **✓**            | ✅ Pre-compiled                |
| Extensions    | Most        | All            | **All**          | ✅ PostGIS, pgvector, h3, etc. |
| Patroni (HA)  | ✗           | ✓              | ✗                | Removed for smaller size       |
| pgBackRest    | ✗           | ✓              | ✗                | Removed for smaller size       |
| Purpose       | Minimal     | Prod HA        | **CI/CD**        | ✅ Sweet spot                  |

**Note:** Alpine advertises ~300MB but extracts to ~1.1GB. EdgeHog's approach is more efficient (800MB) because it keeps all extensions + toolkit while removing only unnecessary HA tools.
