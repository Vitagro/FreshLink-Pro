SET LOCAL ROLE vita_owner;
SET LOCAL search_path=vita,pg_catalog;

-- A command is claimed and completed inside the same transaction as inventory and outbox.
CREATE FUNCTION begin_command(t uuid,s uuid,k text,op text,p jsonb,tr uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
DECLARE c vita.command%ROWTYPE;
BEGIN
 INSERT INTO vita.command(tenant_id,site_id,key,operation,payload,trace_id) VALUES(t,s,k,op,p,tr) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT c FROM vita.command WHERE tenant_id=t AND site_id=s AND key=k FOR UPDATE;
 IF c.operation<>op OR c.payload<>p OR c.actor<>session_user THEN
   RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='IDEMPOTENCY_CONFLICT';
 END IF;
 RETURN c.result;
END $$;
CREATE FUNCTION finish_command(t uuid,s uuid,k text,r jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
BEGIN
 UPDATE vita.command SET result=r WHERE tenant_id=t AND site_id=s AND key=k AND result IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'COMMAND_ALREADY_COMPLETED'; END IF;
 RETURN r;
END $$;
CREATE FUNCTION lock_sku(t uuid,s uuid,sku uuid) RETURNS void LANGUAGE sql SET search_path=pg_catalog,vita AS $$
 SELECT pg_advisory_xact_lock(hashtextextended(t::text||'/'||s::text||'/'||sku::text,0));
$$;
CREATE FUNCTION base_quantity(t uuid,sku uuid,uom text,n bigint) RETURNS bigint LANGUAGE plpgsql STABLE SET search_path=pg_catalog,vita AS $$
DECLARE factor bigint; q numeric;
BEGIN
 SELECT base_units INTO STRICT factor FROM vita.sku_uom WHERE tenant_id=t AND sku_id=sku AND code=uom;
 q:=n::numeric*factor; IF q IS NULL OR q<1 OR q>1000000000000 THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
 RETURN q::bigint;
END $$;
CREATE FUNCTION apply_delta(t uuid,s uuid,b uuid,k text,kind text,dh bigint,dr bigint) RETURNS bigint
LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
DECLARE old vita.stock_balance%ROWTYPE; v bigint; c vita.command%ROWTYPE; loc vita.location%ROWTYPE;
 weight_used numeric; volume_used numeric; product vita.sku%ROWTYPE; ev uuid;
BEGIN
 SELECT * INTO STRICT old FROM vita.stock_balance WHERE tenant_id=t AND site_id=s AND balance_id=b FOR UPDATE;
 SELECT * INTO STRICT c FROM vita.command WHERE tenant_id=t AND site_id=s AND key=k;
 IF dh=0 AND dr=0 THEN RETURN old.version; END IF;
 IF dh>0 THEN
   UPDATE vita.location SET capacity_version=capacity_version+1 WHERE tenant_id=t AND site_id=s AND location_id=old.location_id RETURNING * INTO STRICT loc;
   SELECT * INTO STRICT product FROM vita.sku WHERE tenant_id=t AND sku_id=old.sku_id;
   IF NOT loc.enabled OR (loc.compatibility_group IS NOT NULL AND loc.compatibility_group IS DISTINCT FROM product.compatibility_group) THEN
    RAISE EXCEPTION 'LOCATION_INCOMPATIBLE';
   END IF;
   SELECT COALESCE(sum(sb.on_hand::numeric*sk.base_weight_g),0), COALESCE(sum(sb.on_hand::numeric*sk.base_volume_cm3),0)
   INTO weight_used,volume_used FROM vita.stock_balance sb JOIN vita.sku sk USING(tenant_id,sku_id)
   WHERE sb.tenant_id=t AND sb.site_id=s AND sb.location_id=loc.location_id;
   IF weight_used+dh::numeric*product.base_weight_g>loc.max_weight_g OR volume_used+dh::numeric*product.base_volume_cm3>loc.max_volume_cm3 THEN
     RAISE EXCEPTION 'LOCATION_CAPACITY_EXCEEDED';
   END IF;
 END IF;
 UPDATE vita.stock_balance SET on_hand=old.on_hand+dh,reserved=old.reserved+dr,version=old.version+1
 WHERE tenant_id=t AND site_id=s AND balance_id=b RETURNING version INTO v;
 INSERT INTO vita.movement(tenant_id,site_id,balance_id,command_key,trace_id,kind,delta_on_hand,delta_reserved,before_on_hand,before_reserved,after_on_hand,after_reserved,balance_version)
 VALUES(t,s,b,k,c.trace_id,kind,dh,dr,old.on_hand,old.reserved,old.on_hand+dh,old.reserved+dr,v) RETURNING event_id INTO ev;
 INSERT INTO vita.outbox(tenant_id,site_id,event_id,subject,trace_id,lpn_id,payload)
 VALUES(t,s,ev,'vita.wms.stock.'||kind||'.v1',c.trace_id,old.lpn_id,
 jsonb_build_object('balance_id',b,'sku_id',old.sku_id,'lot_id',old.lot_id,'lpn_id',old.lpn_id,'on_hand',old.on_hand+dh,'reserved',old.reserved+dr,'version',v,'delta_on_hand',dh,'delta_reserved',dr));
 RETURN v;
END $$;

CREATE FUNCTION receive_stock(t uuid,s uuid,k text,tr uuid,p_lpn uuid,p_sku uuid,p_lot uuid,p_uom text,p_qty bigint,p_status stock_status DEFAULT 'available')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE cached jsonb; p jsonb; q bigint; l vita.lpn%ROWTYPE; lt vita.lot%ROWTYPE; b uuid; today date;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms']::vita.business_role[]);
 p:=jsonb_build_object('lpn',p_lpn,'sku',p_sku,'lot',p_lot,'uom',p_uom,'qty',p_qty,'status',p_status);
 cached:=vita.begin_command(t,s,k,'receive',p,tr); IF cached IS NOT NULL THEN RETURN cached; END IF;
 PERFORM vita.lock_sku(t,s,p_sku);
 q:=vita.base_quantity(t,p_sku,p_uom,p_qty);
 SELECT * INTO STRICT l FROM vita.lpn WHERE tenant_id=t AND site_id=s AND lpn_id=p_lpn;
 SELECT * INTO STRICT lt FROM vita.lot WHERE tenant_id=t AND sku_id=p_sku AND lot_id=p_lot;
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date INTO STRICT today FROM vita.site WHERE tenant_id=t AND site_id=s;
 IF p_status='available' AND lt.expires_on<today THEN RAISE EXCEPTION 'EXPIRED_LOT'; END IF;
 IF p_status='available' AND EXISTS(SELECT 1 FROM vita.site WHERE tenant_id=t AND site_id=s AND profile='fresh_crossdock') AND lt.expires_on IS NULL THEN
  RAISE EXCEPTION 'FRESH_REQUIRES_EXPIRY';
 END IF;
 INSERT INTO vita.stock_balance(tenant_id,site_id,location_id,lpn_id,sku_id,lot_id,tracking,status,received_at)
 VALUES(t,s,l.location_id,p_lpn,p_sku,p_lot,lt.tracking,p_status,clock_timestamp()) RETURNING balance_id INTO b;
 PERFORM vita.apply_delta(t,s,b,k,'receive',q,0);
 RETURN vita.finish_command(t,s,k,jsonb_build_object('balance_id',b,'quantity',q));
END $$;

CREATE FUNCTION create_order(t uuid,s uuid,k text,tr uuid,p_ref text,p_sla timestamptz,p_cutoff timestamptz,p_priority integer,p_sku uuid,p_qty bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE c jsonb; o uuid; line uuid;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms','integration']::vita.business_role[]);
 c:=vita.begin_command(t,s,k,'create_order',jsonb_build_object('ref',p_ref,'sla',p_sla,'cutoff',p_cutoff,'priority',p_priority,'sku',p_sku,'qty',p_qty),tr);
 IF c IS NOT NULL THEN RETURN c; END IF;
 INSERT INTO vita.warehouse_order(tenant_id,site_id,external_ref,sla_at,carrier_cutoff,customer_priority)
 VALUES(t,s,p_ref,p_sla,p_cutoff,p_priority) RETURNING order_id INTO o;
 INSERT INTO vita.order_line(tenant_id,site_id,order_id,sku_id,demand) VALUES(t,s,o,p_sku,p_qty) RETURNING line_id INTO line;
 RETURN vita.finish_command(t,s,k,jsonb_build_object('order_id',o,'line_id',line));
END $$;

-- Strict, all-or-nothing allocation. SKIP LOCKED is deliberately not used for stock,
-- because locked eligible FEFO lots are not evidence of stock shortage.
CREATE FUNCTION allocate_stock(t uuid,s uuid,k text,tr uuid,p_line uuid,p_qty bigint,p_strategy strategy DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE cached jsonb; ln vita.order_line%ROWTYPE; b record; allocated bigint:=0; n bigint; rid uuid; rows jsonb:='[]'; today date; method vita.strategy; ordered bigint;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms']::vita.business_role[]);
 cached:=vita.begin_command(t,s,k,'allocate',jsonb_build_object('line',p_line,'qty',p_qty,'strategy',p_strategy),tr); IF cached IS NOT NULL THEN RETURN cached; END IF;
 IF p_qty IS NULL OR p_qty<1 OR p_qty>1000000000000 THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
 SELECT * INTO STRICT ln FROM vita.order_line WHERE tenant_id=t AND site_id=s AND line_id=p_line FOR UPDATE;
 PERFORM vita.lock_sku(t,s,ln.sku_id);
 SELECT COALESCE(sum(quantity),0) INTO ordered FROM vita.reservation WHERE tenant_id=t AND site_id=s AND line_id=p_line AND state IN ('active','shipped');
 IF ordered+p_qty>ln.demand THEN RAISE EXCEPTION 'DEMAND_EXCEEDED'; END IF;
 SELECT COALESCE(p_strategy,default_strategy) INTO STRICT method FROM vita.sku WHERE tenant_id=t AND sku_id=ln.sku_id;
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date INTO STRICT today FROM vita.site WHERE tenant_id=t AND site_id=s;
 FOR b IN SELECT sb.* FROM vita.stock_balance sb JOIN vita.lot lt USING(tenant_id,sku_id,lot_id,tracking)
 JOIN vita.location loc USING(tenant_id,site_id,location_id)
 WHERE sb.tenant_id=t AND sb.site_id=s AND sb.sku_id=ln.sku_id AND sb.status='available' AND sb.on_hand>sb.reserved
 AND loc.enabled AND (lt.expires_on IS NULL OR lt.expires_on>=today)
 ORDER BY CASE WHEN method='fefo' THEN COALESCE(lt.expires_on,lt.best_before) END ASC NULLS LAST,
 CASE WHEN method IN ('fifo','fefo') THEN sb.received_at END ASC,
 CASE WHEN method='lifo' THEN sb.received_at END DESC,sb.balance_id
 FOR UPDATE OF sb
 LOOP
  n:=LEAST(p_qty-allocated,b.on_hand-b.reserved);
  INSERT INTO vita.reservation(tenant_id,site_id,line_id,balance_id,sku_id,quantity)
  VALUES(t,s,p_line,b.balance_id,ln.sku_id,n) RETURNING reservation_id INTO rid;
  PERFORM vita.apply_delta(t,s,b.balance_id,k,'reserve',0,n);
  allocated:=allocated+n;
  rows:=rows||jsonb_build_array(jsonb_build_object('reservation_id',rid,'balance_id',b.balance_id,'lot_id',b.lot_id,'quantity',n));
  EXIT WHEN allocated=p_qty;
 END LOOP;
 IF allocated<>p_qty THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='INSUFFICIENT_STOCK'; END IF;
 RETURN vita.finish_command(t,s,k,jsonb_build_object('quantity',allocated,'allocations',rows));
END $$;

CREATE FUNCTION close_line_reservations(t uuid,s uuid,k text,tr uuid,p_line uuid,p_ship boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE cached jsonb; ln vita.order_line%ROWTYPE; r vita.reservation%ROWTYPE; total bigint:=0;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms']::vita.business_role[]);
 IF p_ship IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
 cached:=vita.begin_command(t,s,k,'close_reservations',jsonb_build_object('line',p_line,'ship',p_ship),tr); IF cached IS NOT NULL THEN RETURN cached; END IF;
 SELECT * INTO STRICT ln FROM vita.order_line WHERE tenant_id=t AND site_id=s AND line_id=p_line FOR UPDATE;
 PERFORM vita.lock_sku(t,s,ln.sku_id);
 FOR r IN SELECT * FROM vita.reservation WHERE tenant_id=t AND site_id=s AND line_id=p_line AND state='active' ORDER BY balance_id,reservation_id FOR UPDATE LOOP
  IF p_ship AND EXISTS(SELECT 1 FROM vita.stock_balance sb JOIN vita.lot lt USING(tenant_id,sku_id,lot_id,tracking) JOIN vita.site si USING(tenant_id,site_id)
    WHERE sb.tenant_id=t AND sb.site_id=s AND sb.balance_id=r.balance_id AND lt.expires_on<(statement_timestamp() AT TIME ZONE si.timezone)::date)
  THEN RAISE EXCEPTION 'EXPIRED_LOT'; END IF;
  UPDATE vita.reservation SET state=CASE WHEN p_ship THEN 'shipped'::vita.reservation_state ELSE 'released'::vita.reservation_state END
   WHERE tenant_id=t AND site_id=s AND reservation_id=r.reservation_id;
  PERFORM vita.apply_delta(t,s,r.balance_id,k,CASE WHEN p_ship THEN 'ship' ELSE 'release' END,CASE WHEN p_ship THEN -r.quantity ELSE 0 END,-r.quantity);
  total:=total+r.quantity;
 END LOOP;
 IF total=0 THEN RAISE EXCEPTION 'NO_ACTIVE_RESERVATIONS'; END IF;
 RETURN vita.finish_command(t,s,k,jsonb_build_object('quantity',total,'shipped',p_ship));
END $$;

CREATE FUNCTION transfer_stock(t uuid,s uuid,k text,tr uuid,p_balance uuid,p_target_lpn uuid,p_qty bigint,p_status stock_status)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE cached jsonb; b vita.stock_balance%ROWTYPE; l vita.lpn%ROWTYPE; target uuid; today date;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms']::vita.business_role[]);
 cached:=vita.begin_command(t,s,k,'transfer',jsonb_build_object('balance',p_balance,'target_lpn',p_target_lpn,'qty',p_qty,'status',p_status),tr); IF cached IS NOT NULL THEN RETURN cached; END IF;
 SELECT * INTO STRICT b FROM vita.stock_balance WHERE tenant_id=t AND site_id=s AND balance_id=p_balance;
 PERFORM vita.lock_sku(t,s,b.sku_id);
 SELECT * INTO STRICT b FROM vita.stock_balance WHERE tenant_id=t AND site_id=s AND balance_id=p_balance FOR UPDATE;
 IF p_qty IS NULL OR p_qty<1 OR p_qty>b.on_hand-b.reserved THEN RAISE EXCEPTION 'INSUFFICIENT_UNRESERVED_STOCK'; END IF;
 SELECT * INTO STRICT l FROM vita.lpn WHERE tenant_id=t AND site_id=s AND lpn_id=p_target_lpn;
 SELECT (statement_timestamp() AT TIME ZONE timezone)::date INTO STRICT today FROM vita.site WHERE tenant_id=t AND site_id=s;
 IF p_status='available' AND EXISTS(SELECT 1 FROM vita.lot lt JOIN vita.site si ON si.tenant_id=lt.tenant_id AND si.site_id=s WHERE lt.tenant_id=t AND lt.lot_id=b.lot_id AND (lt.expires_on<today OR (si.profile='fresh_crossdock' AND lt.expires_on IS NULL))) THEN RAISE EXCEPTION 'LOT_NOT_AVAILABLE'; END IF;
 PERFORM vita.apply_delta(t,s,p_balance,k,'transfer_out',-p_qty,0);
 INSERT INTO vita.stock_balance(tenant_id,site_id,location_id,lpn_id,sku_id,lot_id,tracking,status,received_at)
 VALUES(t,s,l.location_id,p_target_lpn,b.sku_id,b.lot_id,b.tracking,p_status,b.received_at) RETURNING balance_id INTO target;
 PERFORM vita.apply_delta(t,s,target,k,'transfer_in',p_qty,0);
 RETURN vita.finish_command(t,s,k,jsonb_build_object('source_balance',p_balance,'target_balance',target,'quantity',p_qty));
END $$;

CREATE FUNCTION open_count(t uuid,s uuid,k text,tr uuid,p_balance uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE cached jsonb; b vita.stock_balance%ROWTYPE; cid uuid;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms']::vita.business_role[]);
 cached:=vita.begin_command(t,s,k,'open_count',jsonb_build_object('balance',p_balance),tr); IF cached IS NOT NULL THEN RETURN cached; END IF;
 SELECT * INTO STRICT b FROM vita.stock_balance WHERE tenant_id=t AND site_id=s AND balance_id=p_balance FOR UPDATE;
 INSERT INTO vita.inventory_count(tenant_id,site_id,balance_id,snapshot_version,expected_qty) VALUES(t,s,p_balance,b.version,b.on_hand) RETURNING count_id INTO cid;
 RETURN vita.finish_command(t,s,k,jsonb_build_object('count_id',cid,'version',b.version));
END $$;
CREATE FUNCTION reconcile_count(t uuid,s uuid,k text,tr uuid,p_count uuid,p_observed bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE cached jsonb; c vita.inventory_count%ROWTYPE; b vita.stock_balance%ROWTYPE;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms']::vita.business_role[]);
 cached:=vita.begin_command(t,s,k,'reconcile_count',jsonb_build_object('count',p_count,'observed',p_observed),tr); IF cached IS NOT NULL THEN RETURN cached; END IF;
 SELECT * INTO STRICT c FROM vita.inventory_count WHERE tenant_id=t AND site_id=s AND count_id=p_count FOR UPDATE;
 SELECT * INTO STRICT b FROM vita.stock_balance WHERE tenant_id=t AND site_id=s AND balance_id=c.balance_id;
 PERFORM vita.lock_sku(t,s,b.sku_id);
 SELECT * INTO STRICT b FROM vita.stock_balance WHERE tenant_id=t AND site_id=s AND balance_id=c.balance_id FOR UPDATE;
 IF c.state<>'open' OR b.version<>c.snapshot_version THEN RAISE EXCEPTION 'STALE_COUNT'; END IF;
 IF p_observed IS NULL OR p_observed<b.reserved OR p_observed>1000000000000 THEN RAISE EXCEPTION 'COUNT_BELOW_RESERVED_OR_INVALID'; END IF;
 PERFORM vita.apply_delta(t,s,b.balance_id,k,'count',p_observed-b.on_hand,0);
 UPDATE vita.inventory_count SET observed_qty=p_observed,state='reconciled',closed_at=clock_timestamp() WHERE tenant_id=t AND site_id=s AND count_id=p_count;
 RETURN vita.finish_command(t,s,k,jsonb_build_object('count_id',p_count,'discrepancy',p_observed-c.expected_qty));
END $$;
CREATE FUNCTION cancel_count(t uuid,s uuid,k text,tr uuid,p_count uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
DECLARE cached jsonb;
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['wms']::vita.business_role[]);
 cached:=vita.begin_command(t,s,k,'cancel_count',jsonb_build_object('count',p_count),tr); IF cached IS NOT NULL THEN RETURN cached; END IF;
 UPDATE vita.inventory_count SET state='cancelled',closed_at=clock_timestamp() WHERE tenant_id=t AND site_id=s AND count_id=p_count AND state='open';
 IF NOT FOUND THEN RAISE EXCEPTION 'COUNT_NOT_OPEN'; END IF;
 RETURN vita.finish_command(t,s,k,jsonb_build_object('count_id',p_count,'cancelled',true));
END $$;

-- Deferred cross-table invariant: the aggregate reserved quantity must equal active
-- reservation rows at commit; demand cannot be exceeded even by an owner maintenance write.
CREATE FUNCTION assert_balance(t uuid,s uuid,b uuid) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
DECLARE n bigint; a numeric; ldh numeric; ldr numeric; h bigint;
BEGIN
 SELECT on_hand,reserved INTO h,n FROM vita.stock_balance WHERE tenant_id=t AND site_id=s AND balance_id=b;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT COALESCE(sum(quantity),0) INTO a FROM vita.reservation WHERE tenant_id=t AND site_id=s AND balance_id=b AND state='active';
 SELECT COALESCE(sum(delta_on_hand),0),COALESCE(sum(delta_reserved),0) INTO ldh,ldr FROM vita.movement WHERE tenant_id=t AND site_id=s AND balance_id=b;
 IF n<>a OR h<>ldh OR n<>ldr THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='BALANCE_LEDGER_RESERVATION_MISMATCH'; END IF;
END $$;
CREATE FUNCTION assert_line(t uuid,s uuid,l uuid) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,vita AS $$
DECLARE d bigint; a numeric;
BEGIN
 SELECT demand INTO d FROM vita.order_line WHERE tenant_id=t AND site_id=s AND line_id=l;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT COALESCE(sum(quantity),0) INTO a FROM vita.reservation WHERE tenant_id=t AND site_id=s AND line_id=l AND state IN ('active','shipped');
 IF a>d THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='DEMAND_EXCEEDED'; END IF;
END $$;
CREATE FUNCTION balance_constraint() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN PERFORM vita.assert_balance(OLD.tenant_id,OLD.site_id,OLD.balance_id); END IF;
 IF TG_OP<>'DELETE' THEN PERFORM vita.assert_balance(NEW.tenant_id,NEW.site_id,NEW.balance_id); END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION reservation_constraint() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN PERFORM vita.assert_balance(OLD.tenant_id,OLD.site_id,OLD.balance_id); PERFORM vita.assert_line(OLD.tenant_id,OLD.site_id,OLD.line_id); END IF;
 IF TG_OP<>'DELETE' THEN PERFORM vita.assert_balance(NEW.tenant_id,NEW.site_id,NEW.balance_id); PERFORM vita.assert_line(NEW.tenant_id,NEW.site_id,NEW.line_id); END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION demand_constraint() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN PERFORM vita.assert_line(NEW.tenant_id,NEW.site_id,NEW.line_id); RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER balance_consistency AFTER INSERT OR UPDATE OR DELETE ON stock_balance DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION balance_constraint();
CREATE CONSTRAINT TRIGGER reservation_consistency AFTER INSERT OR UPDATE OR DELETE ON reservation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reservation_constraint();
CREATE CONSTRAINT TRIGGER demand_consistency AFTER INSERT OR UPDATE ON order_line DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION demand_constraint();
-- Partitioned-table constraint triggers are not needed here: all writes to ledger are
-- private apply_delta; the deferred stock checks validate the complete transaction.

-- Lease-based transactional outbox, at-least-once publication; ACK must carry lease token.
CREATE FUNCTION claim_outbox(t uuid,s uuid,p_limit integer,p_lease_seconds integer) RETURNS SETOF vita.outbox
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['integration']::vita.business_role[]);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 1 AND 600 THEN RAISE EXCEPTION 'INVALID_LEASE'; END IF;
 UPDATE vita.outbox SET state='dead',lease_token=NULL,lease_until=NULL,last_error='MAX_ATTEMPTS_EXPIRED'
 WHERE tenant_id=t AND site_id=s AND attempts>=10 AND (state='ready' OR (state='leased' AND lease_until<=clock_timestamp()));
 RETURN QUERY WITH candidates AS (
 SELECT event_id FROM vita.outbox WHERE tenant_id=t AND site_id=s AND available_at<=clock_timestamp() AND attempts<10
 AND (state='ready' OR (state='leased' AND lease_until<=clock_timestamp()))
 ORDER BY available_at,created_at,event_id FOR UPDATE SKIP LOCKED LIMIT p_limit
 )
 UPDATE vita.outbox o SET state='leased',lease_token=gen_random_uuid(),lease_until=clock_timestamp()+make_interval(secs=>p_lease_seconds),attempts=o.attempts+1
 FROM candidates c WHERE o.tenant_id=t AND o.site_id=s AND o.event_id=c.event_id RETURNING o.*;
END $$;
CREATE FUNCTION ack_outbox(t uuid,s uuid,id uuid,token uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['integration']::vita.business_role[]);
 UPDATE vita.outbox SET state='done',published_at=clock_timestamp(),lease_token=NULL,lease_until=NULL
 WHERE tenant_id=t AND site_id=s AND event_id=id AND state='leased' AND lease_token=token AND lease_until>clock_timestamp();
 RETURN FOUND;
END $$;
CREATE FUNCTION nack_outbox(t uuid,s uuid,id uuid,token uuid,error_message text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,vita AS $$
BEGIN
 PERFORM vita.require_role(t,s,ARRAY['integration']::vita.business_role[]);
 UPDATE vita.outbox SET state=CASE WHEN attempts>=10 THEN 'dead'::vita.task_state ELSE 'ready'::vita.task_state END,
 available_at=clock_timestamp()+make_interval(secs=>LEAST(300,1<<LEAST(attempts,8))),lease_token=NULL,lease_until=NULL,last_error=left(error_message,1000)
 WHERE tenant_id=t AND site_id=s AND event_id=id AND state='leased' AND lease_token=token AND lease_until>clock_timestamp();
 RETURN FOUND;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA vita FROM PUBLIC,vita_api;
GRANT EXECUTE ON FUNCTION can_access(uuid,uuid),receive_stock(uuid,uuid,text,uuid,uuid,uuid,uuid,text,bigint,stock_status),
 create_order(uuid,uuid,text,uuid,text,timestamptz,timestamptz,integer,uuid,bigint),
 allocate_stock(uuid,uuid,text,uuid,uuid,bigint,strategy),close_line_reservations(uuid,uuid,text,uuid,uuid,boolean),
 transfer_stock(uuid,uuid,text,uuid,uuid,uuid,bigint,stock_status),open_count(uuid,uuid,text,uuid,uuid),reconcile_count(uuid,uuid,text,uuid,uuid,bigint),
 cancel_count(uuid,uuid,text,uuid,uuid),claim_outbox(uuid,uuid,integer,integer),ack_outbox(uuid,uuid,uuid,uuid),nack_outbox(uuid,uuid,uuid,uuid,text)
 TO vita_api;
RESET ROLE;
