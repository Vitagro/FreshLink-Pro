\set ON_ERROR_STOP on
SET search_path=pg_catalog,vita;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='vita_stage12_test_actor') THEN CREATE ROLE vita_stage12_test_actor NOLOGIN; END IF;
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='vita_stage12_test_viewer') THEN CREATE ROLE vita_stage12_test_viewer NOLOGIN; END IF;
END $$;
GRANT vita_api TO vita_stage12_test_actor,vita_stage12_test_viewer;
INSERT INTO tenant(tenant_id,code,name) VALUES
 ('00000000-0000-0000-0000-000000000001','A','Tenant test A'),
 ('00000000-0000-0000-0000-000000000002','B','Tenant test B');
INSERT INTO site(tenant_id,site_id,code,name,profile) VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','DRY','Dry test','dry_3pl'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','FRESH','Fresh test','fresh_crossdock');
INSERT INTO membership VALUES
 ('vita_stage12_test_actor','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','wms'),
 ('vita_stage12_test_actor','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','integration'),
 ('vita_stage12_test_viewer','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','audit');
INSERT INTO zone(tenant_id,site_id,zone_id,code) SELECT tenant_id,site_id,'00000000-0000-0000-0000-000000000021','Z' FROM site;
INSERT INTO aisle(tenant_id,site_id,aisle_id,zone_id,code) SELECT tenant_id,site_id,'00000000-0000-0000-0000-000000000031',zone_id,'A' FROM zone;
INSERT INTO rack(tenant_id,site_id,rack_id,aisle_id,code) SELECT tenant_id,site_id,'00000000-0000-0000-0000-000000000041',aisle_id,'R' FROM aisle;
INSERT INTO rack_level(tenant_id,site_id,level_id,rack_id,ordinal) SELECT tenant_id,site_id,'00000000-0000-0000-0000-000000000051',rack_id,1 FROM rack;
INSERT INTO location(tenant_id,site_id,location_id,level_id,code,kind,max_weight_g,max_volume_cm3)
 SELECT l.tenant_id,l.site_id,'00000000-0000-0000-0000-000000000061',l.level_id,'L',CASE WHEN s.profile='dry_3pl' THEN 'storage'::location_kind ELSE 'crossdock'::location_kind END,10000000,10000000 FROM rack_level l JOIN site s USING(tenant_id,site_id);
INSERT INTO lpn(tenant_id,site_id,lpn_id,code,location_id) SELECT tenant_id,site_id,'00000000-0000-0000-0000-000000000071','LPN-1',location_id FROM location;
INSERT INTO sku(tenant_id,sku_id,code,description,tracking,base_weight_g,base_volume_cm3,default_strategy) SELECT tenant_id,'00000000-0000-0000-0000-000000000081','SKU','Test','lot',100,50,'fefo' FROM tenant;
INSERT INTO sku_uom SELECT tenant_id,sku_id,'EA',1 FROM sku;
INSERT INTO sku_uom SELECT tenant_id,sku_id,'BOX',5 FROM sku;
INSERT INTO lot(tenant_id,sku_id,lot_id,tracking,lot_code,expires_on)
 SELECT tenant_id,sku_id,'00000000-0000-0000-0000-000000000091'::uuid,'lot'::tracking,'NEAR',current_date+2 FROM sku
 UNION ALL SELECT tenant_id,sku_id,'00000000-0000-0000-0000-000000000092'::uuid,'lot'::tracking,'FAR',current_date+10 FROM sku
 UNION ALL SELECT tenant_id,sku_id,'00000000-0000-0000-0000-000000000093'::uuid,'lot'::tracking,'EXPIRED',current_date-2 FROM sku;
-- UNION expressions need explicit enum/uuid casts (INSERT target inference does not apply to UNION).

-- Tenant-level ERP demand budget split across sites, before granting any planner API.
INSERT INTO site(tenant_id,site_id,code,name,profile) VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','DRY2','Second site test','dry_3pl');
DO $$
DECLARE t uuid:='00000000-0000-0000-0000-000000000001'; s1 uuid:='00000000-0000-0000-0000-000000000011'; s2 uuid:='00000000-0000-0000-0000-000000000013';
 sk uuid:='00000000-0000-0000-0000-000000000081'; nd uuid; a uuid; b uuid;
BEGIN
 INSERT INTO vita.network_demand(tenant_id,sku_id,erp_system,erp_order_ref,erp_line_ref,demand) VALUES(t,sk,'test','NETWORK','1',10) RETURNING network_demand_id INTO nd;
 INSERT INTO vita.warehouse_order(tenant_id,site_id,external_ref,sla_at) VALUES(t,s1,'NET-A',now()) RETURNING order_id INTO a;
 INSERT INTO vita.warehouse_order(tenant_id,site_id,external_ref,sla_at) VALUES(t,s2,'NET-B',now()) RETURNING order_id INTO b;
 INSERT INTO vita.order_line(tenant_id,site_id,order_id,sku_id,demand,network_demand_id) VALUES(t,s1,a,sk,6,nd);
 BEGIN
  INSERT INTO vita.order_line(tenant_id,site_id,order_id,sku_id,demand,network_demand_id) VALUES(t,s2,b,sk,5,nd);
  RAISE EXCEPTION 'EXPECTED_NETWORK_BUDGET_FAILURE';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'NETWORK_DEMAND_EXCEEDED' THEN RAISE; END IF; END;
 INSERT INTO vita.order_line(tenant_id,site_id,order_id,sku_id,demand,network_demand_id) VALUES(t,s2,b,sk,4,nd);
 RAISE NOTICE 'PASS network demand budget across sites';
END $$;

SET SESSION AUTHORIZATION vita_stage12_test_actor;
DO $$
DECLARE t uuid:='00000000-0000-0000-0000-000000000001'; s uuid:='00000000-0000-0000-0000-000000000011';
 lp uuid:='00000000-0000-0000-0000-000000000071'; sk uuid:='00000000-0000-0000-0000-000000000081';
 near_lot uuid:='00000000-0000-0000-0000-000000000091'; far_lot uuid:='00000000-0000-0000-0000-000000000092';
 expired_lot uuid:='00000000-0000-0000-0000-000000000093'; tr uuid:=gen_random_uuid();
 a jsonb; b jsonb; x jsonb; ln uuid; cid uuid; n bigint; first_balance uuid; cutoff timestamptz:=clock_timestamp()+interval '1 day';
BEGIN
 IF (SELECT count(*) FROM vita.site)<>1 OR (SELECT count(*) FROM vita.sku)<>1 THEN RAISE EXCEPTION 'RLS_FAILURE'; END IF;
 BEGIN PERFORM vita.receive_stock('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','deny',tr,lp,sk,near_lot,'EA',1); RAISE EXCEPTION 'EXPECTED_DENIAL'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- Receive far first so FEFO must differ from FIFO. 5+5=10 eligible; 8 held.
 a:=vita.receive_stock(t,s,'far',tr,lp,sk,far_lot,'BOX',1);
 b:=vita.receive_stock(t,s,'near',tr,lp,sk,near_lot,'EA',5);
 first_balance:=(b->>'balance_id')::uuid;
 x:=vita.receive_stock(t,s,'near',gen_random_uuid(),lp,sk,near_lot,'EA',5);
 IF x<>b THEN RAISE EXCEPTION 'IDEMPOTENCY_FAILURE'; END IF;
 BEGIN PERFORM vita.receive_stock(t,s,'near',tr,lp,sk,near_lot,'EA',6); RAISE EXCEPTION 'EXPECTED_CONFLICT'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM vita.receive_stock(t,s,'held',tr,lp,sk,near_lot,'EA',8,'quality_hold');
 BEGIN PERFORM vita.receive_stock(t,s,'expired',tr,lp,sk,expired_lot,'EA',1); RAISE EXCEPTION 'EXPECTED_EXPIRED_FAILURE'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'EXPIRED_LOT' THEN RAISE; END IF; END;
 ln:=(vita.create_order(t,s,'order1',tr,'ORDER-1',cutoff,cutoff,1,sk,11)->>'line_id')::uuid;
 BEGIN PERFORM vita.allocate_stock(t,s,'short',tr,ln,11,'fefo'); RAISE EXCEPTION 'EXPECTED_SHORTAGE'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INSUFFICIENT_STOCK' THEN RAISE; END IF; END;
 IF (SELECT sum(reserved) FROM vita.stock_balance)<>0 THEN RAISE EXCEPTION 'PARTIAL_ALLOCATION_LEAK'; END IF;
 x:=vita.allocate_stock(t,s,'alloc',tr,ln,7,'fefo');
 IF x->'allocations'->0->>'lot_id'<>near_lot::text OR (x->'allocations'->0->>'quantity')::int<>5 OR (x->'allocations'->1->>'quantity')::int<>2 THEN RAISE EXCEPTION 'FEFO_FAILURE'; END IF;
 cid:=(vita.open_count(t,s,'count1',tr,first_balance)->>'count_id')::uuid;
 BEGIN PERFORM vita.reconcile_count(t,s,'badcount',tr,cid,4); RAISE EXCEPTION 'EXPECTED_RESERVED_PROTECTION'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'COUNT_BELOW_RESERVED_OR_INVALID' THEN RAISE; END IF; END;
 PERFORM vita.close_line_reservations(t,s,'ship1',tr,ln,true);
 BEGIN PERFORM vita.reconcile_count(t,s,'stale',tr,cid,0); RAISE EXCEPTION 'EXPECTED_STALE_COUNT'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'STALE_COUNT' THEN RAISE; END IF; END;
 PERFORM vita.cancel_count(t,s,'cancel1',tr,cid);
 cid:=(vita.open_count(t,s,'count2',tr,(a->>'balance_id')::uuid)->>'count_id')::uuid;
 x:=vita.reconcile_count(t,s,'adjust',tr,cid,4);
 IF (x->>'discrepancy')::int<>1 THEN RAISE EXCEPTION 'COUNT_FAILURE'; END IF;
 IF (SELECT sum(on_hand) FROM vita.stock_balance)<>12 OR (SELECT sum(reserved) FROM vita.stock_balance)<>0 THEN RAISE EXCEPTION 'BAD_BALANCES'; END IF;
 BEGIN UPDATE vita.stock_balance SET on_hand=999; RAISE EXCEPTION 'EXPECTED_DML_DENIAL'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT sum(delta_on_hand) FROM vita.movement)<>12 THEN RAISE EXCEPTION 'LEDGER_MISMATCH'; END IF;
 RAISE NOTICE 'PASS scope, FEFO, shortage rollback, UoM, idempotency, quality/expiry, dispatch, cycle count, immutable API';
END $$;
DO $$
DECLARE t uuid:='00000000-0000-0000-0000-000000000001'; s uuid:='00000000-0000-0000-0000-000000000011'; old vita.outbox%ROWTYPE; new_lease vita.outbox%ROWTYPE;
BEGIN
 SELECT * INTO STRICT old FROM vita.claim_outbox(t,s,1,1);
 PERFORM pg_sleep(1.1);
 SELECT * INTO STRICT new_lease FROM vita.claim_outbox(t,s,1,20);
 IF old.event_id<>new_lease.event_id OR old.lease_token=new_lease.lease_token OR new_lease.attempts<>2 THEN RAISE EXCEPTION 'LEASE_RECOVERY_FAILURE'; END IF;
 IF vita.ack_outbox(t,s,old.event_id,old.lease_token) THEN RAISE EXCEPTION 'STALE_ACK_ACCEPTED'; END IF;
 IF NOT vita.ack_outbox(t,s,new_lease.event_id,new_lease.lease_token) THEN RAISE EXCEPTION 'CURRENT_ACK_REJECTED'; END IF;
 RAISE NOTICE 'PASS crash-equivalent lease expiration, reclaim, fencing token';
END $$;
RESET SESSION AUTHORIZATION;
-- Attempt to alter history even as trusted migration administrator; trigger must reject.
DO $$ BEGIN
 BEGIN UPDATE vita.movement SET kind='count'; RAISE EXCEPTION 'MUTABLE_LEDGER'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 BEGIN UPDATE vita.stock_balance SET on_hand=on_hand+1 WHERE tenant_id='00000000-0000-0000-0000-000000000001' AND tracking='lot'; SET CONSTRAINTS ALL IMMEDIATE; RAISE EXCEPTION 'EXPECTED_LEDGER_INVARIANT'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SET SESSION AUTHORIZATION vita_stage12_test_viewer;
DO $$ BEGIN
 BEGIN PERFORM vita.allocate_stock('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','viewer-deny',gen_random_uuid(),gen_random_uuid(),1); RAISE EXCEPTION 'EXPECTED_ROLE_DENIAL'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET SESSION AUTHORIZATION;
-- Prepare two independent lines competing for the remaining 4 available units.
SET SESSION AUTHORIZATION vita_stage12_test_actor;
SELECT vita.create_order('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','race-order-a',gen_random_uuid(),'RACE-A',now()+interval '1 day',NULL,1,'00000000-0000-0000-0000-000000000081',4);
SELECT vita.create_order('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','race-order-b',gen_random_uuid(),'RACE-B',now()+interval '1 day',NULL,1,'00000000-0000-0000-0000-000000000081',4);
RESET SESSION AUTHORIZATION;
