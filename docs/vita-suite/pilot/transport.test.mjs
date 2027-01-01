import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac,createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {openPilot} from './store.mjs';
import {makeInbox,relayOnce} from './transport.mjs';

const password='synthetic-transport-password';
const scope={tenantId:'test',siteId:'warehouse'};
const secret=()=>randomBytes(32).toString('hex');
async function listen(server){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return 'http://127.0.0.1:'+server.address().port+'/v1/receive';
}
function order(db,token){
  db.execute(token,'receive',{sku:'A',lot:'L',location:'X',quantity:12},'r');
  const o=db.execute(token,'order',{customer:'X',sku:'A',quantity:3},'o');
  db.execute(token,'release',{orderId:o.id},'release');
  return o;
}
test('signed local integration completes WMS, WES, WCS, ERP, TMS and Billing deliveries',async()=>{
  const db=openPilot(':memory:');
  const boxes=[];
  try {
    db.createUser({login:'manager',password,...scope,role:'manager'});
    const token=db.login('manager',password),o=order(db,token);
    const [mission]=db.execute(token,'schedule',{capacity:1},'schedule');
    db.execute(token,'simulate',{missionId:mission.missionId},'simulate');
    db.execute(token,'ship',{orderId:o.id},'ship');
    db.execute(token,'deliver',{orderId:o.id},'deliver');
    db.execute(token,'bill',{orderId:o.id},'bill');
    const config={};
    for(const destination of ['wms','wes','wcs','erp','tms','billing']){
      const key=secret(),box=makeInbox({filename:':memory:',...scope,destination,secret:key});
      boxes.push(box);config[destination]={secret:key,url:await listen(box.server)};
    }
    let results=[];
    for(let i=0;i<20;i++){const result=await relayOnce(db,token,config);if(!result)break;results.push(result);}
    assert.equal(results.length,8);
    assert.ok(results.every(x=>x.status==='delivered'));
    assert.equal(boxes.reduce((n,b)=>n+b.receipts().length,0),8);
    assert.ok(db.deliveryStatus(token).every(x=>x.status==='delivered'));
  } finally {for(const box of boxes)await box.close();db.close();}
});
test('persistent receiver rejects tampering, foreign scope, stale signature and conflicting replay',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'vita-inbox-'));
  const db=openPilot(':memory:');
  const key=secret(),destination='wms',filename=join(dir,'inbox.sqlite');
  let box;
  try{
    db.createUser({login:'manager',password,...scope,role:'manager'});
    const token=db.login('manager',password);order(db,token);
    const job=db.claim(token),event=job.event;
    const open=async()=>{box=makeInbox({filename,...scope,destination,secret:key});return listen(box.server);};
    let url=await open();
    const send=(e,{stamp=String(Math.floor(Date.now()/1000)),tampered=false}={})=>{
      const body=JSON.stringify(e),sig='sha256='+createHmac('sha256',key).update(destination+'\n'+stamp+'\n'+e.id+'\n').update(body).digest('hex');
      return fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':e.id,'X-Vita-Timestamp':stamp,'X-Vita-Signature':tampered?'sha256='+'0'.repeat(64):sig},body});
    };
    assert.equal((await send(event,{tampered:true})).status,401);
    assert.equal((await send(event,{stamp:'1'})).status,401);
    assert.equal((await send({...event,tenantId:'other'})).status,403);
    assert.equal((await send({...event,type:'billing.charge.created'})).status,403);
    assert.equal((await send(event)).status,200);
    assert.equal(box.receipts().length,1);
    await box.close();box=null;url=await open();
    assert.equal((await send(event)).status,200);
    assert.equal((await send({...event,payload:{...event.payload,quantity:99}})).status,409);
    assert.equal(box.receipts().length,1);
    assert.equal(db.settle(token,job,true),'delivered');
  }finally{if(box)await box.close();db.close();rmSync(dir,{recursive:true,force:true});}
});
test('invalid receipts and non-loopback destinations never acknowledge an event',async()=>{
  let now=Date.now();
  const db=openPilot(':memory:',{clock:()=>now});
  const fake=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks),e=JSON.parse(body);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({eventId:e.id,destination:'wms',tenantId:e.tenantId,siteId:e.siteId,sha256:createHash('sha256').update(body).digest('hex')}));
  });
  try {
    db.createUser({login:'manager',password,...scope,role:'manager'});
    const token=db.login('manager',password);order(db,token);
    assert.equal((await relayOnce(db,token,{wms:{url:'https://example.com/v1/receive',secret:secret()}},{clock:()=>now})).status,'pending');
    now+=2000;
    const url=await listen(fake);
    assert.equal((await relayOnce(db,token,{wms:{url,secret:secret()}},{clock:()=>now})).status,'pending');
    assert.equal(db.deliveryStatus(token)[0].attempts,2);
  }finally{if(fake.listening)await new Promise(r=>fake.close(r));db.close();}
});

test('lost ACK is retried using the same durable event and receiver receipt',async()=>{
  let now=Date.now();
  const db=openPilot(':memory:',{clock:()=>now}), key=secret();
  const box=makeInbox({filename:':memory:',...scope,destination:'wms',secret:key,clock:()=>now});
  try {
    db.createUser({login:'manager',password,...scope,role:'manager'});
    const token=db.login('manager',password);order(db,token);
    const job=db.claim(token), body=JSON.stringify(job.event), stamp=String(Math.floor(now/1000));
    const url=await listen(box.server);
    const sig='sha256='+createHmac('sha256',key).update('wms\n'+stamp+'\n'+job.event.id+'\n').update(body).digest('hex');
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':job.event.id,'X-Vita-Timestamp':stamp,'X-Vita-Signature':sig},body});
    assert.equal(r.status,200);await r.text();
    // Simulate process failure after inbox commit but before outbox settle.
    now+=31000;
    assert.equal((await relayOnce(db,token,{wms:{url,secret:key}},{clock:()=>now})).status,'delivered');
    assert.equal(box.receipts().length,1);
    assert.equal(db.deliveryStatus(token)[0].attempts,2);
    assert.throws(()=>db.settle(token,job,true),/LEASE_LOST/);
  }finally{await box.close();db.close();}
});
