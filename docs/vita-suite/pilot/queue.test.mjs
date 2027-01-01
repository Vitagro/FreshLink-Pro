import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openPilot} from './store.mjs';
test('local queue: tenant scope, retry, lease recovery, dead letter, acknowledgement',()=>{
 let now=0;const db=openPilot(':memory:',{clock:()=>now});
 try{
  for(const [login,tenantId] of [['alice','a'],['bob','b']])db.createUser({login,password:'synthetic-queue-password',tenantId,siteId:'s',role:'manager'});
  const a=db.login('alice','synthetic-queue-password'),b=db.login('bob','synthetic-queue-password');
  db.execute(a,'receive',{sku:'A',lot:'L',location:'X',quantity:12},'r');const order=db.execute(a,'order',{customer:'X',sku:'A',quantity:3},'o');db.execute(a,'release',{orderId:order.id},'release');
  assert.equal(db.claim(b),null);const job=db.claim(a);assert.equal(job.destination,'wms');assert.equal(db.claim(a),null);
  assert.throws(()=>db.settle(b,job,true),/LEASE_LOST/);
  assert.equal(db.settle(a,job,false),'pending');assert.equal(db.claim(a),null);
  now+=2000;const retry=db.claim(a);assert.equal(retry.attempt,2);now+=31000;const recovery=db.claim(a);assert.equal(recovery.attempt,3);assert.throws(()=>db.settle(a,retry,true),/LEASE_LOST/);
  assert.equal(db.settle(a,recovery,true),'delivered');assert.equal(db.claim(a),null);
  const other=db.execute(a,'order',{customer:'Y',sku:'A',quantity:2},'o2');db.execute(a,'release',{orderId:other.id},'release2');
  for(let i=1;i<=5;i++){const attempt=db.claim(a);assert.equal(attempt.attempt,i);assert.equal(db.settle(a,attempt,false),i===5?'dead':'pending');now+=60001;}
  assert.deepEqual(db.deliveryStatus(a).map(x=>x.status).sort(),['dead','delivered']);assert.equal(db.claim(a),null);
 }finally{db.close();}
});
