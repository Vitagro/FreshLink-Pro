import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scryptSync,timingSafeEqual,createHash,randomUUID} from 'node:crypto';
import {createDemo} from '../demo/engine.mjs';

const valid = v => typeof v==='string' && v.trim()===v && v.length>0 && v.length<=80;
const roles = new Set(['manager','operator','sales','transport','finance','viewer']);
const hash = s => createHash('sha256').update(s).digest('hex');
const fail = code => {throw Error(code);};
const scrypt = (pw,salt) => scryptSync(pw,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
export function openPilot(filename,{clock=Date.now}={}){
 const db=new DatabaseSync(filename);
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS membership(user_id TEXT PRIMARY KEY, tenant TEXT NOT NULL, site TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('manager','operator','sales','transport','finance','viewer')), login TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS session(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES membership(user_id) ON DELETE CASCADE, expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS site_state(tenant TEXT NOT NULL,site TEXT NOT NULL,version INTEGER NOT NULL,state TEXT NOT NULL CHECK(json_valid(state)),PRIMARY KEY(tenant,site));
 CREATE TABLE IF NOT EXISTS outbox(tenant TEXT NOT NULL,site TEXT NOT NULL,event_id TEXT NOT NULL,event TEXT NOT NULL CHECK(json_valid(event)),PRIMARY KEY(tenant,site,event_id));
 CREATE TABLE IF NOT EXISTS delivery(tenant TEXT NOT NULL,site TEXT NOT NULL,event_id TEXT NOT NULL, destination TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','leased','delivered','dead')), attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, lease_id TEXT, lease_until INTEGER, last_error TEXT, PRIMARY KEY(tenant,site,event_id,destination),FOREIGN KEY(tenant,site,event_id) REFERENCES outbox(tenant,site,event_id));
 CREATE TABLE IF NOT EXISTS login_limit(login TEXT PRIMARY KEY,count INTEGER NOT NULL,until_ms INTEGER NOT NULL);`);
 const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 function createUser({login,password,tenantId,siteId,role}){
  if(!valid(login)||!valid(tenantId)||!valid(siteId)||!roles.has(role)||typeof password!=='string'||password.length<16||password.length>256)fail('INVALID_USER');
  const salt=randomBytes(32),digest=scrypt(password,salt),userId=randomUUID();
  db.prepare('INSERT INTO membership(user_id,tenant,site,role,login,salt,password_hash) VALUES(?,?,?,?,?,?,?)').run(userId,tenantId,siteId,role,login.toLowerCase(),salt.toString('hex'),digest.toString('hex'));return userId;
 }
 function login(name,password){
  if(!valid(name)||typeof password!=='string'||password.length>256)fail('INVALID_CREDENTIALS');
  const loginName=name.toLowerCase(),now=clock();
  // Count attempts durably for both a username and a shared local-server bucket.
  transaction(()=>{for(const key of ['account:'+loginName,'global:']){
   const row=db.prepare('SELECT count,until_ms FROM login_limit WHERE login=?').get(key);
   const active=row&&row.until_ms>now;
   if(active&&row.count>=(key==='global:'?30:5))fail('TRY_LATER');
   db.prepare('INSERT INTO login_limit VALUES(?,?,?) ON CONFLICT(login) DO UPDATE SET count=excluded.count,until_ms=excluded.until_ms').run(key,active?row.count+1:1,active?row.until_ms:now+60000);
  }});
  const user=db.prepare('SELECT * FROM membership WHERE login=? AND disabled=0').get(loginName);
  const salt=user?Buffer.from(user.salt,'hex'):Buffer.alloc(32);
  const digest=scrypt(password,salt),expected=user?Buffer.from(user.password_hash,'hex'):Buffer.alloc(64);
  if(!timingSafeEqual(digest,expected)||!user)fail('INVALID_CREDENTIALS');
  const token=randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO session VALUES(?,?,?)').run(hash(token),user.user_id,now+8*60*60*1000);
  db.prepare('DELETE FROM login_limit WHERE login=?').run('account:'+loginName);
  return token;
 }
 function session(token){
  if(typeof token!=='string'||token.length!==43)fail('UNAUTHENTICATED');
  const p=db.prepare('SELECT m.user_id,m.tenant,m.site,m.role FROM session s JOIN membership m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires>? AND m.disabled=0').get(hash(token),clock());
  if(!p)fail('UNAUTHENTICATED');
  return {userId:p.user_id,tenantId:p.tenant,siteId:p.site,role:p.role};
 }
 function logout(token){if(typeof token==='string')db.prepare('DELETE FROM session WHERE token_hash=?').run(hash(token));}
 function revokeUser(userId){transaction(()=>{db.prepare('UPDATE membership SET disabled=1 WHERE user_id=?').run(userId);db.prepare('DELETE FROM session WHERE user_id=?').run(userId);});}
 function engine(p,write){
  const row=db.prepare('SELECT state FROM site_state WHERE tenant=? AND site=?').get(p.tenantId,p.siteId);
  return createDemo(p,clock,{initial:row?JSON.parse(row.state):undefined,commit:write?s=>{
   db.prepare('INSERT INTO site_state VALUES(?,?,1,?) ON CONFLICT(tenant,site) DO UPDATE SET version=version+1,state=excluded.state').run(p.tenantId,p.siteId,JSON.stringify(s));
   const insert=db.prepare('INSERT OR IGNORE INTO outbox VALUES(?,?,?,?)');
   for(const event of s.events)insert.run(p.tenantId,p.siteId,event.id,JSON.stringify(event));
  }:undefined});
 }
 function execute(token,action,input,key){return transaction(()=>{const p=session(token);return engine(p,true).execute(p,action,input,key);});}
 function view(token){return transaction(()=>{const p=session(token);return engine(p,false).view(p);});}
 const destinations={'erp.order.released':['wms'],'wes.mission.scheduled':['wcs'],'wcs.job.simulated':['wes'],'wms.shipment.confirmed':['erp','tms'],'tms.delivery.confirmed':['erp','billing'],'billing.charge.created':['erp']};
 function enqueue(p){const rows=db.prepare('SELECT event_id,event FROM outbox WHERE tenant=? AND site=?').all(p.tenantId,p.siteId);const insert=db.prepare("INSERT OR IGNORE INTO delivery(tenant,site,event_id,destination,status) VALUES(?,?,?,?,'pending')");for(const r of rows)for(const d of destinations[JSON.parse(r.event).type]||[])insert.run(p.tenantId,p.siteId,r.event_id,d);}
 function manager(token){const p=session(token);if(p.role!=='manager')fail('FORBIDDEN');return p;}
 function claim(token){return transaction(()=>{const p=manager(token),now=clock();enqueue(p);
  db.prepare("UPDATE delivery SET status='dead',lease_id=NULL,lease_until=NULL,last_error='LEASE_EXPIRED' WHERE tenant=? AND site=? AND status='leased' AND lease_until<=? AND attempts>=5").run(p.tenantId,p.siteId,now);
  const r=db.prepare("SELECT d.event_id,d.destination,d.attempts,o.event FROM delivery d JOIN outbox o USING(tenant,site,event_id) WHERE d.tenant=? AND d.site=? AND d.attempts<5 AND ((d.status='pending' AND d.next_at<=?) OR (d.status='leased' AND d.lease_until<=?)) ORDER BY o.rowid,d.destination LIMIT 1").get(p.tenantId,p.siteId,now,now);
  if(!r)return null;const leaseId=randomUUID();
  db.prepare("UPDATE delivery SET status='leased',attempts=attempts+1,lease_id=?,lease_until=? WHERE tenant=? AND site=? AND event_id=? AND destination=?").run(leaseId,now+30000,p.tenantId,p.siteId,r.event_id,r.destination);
  return {event:JSON.parse(r.event),destination:r.destination,attempt:r.attempts+1,leaseId};
 });}
 function settle(token,job,accepted){return transaction(()=>{const p=manager(token),now=clock();const r=db.prepare("SELECT attempts FROM delivery WHERE tenant=? AND site=? AND event_id=? AND destination=? AND status='leased' AND lease_id=? AND lease_until>?").get(p.tenantId,p.siteId,job.event.id,job.destination,job.leaseId,now);if(!r)fail('LEASE_LOST');
  const status=accepted===true?'delivered':r.attempts>=5?'dead':'pending';
  db.prepare("UPDATE delivery SET status=?,next_at=?,lease_id=NULL,lease_until=NULL,last_error=? WHERE tenant=? AND site=? AND event_id=? AND destination=?").run(status,accepted===true?0:now+Math.min(60000,1000*2**r.attempts),accepted===true?null:'DELIVERY_FAILED',p.tenantId,p.siteId,job.event.id,job.destination);return status;
 });}
 function deliveryStatus(token){return transaction(()=>{const p=manager(token);enqueue(p);return db.prepare("SELECT event_id,destination,status,attempts,next_at,last_error FROM delivery WHERE tenant=? AND site=? ORDER BY event_id,destination").all(p.tenantId,p.siteId);});}
 function events(token){return transaction(()=>{const p=session(token);if(p.role!=='manager')fail('FORBIDDEN');return db.prepare('SELECT event FROM outbox WHERE tenant=? AND site=? ORDER BY rowid').all(p.tenantId,p.siteId).map(x=>JSON.parse(x.event));});}
 return {createUser,login,session,logout,revokeUser,execute,view,events,claim,settle,deliveryStatus,close:()=>db.close()};
}
