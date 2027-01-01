-- Cross-site demand budget: distinct fulfillment legs can never exceed the
-- tenant's original ERP demand. Planner orchestration belongs to WMS phase 3.
SET LOCAL ROLE vita_owner;
SET LOCAL search_path=vita,pg_catalog;
CREATE TABLE network_demand (
 tenant_id uuid NOT NULL,network_demand_id uuid NOT NULL DEFAULT gen_random_uuid(),
 sku_id uuid NOT NULL,erp_system text NOT NULL CHECK(erp_system<>''),erp_order_ref text NOT NULL CHECK(erp_order_ref<>''),
 erp_line_ref text NOT NULL CHECK(erp_line_ref<>''),demand bigint NOT NULL CHECK(demand BETWEEN 1 AND 1000000000000),
 plan_version bigint NOT NULL DEFAULT 0 CHECK(plan_version>=0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,network_demand_id),UNIQUE(tenant_id,network_demand_id,sku_id),
 UNIQUE(tenant_id,erp_system,erp_order_ref,erp_line_ref),FOREIGN KEY(tenant_id,sku_id) REFERENCES sku);
ALTER TABLE order_line ADD COLUMN network_demand_id uuid;
ALTER TABLE order_line ADD FOREIGN KEY(tenant_id,network_demand_id,sku_id) REFERENCES network_demand(tenant_id,network_demand_id,sku_id);
CREATE INDEX network_legs_lookup ON order_line(tenant_id,network_demand_id) WHERE network_demand_id IS NOT NULL;
-- This is a cross-site, tenant-level control record. No direct API grant;
-- the eventual planner will expose it only after authorization across the sites.
ALTER TABLE network_demand ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON network_demand FROM PUBLIC,vita_api;
CREATE FUNCTION enforce_network_budget() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE maximum bigint; committed numeric;
BEGIN
 IF TG_OP='UPDATE' AND (OLD.tenant_id,OLD.site_id,OLD.line_id,OLD.sku_id,OLD.network_demand_id) IS DISTINCT FROM
 (NEW.tenant_id,NEW.site_id,NEW.line_id,NEW.sku_id,NEW.network_demand_id) THEN RAISE EXCEPTION 'NETWORK_LEG_IDENTITY_IMMUTABLE'; END IF;
 IF NEW.network_demand_id IS NULL THEN RETURN NEW; END IF;
 -- Update, rather than only lock, so an older REPEATABLE READ transaction
 -- cannot authorize a budget using a stale snapshot: it must retry.
 UPDATE vita.network_demand SET plan_version=plan_version+1
 WHERE tenant_id=NEW.tenant_id AND network_demand_id=NEW.network_demand_id AND sku_id=NEW.sku_id
 RETURNING demand INTO STRICT maximum;
 SELECT COALESCE(sum(demand),0) INTO committed FROM vita.order_line
 WHERE tenant_id=NEW.tenant_id AND network_demand_id=NEW.network_demand_id
 AND (site_id,line_id)<>(NEW.site_id,NEW.line_id);
 IF committed+NEW.demand>maximum THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='NETWORK_DEMAND_EXCEEDED'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_budget BEFORE INSERT OR UPDATE OF demand,tenant_id,site_id,line_id,sku_id,network_demand_id ON order_line FOR EACH ROW EXECUTE FUNCTION enforce_network_budget();
CREATE FUNCTION prohibit_network_demand_change() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
BEGIN
 IF (OLD.tenant_id,OLD.network_demand_id,OLD.sku_id,OLD.erp_system,OLD.erp_order_ref,OLD.erp_line_ref,OLD.demand) IS DISTINCT FROM
 (NEW.tenant_id,NEW.network_demand_id,NEW.sku_id,NEW.erp_system,NEW.erp_order_ref,NEW.erp_line_ref,NEW.demand)
 THEN RAISE EXCEPTION 'NETWORK_DEMAND_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_demand_immutable BEFORE UPDATE ON network_demand FOR EACH ROW EXECUTE FUNCTION prohibit_network_demand_change();
REVOKE ALL ON FUNCTION enforce_network_budget(),prohibit_network_demand_change() FROM PUBLIC,vita_api;
RESET ROLE;
