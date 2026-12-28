# ADR 0001 — bounded contexts, Go, PostgreSQL, JetStream

**Accepted for phase 1–2; not a certification of production readiness.**

## Repository
- `db/migrations`: versioned PostgreSQL schema and stock transaction API.
- `db/tests`: database invariants, security, transactional races and lease recovery.
- `internal/contracts`, `contracts`: typed Go wire envelope and JSON Schema.
- `cmd/contract-check`: executable event validator (stdin to subject).
- `ops/otel`: self-hosted OTLP collector.
- `docker-compose.yml`: DB, migrator, JetStream, collector and disposable test runners.
- Future phase directories `cmd/wms`, `cmd/wes`, `cmd/wcs`, `cmd/plc-sim` will be independent binaries. No placeholders masquerade as functioning services.

## Decisions
1. Go: lightweight goroutines and cancellation via context, simple static binaries, bounded worker pools and strong type checks; avoid unmanaged goroutines per task. Rust is suitable for lower-level drivers but raises implementation complexity; Node is suitable for I/O, but the primary control plane benefits from Go's predictable resource model. Go is not a hard real-time PLC.
2. PostgreSQL is the WMS source of truth. No Redis or NATS cache is allowed to authorize stock. Each command's effects, ledger and outbox commit together. Logical state is relational + ledger, not full event sourcing; replays reconcile snapshots rather than rebuilding blindly.
3. WMS owns inventory/reservations; WES owns mission/wave lifecycle and operator capacity; WCS owns equipment jobs/routing/acknowledgement, never stock. Services interact over versioned contracts; no shared mutable business table ownership. PostgreSQL database schemas/roles for WES/WCS will be added when those bounded contexts are implemented.
4. NATS JetStream is the selected durable at-least-once transport. Events scoped by tenant/site in subjects; event UUID is the message deduplication ID; consumers must commit inbox marker and state transition together. No claim of exactly-once delivery. Outbox leasing is already implemented; relay and stream provisioning belong to phase 3.
5. Compose is a reproducible single-node integration installation. It does not provide HA: production requires independent hosts, PostgreSQL streaming replicas and tested failover/backup, JetStream three-node quorum, redundant stateless services, TLS, health/readiness and monitored resource limits. A single primary implements consistency; no active-active inventory writes.
6. Equipment real-time safety belongs in certified PLC/safety controllers. WCS is soft real time only. Simulated commands must be isolated from physical control; no real device drivers are configured here.
7. PostgreSQL tenant/site composite FKs and RLS for the API role. Database login membership provides scope; clients never get database credentials. SECURITY DEFINER functions use a non-login owner, fixed search_path, authorization based on session_user, explicit tenant/site checks and revoke PUBLIC. The migrator is privileged and must not serve runtime traffic.
8. Events carry a canonical UUID representation of the 16-byte trace ID, LPN and task IDs as relevant. Relay strips punctuation for standard OTLP trace correlation and uses a fresh span ID per operation. Metrics and traces are configured at collector level; app instrumentation, signed webhooks and ERP connectors are phase 3+.
