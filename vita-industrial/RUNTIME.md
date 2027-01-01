# Vita Industrial phase 3–5: self-hosted integrated execution baseline

This is a separate service deployment, not the original static demonstration. Never run the demo bootstrap against FreshLink, a managed production database, or an existing operational warehouse.

## Start (Docker Compose v2; public image/module registry access needed)
```sh
# In vita-industrial, create new local secrets; never commit .env.
umask 077
for k in POSTGRES_PASSWORD VITA_RUNTIME_PASSWORD VITA_API_TOKEN VITA_READ_TOKEN VITA_WEBHOOK_SECRET SIM_ADMIN_TOKEN; do
 printf '%s=%s\n' "$k" "$(openssl rand -hex 32)"
done > .env
docker compose -f docker-compose.yml -f docker-compose.runtime.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.runtime.yml --profile load run --rm load
docker compose --profile test run --rm db-test
docker compose --profile test run --rm contract-test
```
Runtime overlay seeds two synthetic tenants (dry and fresh). It refuses non-demo data, and uses four separate role-scoped database logins with a common demo-only runtime password. Rotate to distinct credentials and separate authenticated tenant/site service instances for production. All externally exposed ports bind loopback. No real equipment or external systems are connected.

## Flow
WMS HTTP API calls the stock transaction functions. The relay claims outbox leases, publishes validated envelopes to JetStream (dedup by event ID) and acknowledges only after broker ACK. WES consumes reserve events, imports reservations idempotently via a scoped database contract, prioritizes by SLA/cutoff/priority, assigns zone operator capacity and dispatches missions. WCS consumes WES command, leases one hop, selects deterministic minimum-cost acyclic route, prevents concurrent use of leased equipment, calls the synthetic hardware server, then ACK/NACKs using lease fencing. JAMMED/OFFLINE blocks the affected equipment edges and triggers alternative routing. WES consumes terminal results; WMS shipment checks completion. Expired worker leases are recovered. A bounded retry exhausts into dead status; manual exception handling is needed for terminal failure.

## API
Use Bearer `VITA_API_TOKEN` for writes; read token or write token for reads. Each mutation requires `Idempotency-Key`. Tenant/site are never provided by the client: configured per service instance.
- POST /v1/wms/receive: lpn_id, sku_id, lot_id, uom, quantity, status
- POST /v1/wms/order: reference, sku_id, quantity, sla (RFC3339), cutoff (optional), priority
- POST /v1/wms/allocate: line_id, quantity, strategy
- POST /v1/wms/ship or release: line_id (shipment gated by WES)
- POST /v1/wms/transfer: balance_id, target_lpn_id, quantity, status
- POST /v1/wms/count-open, count-reconcile, count-cancel: balance_id or count_id/observed
- GET /v1/status, /v1/lines/{id}
- POST /v1/erp/order: HMAC-SHA256 over timestamp + newline + idempotency key + newline + exact body; headers X-Vita-Timestamp (Unix seconds), X-Vita-Signature (sha256=HEX), Idempotency-Key. Rejects timestamps outside five minutes.
- GET /v1/erp/export?after=RFC3339&event_id=UUID: signed batch JSON with movement cursor (recorded_at,event_id); up to 1,000 rows, repeat with last row's cursor. Generic ERP adapter, not certified SAP/Sage/Dynamics connectors.

## Equipment simulation
HTTP POST /execute uses durable idempotent ACK receipts. POST /fault (Bearer SIM_ADMIN_TOKEN) sets one equipment's ACK, JAMMED, TIMEOUT, SENSOR or OFFLINE state. Test the primary equipment 11111111-1111-4111-8111-111111111111 with JAMMED; next mission should reroute through node B. Restore ACK and explicitly unblock DB edge/equipment by authorized maintenance before allowing reuse. Modbus TCP 11502 exposes synthetic register functions 3 and 6; OPC-UA mock is an HTTP JSON endpoint, not the OPC-UA wire protocol. The WCS worker uses the HTTP simulator adapter, not a physical PLC. MQTT mock publishes QoS0 equipment telemetry to the internal Mosquitto broker. A production MQTT control adapter, real industrial protocols/drivers, certified safety interlocks and device-specific state progression remain to implement/homologate.

## Verification
SQL tests include concurrent allocation, FEFO shortage rollback, expired lease/fencing, jam rerouting and shipment gating; test crash is represented by an abandoned lease, not a killed Docker worker. Go tests include envelope, HMAC and durable simulator ACK replay. Load tool measures actual successful end-to-end request durations and errors, prints p50/p95/p99 in ms; no synthetic performance values. OTLP HTTP JSON exporter sends spans and per-operation delta latency histograms (outcome labels) to collector; bounded channel drops telemetry under backpressure. Durable metric storage, end-to-end tracing parent links and SLO dashboards remain to configure.

## Qualification limits
This is an executable-intended baseline, not a certified commercial WMS/WES/WCS. Go compile/unit tests, PostgreSQL transaction/concurrency tests and the Docker Compose integrated load passed on GitHub Actions (run 53215061307, commit 7f0e279b5293d566e6ba57113a869de27a798df4). The isolated test processed 20/20 orders, zero errors, p50 4048.962 ms, p95/p99 4571.287 ms (four concurrent clients, shared LPN, simulator); these are laboratory measurements, not production capacity or SLA certification. No HA topology, no physical hardware, no production OIDC/SSO. WES batch/zone/cluster ordering is a heuristic; true batching, dynamic optimization, replenishment and dock allocation, multi-site allocation planner and putaway optimizer remain engineering work. Equipment uses common state/lease abstraction; device-specific industrial state machines need qualification. NATS consumer retry cap and outbox dead state require alert/operational recovery; no automatic terminal mission reset. No production promotion until target-environment load, live worker crash, failure-injection, security and safety qualification pass. The shared-host PHP web application is separately qualified and not the industrial Docker deployment.
