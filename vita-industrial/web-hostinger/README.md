# Vita Operations — shared hosting edition

This is the operational PHP/SQLite edition for existing shared hosting, separate
from the Go/PostgreSQL/NATS industrial runtime. It is not an industrial HA deployment.

PHP 8.1+, PDO_SQLITE, access to a private writable directory outside the document
root; deploy the application as `public_html/suite/operations.php`. Substitute
`__SETUP_HASH__` for the SHA-256 of a cryptographically random initialization
code, securely communicated to the owner. Never commit the actual code. The
first administrator activates the account via HTTPS; the initialization
code ceases to work after this.

Serve additional hostnames via an `index.php` containing
`<?php require dirname(__DIR__).'/suite/operations.php';` in each sibling
document root. All share a private database, each hostname has its own session.

The smoke test is CLI-only; place it beside operations.php and run
`php smoke.php`. It uses a separate, randomly named private test database.
There are no seeded operational records.

Capabilities: sites/locations/SKUs, one-line orders, FEFO/FIFO/LIFO allocation,
stock adjustments and quality locks, idempotent transactional write actions,
persistent picking/dispatch, manual WCS routing simulator with ACK/NACK,
exclusions/reroute, immutable audit events and user roles. This is a single
organization deployment; not a multi-tenant SaaS, not a live equipment control
system or ERP integration. WCS commands require manual dispatch/ACK; partial
picking discrepancies require manual handling. No claim of full original RFP
coverage, load or HA qualification. Do not expose to production until reviewed,
backup/restore and concurrent workload tested, and qualified by warehouse users.
