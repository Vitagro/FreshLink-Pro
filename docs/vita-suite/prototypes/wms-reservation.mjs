// Pure domain prototype. Authentication, persistence and concurrency are adapter responsibilities.
export function reserve(stock, request) {
  const { tenantId, siteId, sku, quantity } = request;
  if (![tenantId, siteId, sku].every(v => typeof v === 'string' && v.length > 0) || !Number.isSafeInteger(quantity) || quantity <= 0) throw new Error('INVALID_REQUEST');
  const candidates = stock.filter(r => r.tenantId === tenantId && r.siteId === siteId && r.sku === sku && r.status === 'available');
  for (const r of candidates) {
    if (!Number.isSafeInteger(r.onHand) || !Number.isSafeInteger(r.reserved) || r.reserved < 0 || r.onHand < r.reserved) throw new Error('INVALID_STOCK');
  }
  const sorted = [...candidates].sort((a,b) => (a.expiry ?? '9999-12-31').localeCompare(b.expiry ?? '9999-12-31') || a.id.localeCompare(b.id));
  let remaining = quantity;
  const allocations = [];
  for (const r of sorted) {
    const amount = Math.min(remaining, r.onHand - r.reserved);
    if (amount > 0) allocations.push({id:r.id, quantity:amount});
    remaining -= amount;
    if (!remaining) break;
  }
  if (remaining) throw new Error('INSUFFICIENT_STOCK');
  return allocations;
}
