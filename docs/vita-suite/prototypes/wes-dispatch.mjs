// Pure scheduling prototype; persistence and atomic claims belong to the adapter.
export function dispatch(missions, scope, capacity) {
  if (!scope || !['tenantId','siteId'].every(k=>typeof scope[k]==='string' && scope[k].trim()) || !Number.isSafeInteger(capacity) || capacity<0) throw new Error('INVALID_SCOPE_OR_CAPACITY');
  const eligible=missions.filter(m=>m.tenantId===scope.tenantId && m.siteId===scope.siteId && m.status==='ready');
  const ids=new Set();
  for(const m of eligible){
    if(typeof m.id!=='string' || !m.id.trim() || ids.has(m.id) || !Number.isSafeInteger(m.priority) || !Number.isSafeInteger(m.createdAt) || m.createdAt<0) throw new Error('INVALID_MISSION');
    ids.add(m.id);
  }
  return eligible.sort((a,b)=>b.priority-a.priority || a.createdAt-b.createdAt || a.id.localeCompare(b.id)).slice(0,capacity).map(m=>({tenantId:scope.tenantId,siteId:scope.siteId,missionId:m.id,status:'scheduled'}));
}
