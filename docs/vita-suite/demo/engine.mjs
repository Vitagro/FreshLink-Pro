import {randomUUID} from 'node:crypto';
import {reserve} from '../prototypes/wms-reservation.mjs';
import {dispatch} from '../prototypes/wes-dispatch.mjs';
import {simulateMission} from '../prototypes/wcs-simulator.mjs';
import {createEvent} from '../prototypes/integration-envelope.mjs';

const fail = (code) => { throw new Error(code); };
const id = v => typeof v === 'string' && v.trim() && v.length <= 80;
const qty = v => Number.isSafeInteger(v) && v > 0 && v <= 10000;
const roles = {manager:['receive','order','release','schedule','simulate','ship','deliver','bill'],operator:['receive','schedule','simulate','ship'],sales:['order','release'],transport:['deliver'],finance:['bill'],viewer:[]};
const copy = structuredClone;
export function createDemo(scope, clock=Date.now, persistence={}) {
  if(!scope || !id(scope.tenantId) || !id(scope.siteId)) fail('INVALID_SCOPE');
  const trusted = Object.freeze({tenantId:scope.tenantId,siteId:scope.siteId});
  let state = persistence.initial ? copy(persistence.initial) : {stock:[],orders:[],missions:[],events:[],ledger:[],deliveries:[],charges:[],audit:[],requests:[]};
  const within = p => p && p.tenantId===trusted.tenantId && p.siteId===trusted.siteId && Object.hasOwn(roles,p.role);
  const auth = (p,action) => {if(!within(p)) fail('FORBIDDEN'); if(action&&!roles[p.role].includes(action)) fail('FORBIDDEN');};
  function execute(p,action,input,key) {
    auth(p,action);
    if(!id(key)||!input||typeof input!=='object'||Array.isArray(input)) fail('INVALID_REQUEST');
    const signature=JSON.stringify([p.userId??null,p.role,action,input]);
    const existing=state.requests.find(x=>x.key===key);
    if(existing){if(existing.signature!==signature) fail('IDEMPOTENCY_CONFLICT'); return copy(existing.result);}
    const s=copy(state), now=clock();
    const order=()=>s.orders.find(o=>o.id===input.orderId)||fail('ORDER_NOT_FOUND');
    const status=(o,v)=>{if(o.status!==v)fail('INVALID_TRANSITION');};
    const event=(o,type,payload)=>s.events.push(createEvent({...trusted,aggregateId:o.id,correlationId:o.id,sequence:s.events.filter(e=>e.aggregateId===o.id).length+1,type,payload},trusted));
    let result;
    if(action==='receive'){
      if(!id(input.sku)||!id(input.lot)||!id(input.location)||!qty(input.quantity))fail('INVALID_RECEIPT');
      if(input.expiry && (!/^\d{4}-\d{2}-\d{2}$/.test(input.expiry)||!Number.isFinite(Date.parse(input.expiry))))fail('INVALID_EXPIRY');
      const row={...trusted,id:randomUUID(),sku:input.sku,lot:input.lot,location:input.location,expiry:input.expiry||null,onHand:input.quantity,reserved:0,status:'available'};
      s.stock.push(row);s.ledger.push({type:'receive',stockId:row.id,quantity:row.onHand,at:now});result=row;
    } else if(action==='order'){
      if(!id(input.customer)||!id(input.sku)||!qty(input.quantity))fail('INVALID_ORDER');
      const o={...trusted,id:randomUUID(),customer:input.customer,sku:input.sku,quantity:input.quantity,status:'draft',createdAt:now,allocations:[]};s.orders.push(o);result=o;
    } else if(action==='release'){
      const o=order();status(o,'draft');
      const today=new Date(now).toISOString().slice(0,10);
      const eligible=s.stock.filter(r=>!r.expiry||r.expiry>=today);
      o.allocations=reserve(eligible,{...trusted,sku:o.sku,quantity:o.quantity});
      for(const a of o.allocations){
        s.stock.find(r=>r.id===a.id).reserved+=a.quantity;
        s.missions.push({...trusted,id:randomUUID(),orderId:o.id,stockId:a.id,units:a.quantity,status:'ready',priority:1,createdAt:now});
      }
      o.status='reserved';event(o,'erp.order.released',{sku:o.sku,quantity:o.quantity});result=o;
    } else if(action==='schedule'){
      if(!qty(input.capacity)||input.capacity>100)fail('INVALID_CAPACITY');
      const scheduled=dispatch(s.missions,trusted,input.capacity);
      for(const a of scheduled){const m=s.missions.find(r=>r.id===a.missionId);m.status='scheduled';const o=s.orders.find(r=>r.id===m.orderId);event(o,'wes.mission.scheduled',{missionId:m.id});}
      result=scheduled;
    } else if(action==='simulate'){
      const m=s.missions.find(r=>r.id===input.missionId)||fail('MISSION_NOT_FOUND');status(m,'scheduled');
      const response=simulateMission({...m,mode:'simulation',operation:'pick'},trusted);m.status='simulated';m.hardwareCommandSent=false;
      const o=s.orders.find(r=>r.id===m.orderId);event(o,'wcs.job.simulated',response);result=response;
    } else if(action==='ship'){
      const o=order();status(o,'reserved');
      // Manual warehouse path is independent of WES/WCS. Explicit acknowledgement is required.
      const missions=s.missions.filter(m=>m.orderId===o.id);
      if(!missions.every(m=>m.status==='simulated')&&input.manualConfirmed!==true)fail('PICKING_NOT_CONFIRMED');
      for(const a of o.allocations){const r=s.stock.find(x=>x.id===a.id);if(!r||r.reserved<a.quantity||r.onHand<a.quantity)fail('STOCK_CONFLICT');r.reserved-=a.quantity;r.onHand-=a.quantity;s.ledger.push({type:'ship',stockId:r.id,orderId:o.id,quantity:-a.quantity,at:now});}
      for(const m of missions)m.status='closed';
      o.status='shipped';event(o,'wms.shipment.confirmed',{quantity:o.quantity,manual:input.manualConfirmed===true});result=o;
    } else if(action==='deliver'){
      const o=order();status(o,'shipped');o.status='delivered';
      const d={orderId:o.id,at:now,reference:randomUUID(),source:'demo-transport'};s.deliveries.push(d);event(o,'tms.delivery.confirmed',d);result=d;
    } else if(action==='bill'){
      const o=order();status(o,'delivered');
      // Demonstration rate only: 250 centimes MAD/unit, not a real contract or invoice.
      const c={orderId:o.id,quantity:o.quantity,rateMinor:250,totalMinor:o.quantity*250,currency:'MAD',status:'simulation'};s.charges.push(c);o.status='billed';event(o,'billing.charge.created',c);result=c;
    } else fail('UNKNOWN_ACTION');
    s.audit.push({action,role:p.role,userId:p.userId??null,at:now,key});
    s.requests.push({key,signature,result:copy(result)});
    if(persistence.commit) persistence.commit(copy(s));
    state=s;return copy(result);
  }
  function view(p){auth(p);const {requests,...visible}=copy(state);return {...visible,metrics:{onHand:state.stock.reduce((a,r)=>a+r.onHand,0),reserved:state.stock.reduce((a,r)=>a+r.reserved,0),openOrders:state.orders.filter(o=>!['delivered','billed'].includes(o.status)).length,simulatedChargesMinor:state.charges.reduce((a,c)=>a+c.totalMinor,0)}};}
  return {execute,view};
}
