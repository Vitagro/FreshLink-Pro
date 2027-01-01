\set ON_ERROR_STOP on
SET search_path=pg_catalog,vita;
BEGIN;
INSERT INTO tenant(tenant_id,code,name) VALUES
 ('00000000-0000-0000-0000-000000000001','VITA-DEMO-DRY','Synthetic Dry'),
 ('00000000-0000-0000-0000-000000000002','VITA-DEMO-FRESH','Synthetic Fresh');
INSERT INTO site(tenant_id,site_id,code,name,profile) VALUES
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','DRY','Dry test','dry_3pl'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','FRESH','Fresh test','fresh_crossdock');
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

INSERT INTO route_node(tenant_id,site_id,code) SELECT tenant_id,site_id,n FROM site CROSS JOIN (VALUES('SOURCE'),('A'),('B'),('DOCK')) q(n);
INSERT INTO equipment(tenant_id,site_id,equipment_id,code,kind)
 SELECT s.tenant_id,s.site_id,e.equipment_id::uuid,e.code,e.kind::equipment_kind FROM site s CROSS JOIN
 (VALUES('11111111-1111-4111-8111-111111111111','CONV-A','conveyor'),('22222222-2222-4222-8222-222222222222','SORT-A','sorter'),('33333333-3333-4333-8333-333333333333','CONV-B','conveyor'),('44444444-4444-4444-8444-444444444444','SORT-B','sorter')) e(equipment_id,code,kind);
INSERT INTO route_edge(tenant_id,site_id,src,dst,equipment_id,cost) SELECT tenant_id,site_id,src,dst,id::uuid,cost FROM site CROSS JOIN
 (VALUES('SOURCE','A','11111111-1111-4111-8111-111111111111',1),('A','DOCK','22222222-2222-4222-8222-222222222222',1),('SOURCE','B','33333333-3333-4333-8333-333333333333',5),('B','DOCK','44444444-4444-4444-8444-444444444444',5)) q(src,dst,id,cost);
INSERT INTO location_route SELECT tenant_id,site_id,location_id,'SOURCE','DOCK' FROM location;
INSERT INTO operator_capacity(tenant_id,site_id,zone_id,capacity) SELECT tenant_id,site_id,zone_id,5 FROM zone;
COMMIT;
