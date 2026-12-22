import { randomUUID } from 'node:crypto';
const allowed = new Set(['erp.order.released','wms.shipment.confirmed','wes.mission.scheduled','wcs.job.simulated','tms.delivery.confirmed','billing.charge.created']);
const required = ['tenantId','siteId','aggregateId','correlationId'];
export function createEvent(input, trustedScope) {
  if (!trustedScope || !required.every(k => typeof input[k] === 'string' && input[k].trim().length > 0 && input[k].length <= 128)) throw new Error('INVALID_EVENT');
  if (input.tenantId !== trustedScope.tenantId || input.siteId !== trustedScope.siteId) throw new Error('SCOPE_MISMATCH');
  if (!allowed.has(input.type) || !Number.isSafeInteger(input.sequence) || input.sequence < 1) throw new Error('INVALID_EVENT');
  if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) throw new Error('INVALID_PAYLOAD');
  const payload = JSON.stringify(input.payload);
  if (Buffer.byteLength(payload) > 65536) throw new Error('PAYLOAD_TOO_LARGE');
  return {id:randomUUID(),version:1,type:input.type,tenantId:input.tenantId,siteId:input.siteId,aggregateId:input.aggregateId,correlationId:input.correlationId,sequence:input.sequence,occurredAt:new Date().toISOString(),payload:JSON.parse(payload)};
}
export function deduplicationKey(event, consumer) {
  if (typeof consumer !== 'string' || !consumer.trim()) throw new Error('INVALID_CONSUMER');
  return JSON.stringify([event.tenantId,event.siteId,consumer,event.id]);
}
// Prototype only. Scope must come from authenticated server context.
// Persist event ID and outbox in the same transaction as domain mutation.
// Consumer inbox and side effects must commit atomically; no in-memory deduplication.
