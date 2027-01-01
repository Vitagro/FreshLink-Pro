\set ON_ERROR_STOP on
SET search_path=pg_catalog,vita;
-- This test reuses the disposable stage-2 fixture, not operational data.
INSERT INTO membership VALUES
 ('vita_stage12_test_actor','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','wes'),
 ('vita_stage12_test_actor','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','wcs');
INSERT INTO route_node SELECT tenant_id,site_id,n FROM site CROSS JOIN (VALUES('SOURCE'),('A'),('B'),('DOCK')) q(n);
INSERT INTO equipment(tenant_id,site_id,equipment_id,code,kind)
 SELECT tenant_id,site_id,id::uuid,q.code,'conveyor' FROM site CROSS JOIN
 (VALUES('11111111-1111-4111-8111-111111111111','A1'),('22222222-2222-4222-8222-222222222222','A2'),('33333333-3333-4333-8333-333333333333','B1'),('44444444-4444-4444-8444-444444444444','B2')) q(id,code);
INSERT INTO route_edge(tenant_id,site_id,src,dst,equipment_id,cost) SELECT tenant_id,site_id,src,dst,id::uuid,cost FROM site CROSS JOIN
 (VALUES('SOURCE','A','11111111-1111-4111-8111-111111111111',1),('A','DOCK','22222222-2222-4222-8222-222222222222',1),('SOURCE','B','33333333-3333-4333-8333-333333333333',5),('B','DOCK','44444444-4444-4444-8444-444444444444',5)) q(src,dst,id,cost);
INSERT INTO location_route SELECT tenant_id,site_id,location_id,'SOURCE','DOCK' FROM location;
INSERT INTO operator_capacity(tenant_id,site_id,zone_id,capacity) SELECT tenant_id,site_id,zone_id,4 FROM zone;
SET SESSION AUTHORIZATION vita_stage12_test_actor;
DO $$
DECLARE t uuid:='00000000-0000-0000-0000-000000000001'; s uuid:='00000000-0000-0000-0000-000000000011';
 lp uuid:='00000000-0000-0000-0000-000000000071'; sk uuid:='00000000-0000-0000-0000-000000000081'; lt uuid:='00000000-0000-0000-0000-000000000091';
 tr uuid:=gen_random_uuid(); b uuid; ln uuid; task uuid; e uuid; c jsonb; old_token uuid;
BEGIN
 b:=(receive_stock(t,s,'exec-receive',tr,lp,sk,lt,'EA',1)->>'balance_id')::uuid;
 ln:=(create_order(t,s,'exec-order',tr,'EXEC',now()+interval '1 hour',NULL,3,sk,1)->>'line_id')::uuid;
 PERFORM allocate_stock(t,s,'exec-allocate',tr,ln,1,'fefo');
 e:=gen_random_uuid();
 IF wes_ingest(t,s,e,tr,b)<>1 OR wes_ingest(t,s,e,tr,b)<>0 THEN RAISE EXCEPTION 'WES_DEDUP_FAILURE'; END IF;
 IF wes_plan(t,s,10,'cluster')<>1 THEN RAISE EXCEPTION 'WES_PLAN_FAILURE'; END IF;
 SELECT mission_id INTO STRICT task FROM mission m JOIN reservation r USING(tenant_id,site_id,reservation_id) WHERE m.tenant_id=t AND m.site_id=s AND r.line_id=ln;
 PERFORM wcs_ingest(t,s,gen_random_uuid(),tr,task,lp,task,'DOCK');
 c:=wcs_claim(t,s,2);
 IF c->>'destination' IS DISTINCT FROM 'A' THEN RAISE EXCEPTION 'PRIMARY_ROUTE_FAILURE'; END IF;
 old_token:=(c->>'lease_token')::uuid;
 -- Simulated crash: do not acknowledge the lease. Reclaim and fence old worker.
 PERFORM pg_sleep(2.1);
 c:=wcs_claim(t,s,10);
 IF c->>'destination' IS DISTINCT FROM 'A' OR (c->>'lease_token')::uuid=old_token OR wcs_result(t,s,task,old_token,'ACK') THEN RAISE EXCEPTION 'FENCING_FAILURE'; END IF;
 IF NOT wcs_result(t,s,task,(c->>'lease_token')::uuid,'JAMMED') THEN RAISE EXCEPTION 'JAM_FAILURE'; END IF;
 PERFORM pg_sleep(1.1);
 c:=wcs_claim(t,s,10);
 IF c->>'destination' IS DISTINCT FROM 'B' THEN RAISE EXCEPTION 'REROUTE_FAILURE'; END IF;
 PERFORM wcs_result(t,s,task,(c->>'lease_token')::uuid,'ACK');
 c:=wcs_claim(t,s,10);
 IF c->>'destination' IS DISTINCT FROM 'DOCK' THEN RAISE EXCEPTION 'DOCK_ROUTING_FAILURE'; END IF;
 PERFORM wcs_result(t,s,task,(c->>'lease_token')::uuid,'ACK');
 IF NOT wes_result(t,s,gen_random_uuid(),task,'ACK') THEN RAISE EXCEPTION 'MISSION_ACK_FAILURE'; END IF;
 PERFORM ship_verified(t,s,'exec-ship',tr,ln);
 RAISE NOTICE 'PASS durable mission, expired lease recovery, fencing, jam reroute, ACK and ship';
END $$;
RESET SESSION AUTHORIZATION;
