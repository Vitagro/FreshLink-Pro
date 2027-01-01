import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemo} from './engine.mjs';
const scope={tenantId:'demo',siteId:'warehouse'},manager={...scope,role:'manager'};
function setup(){const app=createDemo(scope,()=>Date.parse('2026-12-27'));let n=0;const run=(action,data,p=manager,key=String(++n))=>app.execute(p,action,data,key);return {app,run};}
const receipt={sku:'SKU',lot:'L1',location:'A01',quantity:10,expiry:'2027-01-01'};
test('end to end: intake, sales, FEFO reservation, scheduling, simulation, shipment, delivery, billing',()=>{
 const {app,run}=setup();run('receive',receipt);const o=run('order',{customer:'Demo',sku:'SKU',quantity:4});run('release',{orderId:o.id});
 const [m]=run('schedule',{capacity:1});assert.equal(run('simulate',{missionId:m.missionId}).hardwareCommandSent,false);
 run('ship',{orderId:o.id});run('deliver',{orderId:o.id});assert.equal(run('bill',{orderId:o.id}).totalMinor,1000);
 const v=app.view(manager);assert.equal(v.metrics.onHand,6);assert.equal(v.metrics.reserved,0);assert.equal(v.events.length,6);assert.equal(v.orders[0].status,'billed');
});
test('tenant, site and role checks apply to reads and writes',()=>{const {app,run}=setup();assert.throws(()=>app.view({...manager,tenantId:'other'}),/FORBIDDEN/);assert.throws(()=>run('receive',receipt,{...manager,siteId:'other'}),/FORBIDDEN/);assert.throws(()=>run('receive',receipt,{...manager,role:'viewer'}),/FORBIDDEN/);});
test('over-reservation rolls back and never goes negative',()=>{const {app,run}=setup();run('receive',receipt);const a=run('order',{customer:'A',sku:'SKU',quantity:7});const b=run('order',{customer:'B',sku:'SKU',quantity:4});run('release',{orderId:a.id});assert.throws(()=>run('release',{orderId:b.id}),/INSUFFICIENT_STOCK/);const v=app.view(manager);assert.equal(v.metrics.reserved,7);assert.equal(v.orders[1].status,'draft');assert.equal(v.missions.length,1);});
test('idempotent replay and conflicting reuse',()=>{const {app,run}=setup();const a=run('receive',receipt,manager,'same');assert.deepEqual(run('receive',receipt,manager,'same'),a);assert.throws(()=>run('receive',{...receipt,quantity:2},manager,'same'),/IDEMPOTENCY_CONFLICT/);assert.equal(app.view(manager).stock.length,1);});
test('expired lots excluded and earliest valid lot used',()=>{const {app,run}=setup();run('receive',{...receipt,expiry:'2026-12-26'});const valid=run('receive',receipt);run('receive',{...receipt,expiry:'2027-02-01'});const o=run('order',{customer:'A',sku:'SKU',quantity:2});assert.equal(run('release',{orderId:o.id}).allocations[0].id,valid.id);});
test('manual warehouse path independent of simulator and premature bill rejected',()=>{const {app,run}=setup();run('receive',receipt);const o=run('order',{customer:'A',sku:'SKU',quantity:2});assert.throws(()=>run('bill',{orderId:o.id}),/INVALID_TRANSITION/);run('release',{orderId:o.id});assert.throws(()=>run('ship',{orderId:o.id}),/PICKING_NOT_CONFIRMED/);run('ship',{orderId:o.id,manualConfirmed:true});assert.equal(app.view(manager).orders[0].status,'shipped');});
test('read and command results cannot mutate internal state',()=>{const {app,run}=setup();const a=run('receive',receipt);a.onHand=0;const v=app.view(manager);v.stock[0].onHand=0;assert.equal(app.view(manager).metrics.onHand,10);});
