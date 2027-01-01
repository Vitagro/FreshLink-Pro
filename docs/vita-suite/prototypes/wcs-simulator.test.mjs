import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateMission} from './wcs-simulator.mjs';
const scope={tenantId:'a',siteId:'s'};
const mission={...scope,id:'m1',mode:'simulation',operation:'pick',units:3};
test('simulation returns estimate without hardware command',()=>assert.deepEqual(simulateMission(mission,scope),{...scope,missionId:'m1',status:'simulated',units:3,estimatedSeconds:15,hardwareCommandSent:false}));
test('rejects live mode and unknown operations',()=>{for(const change of [{mode:'live'},{operation:'machine-command'}]) assert.throws(()=>simulateMission({...mission,...change},scope),/SIMULATION_ONLY/);});
test('rejects cross-tenant and cross-site missions',()=>{for(const change of [{tenantId:'b'},{siteId:'other'}]) assert.throws(()=>simulateMission({...mission,...change},scope),/SCOPE_MISMATCH/);});
test('rejects invalid units',()=>{for(const units of [0,-1,1.5,10001]) assert.throws(()=>simulateMission({...mission,units},scope),/INVALID_UNITS/);});
