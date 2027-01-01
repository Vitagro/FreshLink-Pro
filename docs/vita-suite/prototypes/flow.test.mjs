import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEvent} from './integration-envelope.mjs';
import {reserve} from './wms-reservation.mjs';
import {dispatch} from './wes-dispatch.mjs';
import {simulateMission} from './wcs-simulator.mjs';
test('synthetic order release through reservation, dispatch and simulation',()=>{
 const scope={tenantId:'demo',siteId:'warehouse'};
 const event=createEvent({...scope,aggregateId:'order-1',correlationId:'flow-1',sequence:1,type:'erp.order.released',payload:{sku:'A',quantity:3}},scope);
 const allocations=reserve([{...scope,id:'lot-1',sku:'A',status:'available',onHand:5,reserved:0}],{...scope,...event.payload});
 const missions=allocations.map(a=>({...scope,id:a.id,status:'ready',priority:1,createdAt:0,units:a.quantity}));
 const scheduled=dispatch(missions,scope,1);
 const result=simulateMission({...scope,id:scheduled[0].missionId,mode:'simulation',operation:'pick',units:missions[0].units},scope);
 assert.equal(result.units,3);assert.equal(result.hardwareCommandSent,false);
 const completed=createEvent({...scope,aggregateId:result.missionId,correlationId:event.correlationId,sequence:2,type:'wcs.job.simulated',payload:result},scope);
 assert.equal(completed.correlationId,event.correlationId);
});
