# Vita Supply Chain Suite

Status: proposed architecture; no production migration authorized by this document.

## Boundaries
ERP owns commercial orders and financial records. WMS owns physical inventory, locations, lots, reservations and warehouse missions. WES owns task scheduling, resource allocation and priorities. WCS owns equipment command orchestration through a local gateway; PLC safety interlocks remain independent. TMS owns transport execution; Billing owns service charges; Control Tower consumes read models only.

Each module must support standalone operation with external ERP adapters. Start with separate domain schemas and deployable interfaces; do not share mutable tables across domains. Preserve existing ERP endpoints and data. Portal uses shared identity, tenant membership and module entitlements, enforced server-side. All warehouse records are scoped by tenant and site. No public access to operational data.

## Integration
Versioned REST APIs, transactional outbox, durable retries, dead-letter queue, idempotent consumers, correlation IDs, audit logs and reconciliation. Never assume exactly-once delivery. Validate tenant ownership on every command. ERP sends order release; WMS reserves and reports shipment; WES schedules missions; WCS acknowledges equipment jobs; TMS reports delivery; Billing computes contractual charges. Manual warehouse operations must not require WES or WCS.

## First release
WMS: products, warehouses, bins, lots, receiving, putaway, inventory ledger, reservation, picking, packing, shipping, cycle counts, FEFO, barcode PWA. Atomic stock transactions, no negative available stock, explicit units and adjustment approvals. WES: priority queues and resource capacity. WCS: simulator only until vendor-specific integration and safety acceptance.

## Delivery gates
Inventory existing routes, database migrations and auth before integration. Build isolated WMS demo with synthetic data. Test tenant isolation, concurrent reservations, duplicate events, partial shipments, reversals, and recovery. Verify backups and rollback. Deploy preview before any production change. No physical equipment commands in demo. Do not merge until build and tests pass.
