SET LOCAL ROLE vita_owner;
SET LOCAL search_path=vita,pg_catalog;
CREATE TABLE route_node(tenant_id uuid NOT NULL,site_id uuid NOT NULL,code text NOT NULL,PRIMARY KEY(tenant_id,site_id,code),FOREIGN KEY(tenant_id,site_id) REFERENCES site);
CREATE TABLE equipment(tenant_id uuid NOT NULL,site_id uuid NOT NULL,equipment_id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('conveyor','sorter','asrs','lift','printer','rfid')),state text NOT NULL DEFAULT 'idle' CHECK(state IN ('idle','busy','jammed','offline')),
 lease_token uuid,lease_until timestamptz,PRIMARY KEY(tenant_id,site_id,equipment_id),UNIQUE(tenant_id,site_id,code),FOREIGN KEY(tenant_id,site_id) REFERENCES site,
 CHECK((state='busy')=(lease_token IS NOT NULL AND lease_until IS NOT NULL)));
CREATE TABLE route_edge(tenant_id uuid NOT NULL,site_id uuid NOT NULL,edge_id uuid NOT NULL DEFAULT gen_random_uuid(),src text NOT NULL,dst text NOT NULL,
 equipment_id uuid NOT NULL,cost integer NOT NULL CHECK(cost>0),congestion integer NOT NULL DEFAULT 0 CHECK(congestion>=0),blocked boolean NOT NULL DEFAULT false,
 PRIMARY KEY(tenant_id,site_id,edge_id),FOREIGN KEY(tenant_id,site_id,src) REFERENCES route_node,FOREIGN KEY(tenant_id,site_id,dst) REFERENCES route_node,
 FOREIGN KEY(tenant_id,site_id,equipment_id) REFERENCES equipment,CHECK(src<>dst));
CREATE TABLE location_route(tenant_id uuid NOT NULL,site_id uuid NOT NULL,location_id uuid NOT NULL,source_node text NOT NULL,destination_node text NOT NULL,
 PRIMARY KEY(tenant_id,site_id,location_id),FOREIGN KEY(tenant_id,site_id,location_id) REFERENCES location,
 FOREIGN KEY(tenant_id,site_id,source_node) REFERENCES route_node,FOREIGN KEY(tenant_id,site_id,destination_node) REFERENCES route_node,CHECK(source_node<>destination_node));
CREATE TABLE operator_capacity(tenant_id uuid NOT NULL,site_id uuid NOT NULL,operator_id uuid NOT NULL DEFAULT gen_random_uuid(),zone_id uuid NOT NULL,capacity integer NOT NULL CHECK(capacity>0),
 enabled boolean NOT NULL DEFAULT true,PRIMARY KEY(tenant_id,site_id,operator_id),FOREIGN KEY(tenant_id,site_id,zone_id) REFERENCES zone);
CREATE TABLE wave(tenant_id uuid NOT NULL,site_id uuid NOT NULL,wave_id uuid NOT NULL DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 strategy text NOT NULL CHECK(strategy IN ('batch','zone','cluster')),PRIMARY KEY(tenant_id,site_id,wave_id),FOREIGN KEY(tenant_id,site_id) REFERENCES site);
CREATE TABLE mission(tenant_id uuid NOT NULL,site_id uuid NOT NULL,mission_id uuid NOT NULL DEFAULT gen_random_uuid(),reservation_id uuid NOT NULL,lpn_id uuid NOT NULL,
 zone_id uuid NOT NULL,source_node text NOT NULL,destination_node text NOT NULL,units bigint NOT NULL CHECK(units>0),priority integer NOT NULL,deadline timestamptz NOT NULL,pick_sequence integer NOT NULL,
 trace_id uuid NOT NULL,state text NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','dispatched','done','exception','cancelled')),wave_id uuid,operator_id uuid,exception_code text,
 PRIMARY KEY(tenant_id,site_id,mission_id),UNIQUE(tenant_id,site_id,reservation_id),FOREIGN KEY(tenant_id,site_id,reservation_id) REFERENCES reservation,
 FOREIGN KEY(tenant_id,site_id,lpn_id) REFERENCES lpn,FOREIGN KEY(tenant_id,site_id,zone_id) REFERENCES zone,
 FOREIGN KEY(tenant_id,site_id,source_node) REFERENCES route_node,FOREIGN KEY(tenant_id,site_id,destination_node) REFERENCES route_node,
 FOREIGN KEY(tenant_id,site_id,wave_id) REFERENCES wave,FOREIGN KEY(tenant_id,site_id,operator_id) REFERENCES operator_capacity);
CREATE UNIQUE INDEX mission_active_lpn ON mission(tenant_id,site_id,lpn_id) WHERE state='dispatched';
CREATE TABLE wcs_job(tenant_id uuid NOT NULL,site_id uuid NOT NULL,job_id uuid NOT NULL,mission_id uuid NOT NULL,lpn_id uuid NOT NULL,trace_id uuid NOT NULL,
 current_node text NOT NULL,destination_node text NOT NULL,deadline timestamptz NOT NULL,state task_state NOT NULL DEFAULT 'ready',
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),sequence integer NOT NULL DEFAULT 0,available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 edge_id uuid,lease_token uuid,lease_until timestamptz,last_error text,
 PRIMARY KEY(tenant_id,site_id,job_id),UNIQUE(tenant_id,site_id,mission_id),
 FOREIGN KEY(tenant_id,site_id,mission_id) REFERENCES mission,FOREIGN KEY(tenant_id,site_id,lpn_id) REFERENCES lpn,
 FOREIGN KEY(tenant_id,site_id,current_node) REFERENCES route_node,FOREIGN KEY(tenant_id,site_id,destination_node) REFERENCES route_node,
 FOREIGN KEY(tenant_id,site_id,edge_id) REFERENCES route_edge,CHECK((state='leased')=(lease_token IS NOT NULL AND lease_until IS NOT NULL AND edge_id IS NOT NULL)));
CREATE UNIQUE INDEX wcs_active_lpn ON wcs_job(tenant_id,site_id,lpn_id) WHERE state IN ('ready','leased');
CREATE TABLE equipment_attempt(tenant_id uuid NOT NULL,site_id uuid NOT NULL,job_id uuid NOT NULL,attempt integer NOT NULL,edge_id uuid NOT NULL,
 result text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(tenant_id,site_id,job_id,attempt),
 FOREIGN KEY(tenant_id,site_id,job_id) REFERENCES wcs_job,FOREIGN KEY(tenant_id,site_id,edge_id) REFERENCES route_edge);

-- Explicit WMS->WES bridge: consume stock-reserve event; import only active
-- reservations on the named balance. Reservation uniqueness handles late/repeated events.
CREATE FUNCTION wes_ingest(t uuid,s uuid,e uuid,tr uuid,b uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE n integer;
BEGIN
 PERFORM require_role(t,s,ARRAY['wes']::business_role[]);
 IF EXISTS(SELECT FROM inbox WHERE tenant_id=t AND site_id=s AND consumer='wes-reserve' AND event_id=e) THEN RETURN 0; END IF;
 INSERT INTO mission(tenant_id,site_id,reservation_id,lpn_id,zone_id,source_node,destination_node,units,priority,deadline,pick_sequence,trace_id)
 SELECT r.tenant_id,r.site_id,r.reservation_id,sb.lpn_id,a.zone_id,lr.source_node,lr.destination_node,r.quantity,o.customer_priority,
 LEAST(o.sla_at,COALESCE(o.carrier_cutoff,o.sla_at)),loc.pick_sequence,tr
 FROM reservation r JOIN stock_balance sb USING(tenant_id,site_id,balance_id,sku_id)
 JOIN order_line ol USING(tenant_id,site_id,line_id,sku_id) JOIN warehouse_order o USING(tenant_id,site_id,order_id)
 JOIN location loc USING(tenant_id,site_id,location_id) JOIN rack_level rl USING(tenant_id,site_id,level_id)
 JOIN rack ra USING(tenant_id,site_id,rack_id) JOIN aisle a USING(tenant_id,site_id,aisle_id)
 JOIN location_route lr USING(tenant_id,site_id,location_id)
 WHERE r.tenant_id=t AND r.site_id=s AND r.balance_id=b AND r.state='active' ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF EXISTS(SELECT FROM reservation r WHERE r.tenant_id=t AND r.site_id=s AND r.balance_id=b AND r.state='active'
  AND NOT EXISTS(SELECT FROM mission m WHERE m.tenant_id=t AND m.site_id=s AND m.reservation_id=r.reservation_id)) THEN RAISE EXCEPTION 'ROUTE_CONFIGURATION_MISSING'; END IF;
 INSERT INTO inbox(tenant_id,site_id,consumer,event_id) VALUES(t,s,'wes-reserve',e) ON CONFLICT DO NOTHING;
 RETURN n;
END $$;
CREATE FUNCTION wes_plan(t uuid,s uuid,p_limit integer,p_strategy text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE m mission%ROWTYPE; op uuid; w uuid; n integer:=0; eq uuid;
BEGIN
 PERFORM require_role(t,s,ARRAY['wes']::business_role[]);
 IF p_limit NOT BETWEEN 1 AND 1000 OR p_strategy NOT IN ('batch','zone','cluster') THEN RAISE EXCEPTION 'INVALID_WAVE'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('wes/'||t||'/'||s,0));
 UPDATE mission m1 SET state='cancelled' WHERE m1.tenant_id=t AND m1.site_id=s AND m1.state IN ('ready','exception')
 AND EXISTS(SELECT FROM reservation r WHERE r.tenant_id=t AND r.site_id=s AND r.reservation_id=m1.reservation_id AND r.state<>'active');
 FOR m IN SELECT m1.* FROM mission m1 WHERE m1.tenant_id=t AND m1.site_id=s AND m1.state='ready'
 ORDER BY (m1.deadline<=clock_timestamp()) DESC,m1.deadline,m1.priority DESC,
 CASE WHEN p_strategy='zone' THEN m1.zone_id::text WHEN p_strategy='cluster' THEN m1.destination_node ELSE '' END,
 m1.pick_sequence,m1.mission_id FOR UPDATE SKIP LOCKED
 LOOP
  EXIT WHEN n>=p_limit;
  IF EXISTS(SELECT FROM mission mx WHERE mx.tenant_id=t AND mx.site_id=s AND mx.lpn_id=m.lpn_id AND mx.state='dispatched') THEN CONTINUE; END IF;
  SELECT oc.operator_id INTO op FROM operator_capacity oc
  WHERE oc.tenant_id=t AND oc.site_id=s AND oc.zone_id=m.zone_id AND oc.enabled
  AND (SELECT count(*) FROM mission mx WHERE mx.tenant_id=t AND mx.site_id=s AND mx.operator_id=oc.operator_id AND mx.state='dispatched')<oc.capacity
  ORDER BY (SELECT count(*)::numeric/oc.capacity FROM mission mx WHERE mx.tenant_id=t AND mx.site_id=s AND mx.operator_id=oc.operator_id AND mx.state='dispatched'),oc.operator_id LIMIT 1;
  IF op IS NULL THEN CONTINUE; END IF;
  SELECT equipment_id INTO eq FROM route_edge WHERE tenant_id=t AND site_id=s AND src=m.source_node AND NOT blocked ORDER BY cost,edge_id LIMIT 1;
  IF eq IS NULL THEN CONTINUE; END IF;
  IF w IS NULL THEN INSERT INTO wave(tenant_id,site_id,strategy) VALUES(t,s,p_strategy) RETURNING wave_id INTO w; END IF;
  UPDATE mission SET state='dispatched',wave_id=w,operator_id=op WHERE tenant_id=t AND site_id=s AND mission_id=m.mission_id;
  INSERT INTO outbox(tenant_id,site_id,subject,trace_id,lpn_id,task_id,payload) VALUES
  (t,s,'vita.wes.mission.scheduled.v1',m.trace_id,m.lpn_id,m.mission_id,jsonb_build_object('mission_id',m.mission_id,'zone_id',m.zone_id,'destination',m.destination_node,'units',m.units,'priority',m.priority,'deadline',m.deadline)),
  (t,s,'vita.wcs.command.requested.v1',m.trace_id,m.lpn_id,m.mission_id,jsonb_build_object('command_id',m.mission_id,'equipment_id',eq,'operation','route','destination',m.destination_node,'attempt',1,'deadline',m.deadline));
  n:=n+1;
 END LOOP;
 RETURN n;
END $$;
CREATE FUNCTION wcs_ingest(t uuid,s uuid,e uuid,tr uuid,p_task uuid,p_lpn uuid,p_job uuid,p_dest text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE m mission%ROWTYPE;
BEGIN
 PERFORM require_role(t,s,ARRAY['wcs']::business_role[]);
 SELECT * INTO STRICT m FROM mission WHERE tenant_id=t AND site_id=s AND mission_id=p_task;
 IF m.lpn_id<>p_lpn OR m.destination_node<>p_dest OR p_job<>p_task THEN RAISE EXCEPTION 'COMMAND_CORRELATION_MISMATCH'; END IF;
 INSERT INTO inbox(tenant_id,site_id,consumer,event_id) VALUES(t,s,'wcs-command',e) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO wcs_job(tenant_id,site_id,job_id,mission_id,lpn_id,trace_id,current_node,destination_node,deadline)
 VALUES(t,s,p_job,p_task,p_lpn,tr,m.source_node,m.destination_node,m.deadline) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
-- A durable per-hop lease. Site lock serializes route claims/edge reservations.
-- Recursive paths are bounded to 32 network nodes and avoid cycles.
CREATE FUNCTION wcs_claim(t uuid,s uuid,p_seconds integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE j wcs_job%ROWTYPE; ed route_edge%ROWTYPE; tok uuid:=gen_random_uuid(); selected_edge uuid;
BEGIN
 PERFORM require_role(t,s,ARRAY['wcs']::business_role[]);
 IF p_seconds NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'INVALID_LEASE'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('wcs/'||t||'/'||s,0));
 -- Expired claims are considered uncertain; simulator replay uses the stable job/sequence/edge key.
 UPDATE equipment SET state='idle',lease_token=NULL,lease_until=NULL WHERE tenant_id=t AND site_id=s AND state='busy' AND lease_until<=clock_timestamp();
 UPDATE wcs_job SET state='ready',edge_id=NULL,lease_token=NULL,lease_until=NULL,last_error='LEASE_EXPIRED' WHERE tenant_id=t AND site_id=s AND state='leased' AND lease_until<=clock_timestamp();
 FOR j IN SELECT * FROM wcs_job WHERE tenant_id=t AND site_id=s AND state='ready' AND available_at<=clock_timestamp() ORDER BY deadline,job_id FOR UPDATE SKIP LOCKED LOOP
  IF j.attempts>=10 OR j.deadline<clock_timestamp() THEN
   UPDATE wcs_job SET state='dead',last_error='RETRY_OR_DEADLINE' WHERE tenant_id=t AND site_id=s AND job_id=j.job_id;
   INSERT INTO outbox(tenant_id,site_id,subject,trace_id,lpn_id,task_id,payload) SELECT t,s,'vita.wcs.command.nack.v1',j.trace_id,j.lpn_id,j.mission_id,jsonb_build_object('command_id',j.job_id,'equipment_id',equipment_id,'attempt',LEAST(10,GREATEST(1,j.attempts)),'code','RETRY_OR_DEADLINE') FROM equipment WHERE tenant_id=t AND site_id=s ORDER BY equipment_id LIMIT 1;
   CONTINUE;
  END IF;
  WITH RECURSIVE paths(node,visited,first_edge,total_cost,depth) AS (
   SELECT j.current_node,ARRAY[j.current_node],NULL::uuid,0::bigint,0
   UNION ALL SELECT re.dst,p.visited||re.dst,COALESCE(p.first_edge,re.edge_id),p.total_cost+re.cost+re.congestion,p.depth+1
   FROM paths p JOIN route_edge re ON re.tenant_id=t AND re.site_id=s AND re.src=p.node
   JOIN equipment eq ON eq.tenant_id=t AND eq.site_id=s AND eq.equipment_id=re.equipment_id
   WHERE NOT re.blocked AND eq.state NOT IN ('jammed','offline') AND (p.depth>0 OR eq.state='idle') AND NOT re.dst=ANY(p.visited) AND p.depth<32
  ) SELECT first_edge INTO selected_edge FROM paths WHERE node=j.destination_node ORDER BY total_cost,first_edge LIMIT 1;
  IF selected_edge IS NULL THEN
   UPDATE wcs_job SET attempts=attempts+1,available_at=clock_timestamp()+interval '2 seconds',last_error='NO_ROUTE' WHERE tenant_id=t AND site_id=s AND job_id=j.job_id;
   CONTINUE;
  END IF;
  SELECT * INTO STRICT ed FROM route_edge WHERE tenant_id=t AND site_id=s AND edge_id=selected_edge;
  UPDATE equipment SET state='busy',lease_token=tok,lease_until=clock_timestamp()+make_interval(secs=>p_seconds)
  WHERE tenant_id=t AND site_id=s AND equipment_id=ed.equipment_id AND state='idle';
  IF NOT FOUND THEN CONTINUE; END IF;
  UPDATE wcs_job SET state='leased',edge_id=ed.edge_id,lease_token=tok,lease_until=clock_timestamp()+make_interval(secs=>p_seconds),attempts=attempts+1
   WHERE tenant_id=t AND site_id=s AND job_id=j.job_id;
  RETURN jsonb_build_object('job_id',j.job_id,'mission_id',j.mission_id,'trace_id',j.trace_id,'lpn_id',j.lpn_id,'sequence',j.sequence,'edge_id',ed.edge_id,'equipment_id',ed.equipment_id,'destination',ed.dst,'lease_token',tok,'attempt',j.attempts+1);
 END LOOP;
 RETURN NULL;
END $$;
CREATE FUNCTION wcs_result(t uuid,s uuid,p_job uuid,p_token uuid,p_code text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE j wcs_job%ROWTYPE; ed route_edge%ROWTYPE; terminal boolean;
BEGIN
 PERFORM require_role(t,s,ARRAY['wcs']::business_role[]);
 IF p_code NOT IN ('ACK','JAMMED','TIMEOUT','SENSOR','OFFLINE') THEN RAISE EXCEPTION 'INVALID_RESULT'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('wcs/'||t||'/'||s,0));
 SELECT * INTO j FROM wcs_job WHERE tenant_id=t AND site_id=s AND job_id=p_job AND state='leased' AND lease_token=p_token AND lease_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO STRICT ed FROM route_edge WHERE tenant_id=t AND site_id=s AND edge_id=j.edge_id;
 INSERT INTO equipment_attempt(tenant_id,site_id,job_id,attempt,edge_id,result) VALUES(t,s,p_job,j.attempts,ed.edge_id,p_code);
 UPDATE equipment SET state=CASE p_code WHEN 'JAMMED' THEN 'jammed' WHEN 'OFFLINE' THEN 'offline' ELSE 'idle' END,lease_token=NULL,lease_until=NULL WHERE tenant_id=t AND site_id=s AND equipment_id=ed.equipment_id AND lease_token=p_token;
 IF p_code IN ('JAMMED','OFFLINE') THEN UPDATE route_edge SET blocked=true WHERE tenant_id=t AND site_id=s AND equipment_id=ed.equipment_id; END IF;
 terminal:=p_code='ACK' AND ed.dst=j.destination_node;
 UPDATE wcs_job SET state=CASE WHEN terminal THEN 'done'::task_state ELSE 'ready'::task_state END,
 current_node=CASE WHEN p_code='ACK' THEN ed.dst ELSE current_node END,sequence=sequence+CASE WHEN p_code='ACK' THEN 1 ELSE 0 END,
 edge_id=NULL,lease_token=NULL,lease_until=NULL,last_error=CASE WHEN p_code='ACK' THEN NULL ELSE p_code END,
 available_at=clock_timestamp()+CASE WHEN p_code='ACK' THEN interval '0' ELSE interval '1 second' END WHERE tenant_id=t AND site_id=s AND job_id=p_job;
 IF terminal THEN INSERT INTO outbox(tenant_id,site_id,subject,trace_id,lpn_id,task_id,payload) VALUES(t,s,'vita.wcs.command.ack.v1',j.trace_id,j.lpn_id,j.mission_id,jsonb_build_object('command_id',j.job_id,'equipment_id',ed.equipment_id,'attempt',j.attempts,'code','ACK')); END IF;
 RETURN true;
END $$;
CREATE FUNCTION wes_result(t uuid,s uuid,e uuid,p_task uuid,p_code text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 PERFORM require_role(t,s,ARRAY['wes']::business_role[]);
 INSERT INTO inbox(tenant_id,site_id,consumer,event_id) VALUES(t,s,'wes-result',e) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE mission SET state=CASE WHEN p_code='ACK' THEN 'done' ELSE 'exception' END,exception_code=CASE WHEN p_code='ACK' THEN NULL ELSE p_code END WHERE tenant_id=t AND site_id=s AND mission_id=p_task AND state='dispatched';
 RETURN FOUND;
END $$;
CREATE FUNCTION ship_verified(t uuid,s uuid,k text,tr uuid,p_line uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 PERFORM require_role(t,s,ARRAY['wms']::business_role[]);
 PERFORM 1 FROM order_line WHERE tenant_id=t AND site_id=s AND line_id=p_line FOR UPDATE;
 IF EXISTS(SELECT FROM reservation r WHERE r.tenant_id=t AND r.site_id=s AND r.line_id=p_line AND r.state='active' AND NOT EXISTS(SELECT FROM mission m WHERE m.tenant_id=t AND m.site_id=s AND m.reservation_id=r.reservation_id AND m.state='done')) THEN RAISE EXCEPTION 'PICKING_NOT_CONFIRMED'; END IF;
 RETURN close_line_reservations(t,s,k,tr,p_line,true);
END $$;
DO $$ DECLARE rel text; BEGIN
 FOREACH rel IN ARRAY ARRAY['route_node','equipment','route_edge','location_route','operator_capacity','wave','mission','wcs_job','equipment_attempt'] LOOP
 EXECUTE format('ALTER TABLE vita.%I ENABLE ROW LEVEL SECURITY',rel);
 EXECUTE format('CREATE POLICY scoped_read ON vita.%I FOR SELECT TO vita_api USING (vita.can_access(tenant_id,site_id))',rel);
 EXECUTE format('GRANT SELECT ON vita.%I TO vita_api',rel);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION wes_ingest(uuid,uuid,uuid,uuid,uuid),wes_plan(uuid,uuid,integer,text),wcs_ingest(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text),wcs_claim(uuid,uuid,integer),wcs_result(uuid,uuid,uuid,uuid,text),wes_result(uuid,uuid,uuid,uuid,text),ship_verified(uuid,uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wes_ingest(uuid,uuid,uuid,uuid,uuid),wes_plan(uuid,uuid,integer,text),wcs_ingest(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text),wcs_claim(uuid,uuid,integer),wcs_result(uuid,uuid,uuid,uuid,text),wes_result(uuid,uuid,uuid,uuid,text),ship_verified(uuid,uuid,text,uuid,uuid) TO vita_api;
CREATE FUNCTION release_verified(t uuid,s uuid,k text,tr uuid,p_line uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 PERFORM require_role(t,s,ARRAY['wms']::business_role[]);
 PERFORM pg_advisory_xact_lock(hashtextextended('wes/'||t||'/'||s,0));
 PERFORM 1 FROM order_line WHERE tenant_id=t AND site_id=s AND line_id=p_line FOR UPDATE;
 IF EXISTS(SELECT FROM reservation r JOIN mission m USING(tenant_id,site_id,reservation_id) WHERE r.tenant_id=t AND r.site_id=s AND r.line_id=p_line AND r.state='active' AND m.state IN ('dispatched','done')) THEN RAISE EXCEPTION 'PHYSICAL_EXECUTION_REQUIRES_EXCEPTION_RESOLUTION'; END IF;
 RETURN close_line_reservations(t,s,k,tr,p_line,false);
END $$;
REVOKE ALL ON FUNCTION release_verified(uuid,uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION release_verified(uuid,uuid,text,uuid,uuid) TO vita_api;
RESET ROLE;
