import { test } from 'node:test';
import assert from 'node:assert/strict';

import { reserve } from './wms-reservation.mjs';
const row = {tenantId:'demo-a',siteId:'site-a',sku:'SKU-1',status:'available',onHand:10,reserved:2};
const req = {tenantId:'demo-a',siteId:'site-a',sku:'SKU-1',quantity:9};
test('FEFO and split allocation',()=>assert.deepEqual(reserve([{...row,id:'later',expiry:'2027-02-01'},{...row,id:'early',expiry:'2027-01-01'}],req),[{id:'early',quantity:8},{id:'later',quantity:1}]));
test('tenant and site isolation',()=>assert.throws(()=>reserve([{...row,id:'a'},{...row,id:'b',tenantId:'demo-b'},{...row,id:'c',siteId:'site-b'}],req),/INSUFFICIENT_STOCK/));
test('quarantine excluded',()=>assert.throws(()=>reserve([{...row,id:'a',status:'quarantine'}],req),/INSUFFICIENT_STOCK/));
test('invalid quantities rejected',()=>assert.throws(()=>reserve([],{...req,quantity:-1}),/INVALID_REQUEST/));
test('no mutation on failure',()=>{const rows=[{...row,id:'a'}];const before=JSON.stringify(rows);assert.throws(()=>reserve(rows,req));assert.equal(JSON.stringify(rows),before);});
