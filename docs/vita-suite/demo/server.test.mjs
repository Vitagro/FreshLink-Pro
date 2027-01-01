import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeServer} from './server.mjs';
test('local demo HTTP: UI, seeded scope, command token, origin and host validation',async()=>{
 const server=makeServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const home=await fetch(base);assert.equal(home.status,200);assert.match(await home.text(),/Vita Supply Chain Suite/);
  const {token,state}=await (await fetch(base+'/api/state')).json();assert.equal(state.metrics.onHand,205);
  const payload={action:'order',input:{customer:'Test',sku:'POMME-01',quantity:3},key:'test'};
  const command=(headers)=>fetch(base+'/api/command',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(payload)});
  assert.equal((await command({Origin:base})).status,403);
  assert.equal((await command({'X-Demo-Token':token,Origin:'http://other'})).status,403);
  const result=await command({'X-Demo-Token':token,Origin:base});assert.equal(result.status,200);assert.equal((await result.json()).state.orders.length,1);
  assert.equal((await fetch(base+'/missing')).status,404);
 }finally{await new Promise(r=>server.close(r));}
});
