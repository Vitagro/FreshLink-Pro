-- Executed by the migration administrator in one transaction.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='vita_owner') THEN CREATE ROLE vita_owner NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='vita_api') THEN CREATE ROLE vita_api NOLOGIN; END IF;
END $$;
CREATE SCHEMA vita AUTHORIZATION vita_owner;
REVOKE ALL ON SCHEMA vita FROM PUBLIC;
GRANT USAGE ON SCHEMA vita TO vita_api;
SET LOCAL ROLE vita_owner;
SET LOCAL search_path=vita,pg_catalog;

CREATE TYPE profile AS ENUM ('dry_3pl','fresh_crossdock');
CREATE TYPE tracking AS ENUM ('none','lot','serial');
CREATE TYPE stock_status AS ENUM ('available','quality_hold','transit');
CREATE TYPE strategy AS ENUM ('fifo','fefo','lifo');
CREATE TYPE location_kind AS ENUM ('receiving','storage','pick','crossdock','staging','shipping','quarantine');
CREATE TYPE business_role AS ENUM ('admin','wms','wes','wcs','audit','integration');
CREATE TYPE reservation_state AS ENUM ('active','released','shipped');
CREATE TYPE count_state AS ENUM ('open','reconciled','cancelled');
CREATE TYPE task_state AS ENUM ('ready','leased','done','failed','dead');

CREATE TABLE tenant (tenant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE CHECK (code<>''), name text NOT NULL);
CREATE TABLE site (
 tenant_id uuid NOT NULL REFERENCES tenant, site_id uuid NOT NULL DEFAULT gen_random_uuid(),
 code text NOT NULL, name text NOT NULL, profile profile NOT NULL, timezone text NOT NULL DEFAULT 'Africa/Casablanca',
 PRIMARY KEY(tenant_id,site_id), UNIQUE(tenant_id,code));
CREATE TABLE membership (
 login name NOT NULL, tenant_id uuid NOT NULL, site_id uuid NOT NULL, role business_role NOT NULL,
 PRIMARY KEY(login,tenant_id,site_id,role), FOREIGN KEY(tenant_id,site_id) REFERENCES site);
CREATE FUNCTION can_access(t uuid,s uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,vita AS $$
 SELECT EXISTS(SELECT 1 FROM vita.membership m WHERE m.login=session_user AND m.tenant_id=t AND m.site_id=s)
 $$;
CREATE FUNCTION require_role(t uuid,s uuid,allowed business_role[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,vita AS $$
 BEGIN
 IF NOT EXISTS (SELECT 1 FROM vita.membership m WHERE m.login=session_user AND m.tenant_id=t AND m.site_id=s AND (m.role='admin' OR m.role=ANY(allowed))) THEN
   RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='SCOPE_OR_ROLE_DENIED';
 END IF;
 END $$;
CREATE TABLE zone (
 tenant_id uuid NOT NULL, site_id uuid NOT NULL, zone_id uuid NOT NULL DEFAULT gen_random_uuid(), code text NOT NULL,
 temperature_min_c numeric(5,2),temperature_max_c numeric(5,2), CHECK(temperature_min_c IS NULL OR temperature_max_c IS NULL OR temperature_min_c<=temperature_max_c),
 PRIMARY KEY(tenant_id,site_id,zone_id), UNIQUE(tenant_id,site_id,code), FOREIGN KEY(tenant_id,site_id) REFERENCES site);
CREATE TABLE aisle (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,aisle_id uuid NOT NULL DEFAULT gen_random_uuid(),zone_id uuid NOT NULL,code text NOT NULL,
 PRIMARY KEY(tenant_id,site_id,aisle_id),UNIQUE(tenant_id,site_id,zone_id,code),FOREIGN KEY(tenant_id,site_id,zone_id) REFERENCES zone);
CREATE TABLE rack (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,rack_id uuid NOT NULL DEFAULT gen_random_uuid(),aisle_id uuid NOT NULL,code text NOT NULL,
 PRIMARY KEY(tenant_id,site_id,rack_id),UNIQUE(tenant_id,site_id,aisle_id,code),FOREIGN KEY(tenant_id,site_id,aisle_id) REFERENCES aisle);
CREATE TABLE rack_level (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,level_id uuid NOT NULL DEFAULT gen_random_uuid(),rack_id uuid NOT NULL,ordinal integer NOT NULL CHECK(ordinal>=0),
 PRIMARY KEY(tenant_id,site_id,level_id),UNIQUE(tenant_id,site_id,rack_id,ordinal),FOREIGN KEY(tenant_id,site_id,rack_id) REFERENCES rack);
CREATE TABLE location (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,location_id uuid NOT NULL DEFAULT gen_random_uuid(),level_id uuid NOT NULL,
 code text NOT NULL, kind location_kind NOT NULL, max_weight_g bigint NOT NULL CHECK(max_weight_g>0), max_volume_cm3 bigint NOT NULL CHECK(max_volume_cm3>0),
 affinity_group text, compatibility_group text, capacity_version bigint NOT NULL DEFAULT 0 CHECK(capacity_version>=0), enabled boolean NOT NULL DEFAULT true, pick_sequence integer NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,site_id,location_id),UNIQUE(tenant_id,site_id,code), FOREIGN KEY(tenant_id,site_id,level_id) REFERENCES rack_level);
CREATE FUNCTION enforce_location_profile() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
 BEGIN
 IF NEW.kind='storage' AND EXISTS(SELECT 1 FROM vita.site s WHERE s.tenant_id=NEW.tenant_id AND s.site_id=NEW.site_id AND s.profile='fresh_crossdock')
 THEN RAISE EXCEPTION 'CROSSDOCK_NO_STORAGE_LOCATION'; END IF; RETURN NEW;
 END $$;
CREATE TRIGGER location_profile BEFORE INSERT OR UPDATE ON location FOR EACH ROW EXECUTE FUNCTION enforce_location_profile();

CREATE TABLE sku (
 tenant_id uuid NOT NULL REFERENCES tenant,sku_id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,description text NOT NULL,
 tracking tracking NOT NULL, base_weight_g bigint NOT NULL CHECK(base_weight_g>0),base_volume_cm3 bigint NOT NULL CHECK(base_volume_cm3>0),
 affinity_group text,compatibility_group text,default_strategy strategy NOT NULL DEFAULT 'fifo',
 PRIMARY KEY(tenant_id,sku_id), UNIQUE(tenant_id,code), UNIQUE(tenant_id,sku_id,tracking));
CREATE TABLE sku_uom (
 tenant_id uuid NOT NULL,sku_id uuid NOT NULL,code text NOT NULL,base_units bigint NOT NULL CHECK(base_units>0),
 PRIMARY KEY(tenant_id,sku_id,code), FOREIGN KEY(tenant_id,sku_id) REFERENCES sku);
CREATE TABLE lot (
 tenant_id uuid NOT NULL,sku_id uuid NOT NULL,lot_id uuid NOT NULL DEFAULT gen_random_uuid(),tracking tracking NOT NULL,
 lot_code text NOT NULL,serial_code text,produced_on date,best_before date,expires_on date,
 PRIMARY KEY(tenant_id,lot_id),UNIQUE(tenant_id,sku_id,lot_id,tracking),UNIQUE(tenant_id,sku_id,lot_code),
 FOREIGN KEY(tenant_id,sku_id,tracking) REFERENCES sku(tenant_id,sku_id,tracking),
 CHECK((tracking='serial')=(serial_code IS NOT NULL)),CHECK(serial_code IS NULL OR serial_code<>''),
 CHECK(produced_on IS NULL OR best_before IS NULL OR produced_on<=best_before),
 CHECK(produced_on IS NULL OR expires_on IS NULL OR produced_on<=expires_on),
 CHECK(best_before IS NULL OR expires_on IS NULL OR best_before<=expires_on));
CREATE UNIQUE INDEX one_serial ON lot(tenant_id,sku_id,serial_code) WHERE serial_code IS NOT NULL;
CREATE UNIQUE INDEX one_untracked_lot ON lot(tenant_id,sku_id) WHERE tracking='none';
CREATE TABLE lpn (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,lpn_id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,location_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,site_id,lpn_id),UNIQUE(tenant_id,code),UNIQUE(tenant_id,site_id,lpn_id,location_id),
 FOREIGN KEY(tenant_id,site_id,location_id) REFERENCES location);
CREATE TABLE stock_balance (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,balance_id uuid NOT NULL DEFAULT gen_random_uuid(),
 location_id uuid NOT NULL,lpn_id uuid NOT NULL,sku_id uuid NOT NULL,lot_id uuid NOT NULL,tracking tracking NOT NULL,status stock_status NOT NULL,
 -- A receipt cohort preserves FIFO/LIFO when one LPN receives the same lot multiple times.
 received_at timestamptz NOT NULL, on_hand bigint NOT NULL DEFAULT 0,reserved bigint NOT NULL DEFAULT 0,version bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,site_id,balance_id),
 UNIQUE(tenant_id,site_id,balance_id,sku_id),
 FOREIGN KEY(tenant_id,site_id,lpn_id,location_id) REFERENCES lpn(tenant_id,site_id,lpn_id,location_id),
 FOREIGN KEY(tenant_id,sku_id,lot_id,tracking) REFERENCES lot(tenant_id,sku_id,lot_id,tracking),
 CHECK(on_hand BETWEEN 0 AND 1000000000000),CHECK(reserved BETWEEN 0 AND on_hand),
 CHECK(status='available' OR reserved=0),CHECK(tracking<>'serial' OR on_hand<=1),CHECK(version>=0));
CREATE UNIQUE INDEX serial_one_active_position ON stock_balance(tenant_id,lot_id) WHERE tracking='serial' AND on_hand>0;
CREATE INDEX allocation_candidates ON stock_balance(tenant_id,site_id,sku_id,received_at,balance_id) WHERE status='available' AND on_hand>reserved;
CREATE INDEX stock_location ON stock_balance(tenant_id,site_id,location_id);
CREATE TABLE warehouse_order (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,order_id uuid NOT NULL DEFAULT gen_random_uuid(),external_ref text NOT NULL,
 sla_at timestamptz NOT NULL,carrier_cutoff timestamptz,customer_priority integer NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant_id,site_id,order_id),UNIQUE(tenant_id,site_id,external_ref),FOREIGN KEY(tenant_id,site_id) REFERENCES site);
CREATE TABLE order_line (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,line_id uuid NOT NULL DEFAULT gen_random_uuid(),order_id uuid NOT NULL,sku_id uuid NOT NULL,demand bigint NOT NULL CHECK(demand BETWEEN 1 AND 1000000000000),
 PRIMARY KEY(tenant_id,site_id,line_id),UNIQUE(tenant_id,site_id,line_id,sku_id),
 FOREIGN KEY(tenant_id,site_id,order_id) REFERENCES warehouse_order,FOREIGN KEY(tenant_id,sku_id) REFERENCES sku);
CREATE TABLE reservation (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,reservation_id uuid NOT NULL DEFAULT gen_random_uuid(),line_id uuid NOT NULL,balance_id uuid NOT NULL,sku_id uuid NOT NULL,
 quantity bigint NOT NULL CHECK(quantity>0),state reservation_state NOT NULL DEFAULT 'active',created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,site_id,reservation_id),
 FOREIGN KEY(tenant_id,site_id,line_id,sku_id) REFERENCES order_line(tenant_id,site_id,line_id,sku_id),
 FOREIGN KEY(tenant_id,site_id,balance_id,sku_id) REFERENCES stock_balance(tenant_id,site_id,balance_id,sku_id));
CREATE INDEX reservation_balance ON reservation(tenant_id,site_id,balance_id) WHERE state='active';
CREATE INDEX reservation_line ON reservation(tenant_id,site_id,line_id);
CREATE TABLE command (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,key text NOT NULL CHECK(key ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$'),operation text NOT NULL,
 payload jsonb NOT NULL,result jsonb,actor name NOT NULL DEFAULT session_user,trace_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,site_id,key),FOREIGN KEY(tenant_id,site_id) REFERENCES site);
CREATE TABLE movement (
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),event_id uuid NOT NULL DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,balance_id uuid NOT NULL,command_key text NOT NULL,trace_id uuid NOT NULL,
 actor name NOT NULL DEFAULT session_user,kind text NOT NULL CHECK(kind IN ('receive','reserve','release','ship','count','transfer_out','transfer_in')),
 delta_on_hand bigint NOT NULL,delta_reserved bigint NOT NULL,before_on_hand bigint NOT NULL,before_reserved bigint NOT NULL,
 after_on_hand bigint NOT NULL,after_reserved bigint NOT NULL,balance_version bigint NOT NULL,
 PRIMARY KEY(recorded_at,event_id),
 FOREIGN KEY(tenant_id,site_id,balance_id) REFERENCES stock_balance,
 FOREIGN KEY(tenant_id,site_id,command_key) REFERENCES command,
 CHECK(delta_on_hand<>0 OR delta_reserved<>0),
 CHECK(after_on_hand=before_on_hand+delta_on_hand AND after_reserved=before_reserved+delta_reserved),
 CHECK(before_on_hand>=before_reserved AND before_reserved>=0 AND after_on_hand>=after_reserved AND after_reserved>=0)
) PARTITION BY RANGE(recorded_at);
-- Partition current and following calendar years; default protects ingestion across boundaries.
CREATE TABLE movement_2026 PARTITION OF movement FOR VALUES FROM ('2026-01-01 00:00+00') TO ('2027-01-01 00:00+00');
CREATE TABLE movement_2027 PARTITION OF movement FOR VALUES FROM ('2027-01-01 00:00+00') TO ('2028-01-01 00:00+00');
CREATE TABLE movement_default PARTITION OF movement DEFAULT;
CREATE INDEX movement_balance ON movement(tenant_id,site_id,balance_id,balance_version);
CREATE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
 BEGIN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='APPEND_ONLY_LEDGER'; END $$;
CREATE TRIGGER movement_no_update_delete BEFORE UPDATE OR DELETE ON movement FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER movement_no_truncate BEFORE TRUNCATE ON movement FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER movement_2026_no_truncate BEFORE TRUNCATE ON movement_2026 FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER movement_2027_no_truncate BEFORE TRUNCATE ON movement_2027 FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER movement_default_no_truncate BEFORE TRUNCATE ON movement_default FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

CREATE TABLE outbox (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,event_id uuid NOT NULL DEFAULT gen_random_uuid(),subject text NOT NULL,
 trace_id uuid NOT NULL,lpn_id uuid,task_id uuid,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state task_state NOT NULL DEFAULT 'ready',attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 lease_token uuid,lease_until timestamptz,last_error text,published_at timestamptz,
 PRIMARY KEY(tenant_id,site_id,event_id),FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 CHECK((state='leased')=(lease_token IS NOT NULL) AND (state='leased')=(lease_until IS NOT NULL)),
 CHECK((state='done')=(published_at IS NOT NULL)));
CREATE INDEX outbox_claim ON outbox(tenant_id,site_id,available_at,created_at,event_id) WHERE state IN ('ready','leased');
CREATE TABLE inbox (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,consumer text NOT NULL,event_id uuid NOT NULL,processed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,site_id,consumer,event_id),FOREIGN KEY(tenant_id,site_id) REFERENCES site);
CREATE TABLE inventory_count (
 tenant_id uuid NOT NULL,site_id uuid NOT NULL,count_id uuid NOT NULL DEFAULT gen_random_uuid(),balance_id uuid NOT NULL,
 snapshot_version bigint NOT NULL,expected_qty bigint NOT NULL CHECK(expected_qty>=0),observed_qty bigint CHECK(observed_qty>=0),
 discrepancy bigint GENERATED ALWAYS AS (observed_qty-expected_qty) STORED,state count_state NOT NULL DEFAULT 'open',
 opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),closed_at timestamptz,
 PRIMARY KEY(tenant_id,site_id,count_id),FOREIGN KEY(tenant_id,site_id,balance_id) REFERENCES stock_balance,
 CHECK((state='reconciled')=(observed_qty IS NOT NULL)),CHECK((state<>'open')=(closed_at IS NOT NULL)));
CREATE UNIQUE INDEX one_open_count ON inventory_count(tenant_id,site_id,balance_id) WHERE state='open';

-- Role has read-only access to scoped business tables. Write APIs are explicit below.
DO $$
DECLARE rel text;
BEGIN
 FOREACH rel IN ARRAY ARRAY['site','zone','aisle','rack','rack_level','location','lpn','stock_balance','warehouse_order','order_line','reservation','movement','inventory_count','outbox','inbox','command'] LOOP
  EXECUTE format('ALTER TABLE vita.%I ENABLE ROW LEVEL SECURITY',rel);
  EXECUTE format('CREATE POLICY scope_select ON vita.%I FOR SELECT TO vita_api USING (vita.can_access(tenant_id,site_id))',rel);
 END LOOP;
 FOREACH rel IN ARRAY ARRAY['sku','sku_uom','lot'] LOOP
  EXECUTE format('ALTER TABLE vita.%I ENABLE ROW LEVEL SECURITY',rel);
  EXECUTE format('CREATE POLICY tenant_select ON vita.%I FOR SELECT TO vita_api USING (EXISTS (SELECT 1 FROM vita.site s WHERE s.tenant_id=%I.tenant_id AND vita.can_access(s.tenant_id,s.site_id)))',rel,rel);
 END LOOP;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA vita FROM PUBLIC,vita_api;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA vita FROM PUBLIC,vita_api;
GRANT EXECUTE ON FUNCTION can_access(uuid,uuid) TO vita_api;
GRANT SELECT ON site,zone,aisle,rack,rack_level,location,sku,sku_uom,lot,lpn,stock_balance,warehouse_order,order_line,reservation,movement,inventory_count TO vita_api;
RESET ROLE;
