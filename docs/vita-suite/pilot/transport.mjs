import {createServer} from 'node:http';
import {createHmac, createHash, timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

// Synthetic integration transport. No public network, hardware or business-system calls.
const routes = Object.freeze({
  'erp.order.released': ['wms'],
  'wes.mission.scheduled': ['wcs'],
  'wcs.job.simulated': ['wes'],
  'wms.shipment.confirmed': ['erp','tms'],
  'tms.delivery.confirmed': ['erp','billing'],
  'billing.charge.created': ['erp'],
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const label = x => typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
const goodSecret = x => typeof x === 'string' && x.length >= 32;
const digest = body => createHash('sha256').update(body).digest('hex');
const signature = (secret, destination, stamp, key, body) =>
  'sha256=' + createHmac('sha256',secret).update(destination+'\n'+stamp+'\n'+key+'\n').update(body).digest('hex');
const equal = (a,b) => typeof a === 'string' && /^sha256=[0-9a-f]{64}$/.test(a) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const validate = (e, scope, destination) => e && e.version === 1 && uuid.test(e.id) &&
  e.tenantId === scope.tenantId && e.siteId === scope.siteId &&
  label(e.aggregateId) && label(e.correlationId) && Number.isSafeInteger(e.sequence) && e.sequence > 0 &&
  typeof e.occurredAt === 'string' && Number.isFinite(Date.parse(e.occurredAt)) &&
  Object.hasOwn(routes,e.type) && routes[e.type].includes(destination) &&
  e.payload && typeof e.payload === 'object' && !Array.isArray(e.payload);
const endpoint = config => {
  if(!config || !goodSecret(config.secret)) throw Error('INVALID_DESTINATION_CONFIG');
  const u = new URL(config.url);
  if(u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || !u.port ||
     u.pathname !== '/v1/receive' || u.search || u.hash || u.username || u.password)
    throw Error('LOOPBACK_ONLY');
  return u.href;
};
async function boundedBody(stream, max) {
  const chunks=[]; let total=0;
  for await(const part of stream ?? []) {
    const b=Buffer.from(part); total+=b.length;
    if(total>max) throw Error('BODY_TOO_LARGE');
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}

// Claim once; acknowledge only after the correct destination returns a matching
// persisted receipt. If the receipt is lost, the next delivery repeats safely.
export async function relayOnce(store, token, destinations, {clock=Date.now, timeoutMs=5000}={}) {
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>10000) throw Error('INVALID_TIMEOUT');
  const scope=store.session(token);
  const job=store.claim(token);
  if(!job) return null;
  let accepted=false;
  try {
    const c=Object.hasOwn(destinations,job.destination)?destinations[job.destination]:null;
    const url=endpoint(c);
    if(!validate(job.event,scope,job.destination)) throw Error('INVALID_EVENT');
    const body=Buffer.from(JSON.stringify(job.event));
    const stamp=String(Math.floor(clock()/1000));
    const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
      headers:{'Content-Type':'application/json','Idempotency-Key':job.event.id,'X-Vita-Timestamp':stamp,
        'X-Vita-Signature':signature(c.secret,job.destination,stamp,job.event.id,body)},body});
    const receiptBody=await boundedBody(response.body,4096);
    const receipt=JSON.parse(receiptBody.toString('utf8'));
    accepted=response.status===200 && equal(response.headers.get('x-vita-receipt-signature'),signature(c.secret,'receipt:'+job.destination,stamp,job.event.id,receiptBody)) && receipt.eventId===job.event.id && receipt.destination===job.destination &&
      receipt.tenantId===scope.tenantId && receipt.siteId===scope.siteId && receipt.sha256===digest(body);
  } catch { /* Never record remote delivery without a matching receipt. */ }
  return {eventId:job.event.id,destination:job.destination,status:store.settle(token,job,accepted),attempt:job.attempt};
}

// Receiver is an isolated inbox, not a Cargo Express/Billing/WCS adapter.
// Only configured scope and destination are accepted; duplicate IDs with differing
// content are rejected. Persist before responding so retry after process restart is safe.
export function makeInbox({filename,tenantId,siteId,destination,secret,clock=Date.now}) {
  if(!label(tenantId)||!label(siteId)||!Object.values(routes).flat().includes(destination)||!goodSecret(secret))
    throw Error('INVALID_INBOX_CONFIG');
  const scope={tenantId,siteId};
  const db=new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS inbox(tenant TEXT NOT NULL,site TEXT NOT NULL,destination TEXT NOT NULL,
      event_id TEXT NOT NULL,sha256 TEXT NOT NULL,body TEXT NOT NULL,received_at INTEGER NOT NULL,
      PRIMARY KEY(tenant,site,destination,event_id));`);
  const server=createServer(async(req,res)=>{
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    try {
      if(!/^127\.0\.0\.1:\d+$/.test(req.headers.host||'')||req.method!=='POST'||req.url!=='/v1/receive')
        return send(404,{error:'NOT_FOUND'});
      if(req.headers['content-type']!=='application/json') return send(415,{error:'INVALID_CONTENT_TYPE'});
      const key=req.headers['idempotency-key'],stamp=req.headers['x-vita-timestamp'];
      if(typeof key!=='string'||!uuid.test(key)||typeof stamp!=='string'||!/^\d{1,12}$/.test(stamp)||
         Math.abs(clock()-Number(stamp)*1000)>300000) return send(401,{error:'INVALID_TIMESTAMP_OR_KEY'});
      const raw=await boundedBody(req,70000);
      if(!equal(req.headers['x-vita-signature'],signature(secret,destination,stamp,key,raw)))
        return send(401,{error:'INVALID_SIGNATURE'});
      const e=JSON.parse(raw.toString('utf8'));
      if(e.id!==key||!validate(e,scope,destination)) return send(403,{error:'INVALID_EVENT_SCOPE_OR_TYPE'});
      const sha256=digest(raw);
      db.exec('BEGIN IMMEDIATE');
      let conflict=false;
      try {
        const existing=db.prepare('SELECT sha256 FROM inbox WHERE tenant=? AND site=? AND destination=? AND event_id=?').get(tenantId,siteId,destination,key);
        if(existing) conflict=existing.sha256!==sha256;
        else db.prepare('INSERT INTO inbox VALUES(?,?,?,?,?,?,?)').run(tenantId,siteId,destination,key,sha256,raw.toString('utf8'),clock());
        db.exec('COMMIT');
      } catch(e) { db.exec('ROLLBACK'); throw e; }
      if(conflict) return send(409,{error:'IDEMPOTENCY_CONFLICT'});
      const receipt=JSON.stringify({eventId:key,destination,tenantId,siteId,sha256});
      res.setHeader('X-Vita-Receipt-Signature',signature(secret,'receipt:'+destination,stamp,key,Buffer.from(receipt)));
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(receipt);
    } catch { return send(400,{error:'INVALID_REQUEST'}); }
  });
  server.requestTimeout=10000;
  server.headersTimeout=5000;
  return {server,receipts:()=>db.prepare('SELECT event_id,sha256,received_at FROM inbox WHERE tenant=? AND site=? AND destination=? ORDER BY rowid').all(tenantId,siteId,destination),close:async()=>{
    if(server.listening) await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
    db.close();
  }};
}
