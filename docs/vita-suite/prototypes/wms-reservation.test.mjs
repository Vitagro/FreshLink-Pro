import { test } from 'node:test';
import assert from 'node:assert/strict';

// Pure domain prototype. Authentication, persistence and concurrency are adapter responsibilities.
export function reserve(stock, request) {
  const { tenantId, siteId, sku, quantity } = request;
  if (![tenantId, siteId, sku].every(v => typeof v === 'string' && v.length > 0) || !Number.isSafeInteger(quantity) || quantity <= 0) throw new Error('INVALID_REQUEST');
  const candidates = stock.filter(r => r.tenantId === tenantId && r.siteId === siteId && r.sku === sku && r.status === 'available');
  for (const r of candidates) {
    if (!Number.isSafeInteger(r.onHand) || !Number.isSafeInteger(r.reserved) || r.reserved < 0 || r.onHand < r.reserved) throw new Error('INVALID_STOCK');
  }
  const sorted = [...candidates].sort((a,b) => (a.expiry ?? '9999-12-31').localeCompare(b.expiry ?? '9999-12-31') || a.id.localeCompare(b.id));
  let remaining = quantity;
  const allocations = [];
  for (const r of sorted) {
    const amount = Math.min(remaining, r.onHand - r.reserved);
    if (amount > 0) allocations.push({id:r.id, quantity:amount});
    remaining -= amount;
    if (!remaining) break;
  }
  if (remaining) throw new Error('INSUFFICIENT_STOCK');
  return allocations;
}
const row = {tenantId:'demo-a',siteId:'site-a',sku:'SKU-1',status:'available',onHand:10,reserved:2};
const req = {tenantId:'demo-a',siteId:'site-a',sku:'SKU-1',quantity:9};
test('FEFO and split allocation',()=>assert.deepEqual(reserve([{...row,id:'later',expiry:'2027-02-01'},{...row,id:'early',expiry:'2027-01-01'}],req),[{id:'early',quantity:8},{id:'later',quantity:1}]));
test('tenant and site isolation',()=>assert.throws(()=>reserve([{...row,id:'a'},{...row,id:'b',tenantId:'demo-b'},{...row,id:'c',siteId:'site-b'}],req),/INSUFFICIENT_STOCK/));
test('quarantine excluded',()=>assert.throws(()=>reserve([{...row,id:'a',status:'quarantine'}],req),/INSUFFICIENT_STOCK/));
test('invalid quantities rejected',()=>assert.throws(()=>reserve([],{...req,quantity:-1}),/INVALID_REQUEST/));
test('no mutation on failure',()=>{const rows=[{...row,id:'a'}];const before=JSON.stringify(rows);assert.throws(()=>reserve(rows,req));assert.equal(JSON.stringify(rows),before);});
