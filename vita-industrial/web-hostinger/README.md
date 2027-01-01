# Vita Operations — shared-hosting edition 2027.01.01-ops.2

This is a separate, single-organization PHP 8.1+/SQLite (PDO_SQLITE) application
for the existing Hostinger shared hosting plan. It is not the Go/PostgreSQL/NATS
industrial runtime or a certified high-availability installation. Nothing here
writes FreshLink production, connects physical PLCs, or creates a paid service.

## Functional modules

- WMS: sites, locations, lot, expiry, LPN, inventory, quality, FIFO/FEFO/LIFO,
  idempotent ACID writes and append-only movement ledger.
- WES: atomic complete-order allocation for 1–200 distinct SKUs; priority and
  cut-off ordering; partial-pick exception retains completed reservations and
  re-plans only remaining quantities; scanned return releases a completed pick.
- WCS: deterministic route graph, congestion waiting, interruption and reroute,
  persisted attempt token, ACK/NACK fencing, retry, 60-second simulated timeout
  processed during dispatch, dead-letter recovery. Manual simulator only;
  no network PLC writes, no real-time safety control.
- Hub: inbound/outbound dock reservations, nonoverlapping slots, physical
  occupancy exclusion, arrival and closure. Outbound booked orders can only
  ship after arrival. Fresh site lots/expiry visible. No physical yard integration.
- TMS: vehicle capacity, groupage, approval of WMS shipment before departure,
  delivery proof reference, trip cancellation before departure. No GPS or
  route optimization.
- Control Tower: live database indicators and exceptions.
- ERP integration contract: signed inbound order import, status, incremental
  shipment export; requires site/actor/secret configuration. No live ERP hookup.

## Migration and deployment

The already published ops.1 release remains untouched until the next deployment.
This schema migration is additive, serialized by SQLite BEGIN IMMEDIATE, and
versioned with PRAGMA user_version=2. Old single-line orders are backfilled.
Keep the actual existing SETUP_HASH when updating; the repository contains a
placeholder, never the user's activation code. New installations substitute
a SHA-256 hash of a securely generated activation code; the first admin sets
their own password. All hostnames share the same private database, and sessions
are host-only. No commercial data or accounts are seeded.

The original deployment uses private data at DOMAIN/.vita-operations/operations.sqlite.
The helper deploy.sh validates PHP syntax, runs both QA tests in separate private
databases, performs an online SQLite consistent backup, retains the previous
application and hub/tms files privately, and updates only explicit Vita Suite
entrypoints. Run from the authorized server terminal with the source files in a
private folder (not document root):

    bash deploy.sh /absolute/path/to/domains/vita-agro.com --check

This is check-only. If all required tests pass and an operational maintenance
window is in effect:

    bash deploy.sh /absolute/path/to/domains/vita-agro.com --apply

The check aborts if current deployment or previous demo file layout is not
confirmed. The apply must be followed by HTTPS smoke checks on suite, wms,
wes, wcs, controltower, hub, tms, a real account sign-in, and review of data.
Do not restore v1 code alone after v2 has written multi-line orders. A database
restore requires maintenance and reconciliation of writes since backup.
Do not restore or modify unrelated production FreshLink.

## Signed ERP contract (disabled by default)

Set VITA_ERP_SECRET (at least 32 high-entropy characters), VITA_ERP_SITE
(numeric Vita Operations site ID), and VITA_ERP_ACTOR (active dedicated
operator user ID) in the PHP server environment. Never put the secret in Git,
public HTML, browser code or a query string. The endpoint scopes every query
and mutation to this one configured site. Use HTTPS only. If environment
variables cannot be supported safely on this plan, leave the gateway disabled.
One integration site per instance; no multi-tenant SaaS claim.

All three endpoints accept HTTP POST JSON; exact body bytes are signed. Headers:
- X-Vita-Timestamp: ten-digit Unix epoch seconds, within 300 seconds
- X-Vita-Request-Id: 16–80 ASCII letters/digits/underscore/hyphen
- X-Vita-Signature: lowercase hex HMAC-SHA256

Canonical message (five newline-separated fields, no trailing newline):
timestamp, literal POST, action name, request ID, lowercase SHA-256 of raw body.

POST /?api=import_order

    {"ref":"ERP-2027-0001","customer":"Client test","priority":2,"cutoff":"2027-01-02T12:30","lines":[{"sku":"POMME","qty":12},{"sku":"ORANGE","qty":8}]}

UTC cut-off format; distinct existing SKU codes; 1–200 lines; quantity positive
integer in SKU's unit. HTTP 201 created, 200 duplicate same site/request ID/
exact raw body; same request ID with changed body rejected (422). Repeated
references with different request IDs result in a transaction conflict.
The ERP must retain request IDs for retries and must not use an ID for a new order.

POST /?api=order_status

    {"ref":"ERP-2027-0001"}

Returns the order header and every SKU, UoM and ordered quantity.

POST /?api=shipments

    {"after":0}

Returns up to 500 ledger rows, stable numeric cursor, order reference, LPN, lot,
expiry, quantity and SKU UoM. Store next_cursor durably only after successful
ERP processing; deduplicate by cursor. For each signed request, use a fresh
timestamp; for import retries keep original request ID and exact body bytes.

Example (Python 3 standard library; test only, no actual ERP connection):

    import hashlib, hmac, json, os, time, uuid, urllib.request
    action = "import_order"
    body = json.dumps({"ref":"ERP-QA-1","customer":"QA","priority":2,
                       "cutoff":"2027-01-02T12:30",
                       "lines":[{"sku":"TEST","qty":1}]},separators=(",",":")).encode()
    ts, rid = str(int(time.time())), uuid.uuid4().hex
    message = "\n".join([ts,"POST",action,rid,hashlib.sha256(body).hexdigest()]).encode()
    sig = hmac.new(os.environ["VITA_ERP_SECRET"].encode(),message,hashlib.sha256).hexdigest()
    # Use an authorized, isolated staging URL only. Do not use production by default.
    req = urllib.request.Request(os.environ["VITA_STAGING_URL"]+"/?api="+action,data=body,
        headers={"Content-Type":"application/json","X-Vita-Timestamp":ts,
                 "X-Vita-Request-Id":rid,"X-Vita-Signature":sig},method="POST")
    print(urllib.request.urlopen(req,timeout=20).read().decode())

## Tests and qualification

- php -l operations.php
- php smoke.php: separate random private database, reception, FEFO/rupture,
  no duplicate reservation, shipment, WCS jam/reroute and stale ACK fencing,
  multi-line atomicity, partial replan, dock overlap and arrival, trip capacity,
  ERP signature/idempotency/site scope, incremental export, timeout fence.
- php load.php run 50: two independent worker processes compete for stock;
  terminate an isolated process during an open transaction and verify rollback;
  run receiving + wave + picking + sort simulation, p50/p95/p99 and error rate.
  Requires proc_open/exec permission. Never point tests at live inventory.

These ops.2 tests must be executed on PHP before deployment. Metrics are not
claimed until a real execution occurs. Retention/cleanup of private QA files is
the administrator's responsibility. High-availability, physical WCS,
multi-tenant isolation, formal security audit, production ERP mapping, backup
restore drill, and customer acceptance remain outside this shared-host edition.
