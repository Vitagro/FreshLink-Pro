import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEvent, deduplicationKey } from './integration-envelope.mjs';
const scope = {tenantId:'tenant-a',siteId:'site-a'};
const input = {...scope,aggregateId:'order-1',correlationId:'corr-1',type:'erp.order.released',sequence:1,payload:{quantity:2}};
test('event envelope preserves scope and copies payload',()=>{
 const source=structuredClone(input); const e=createEvent(source,scope);
 source.payload.quantity=9;
 assert.equal(e.payload.quantity,2); assert.equal(e.version,1);
 assert.equal(e.tenantId,scope.tenantId); assert.equal(e.siteId,scope.siteId);
 assert.match(e.id,/^[0-9a-f-]{36}$/i);
});
test('cross tenant and site rejected',()=>{
 for(const override of [{tenantId:'tenant-b'},{siteId:'site-b'}]) assert.throws(()=>createEvent({...input,...override},scope),/SCOPE_MISMATCH/);
});
test('missing trusted scope rejected',()=>assert.throws(()=>createEvent(input,null),/INVALID_EVENT/));
test('real machine command rejected',()=>assert.throws(()=>createEvent({...input,type:'wcs.machine.command'},scope),/INVALID_EVENT/));
test('invalid sequence rejected',()=>{for(const sequence of [0,-1,1.5]) assert.throws(()=>createEvent({...input,sequence},scope),/INVALID_EVENT/);});
test('oversized payload rejected',()=>assert.throws(()=>createEvent({...input,payload:{data:'x'.repeat(65536)}},scope),/PAYLOAD_TOO_LARGE/));
test('dedup key stable per persisted event and consumer',()=>{
 const e=createEvent(input,scope);
 assert.equal(deduplicationKey(e,'wms'),deduplicationKey(structuredClone(e),'wms'));
 assert.notEqual(deduplicationKey(e,'wms'),deduplicationKey(e,'billing'));
 assert.notEqual(deduplicationKey(e,'wms'),deduplicationKey({...e,tenantId:'tenant-b'},'wms'));
});
