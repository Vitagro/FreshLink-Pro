import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openPilot} from './store.mjs';
import {makePilotServer} from './server.mjs';
test('HTTP pilot: login, session cookie, origin, role session and logout',async()=>{
 const db=openPilot(':memory:');db.createUser({login:'manager',password:'synthetic-long-password',tenantId:'t',siteId:'s',role:'manager'});
 const s=makePilotServer(db);await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;
 try{
  assert.equal((await fetch(base+'/api/state')).status,401);
  assert.match(await (await fetch(base)).text(),/Connexion/);
  const login=await fetch(base+'/login',{method:'POST',redirect:'manual',headers:{Origin:base,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({login:'manager',password:'synthetic-long-password'})});assert.equal(login.status,303);
  const cookie=login.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
  const c=cookie.split(';')[0],headers={Cookie:c};assert.match(await(await fetch(base,{headers})).text(),/Déconnexion/);
  const state=await(await fetch(base+'/api/state',{headers})).json();assert.equal(state.principal.tenantId,'t');
  const content={action:'receive',input:{sku:'A',lot:'B',location:'C',quantity:10},key:'1'};
  const cmd=(origin,token)=>fetch(base+'/api/command',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json','X-Demo-Token':token},body:JSON.stringify(content)});
  assert.equal((await cmd('http://evil',state.token)).status,403);assert.equal((await cmd(base,'bad')).status,403);assert.equal((await cmd(base,state.token)).status,200);
  assert.equal((await(await fetch(base+'/api/state',{headers})).json()).state.metrics.onHand,10);
  await fetch(base+'/logout',{method:'POST',redirect:'manual',headers:{...headers,Origin:base}});assert.equal((await fetch(base+'/api/state',{headers})).status,401);
 }finally{await new Promise(r=>s.close(r));db.close();}
});
