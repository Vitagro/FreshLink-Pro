// Pure simulator: no network, hardware drivers, or machine commands.
export function simulateMission(mission, scope) {
  if (!mission || !scope || !['tenantId','siteId','id'].every(k => typeof mission[k] === 'string' && mission[k].trim())) throw new Error('INVALID_MISSION');
  if (mission.tenantId !== scope.tenantId || mission.siteId !== scope.siteId) throw new Error('SCOPE_MISMATCH');
  if (mission.mode !== 'simulation' || !['pick','move','sort'].includes(mission.operation)) throw new Error('SIMULATION_ONLY');
  if (!Number.isSafeInteger(mission.units) || mission.units < 1 || mission.units > 10000) throw new Error('INVALID_UNITS');
  return {tenantId:scope.tenantId,siteId:scope.siteId,missionId:mission.id,status:'simulated',units:mission.units,estimatedSeconds:mission.units * 5,hardwareCommandSent:false};
}
