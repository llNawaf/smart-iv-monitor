/**
 * Client for the local Python backend (see backend/ivmon/app.py).
 * Requests go to /api, which Vite proxies to http://127.0.0.1:8000.
 * Nothing here ever makes up data: a failed request is reported as a failure.
 */
const BASE = import.meta.env.VITE_API_BASE ?? '/api';

async function request(path, { method = 'GET', body, timeoutMs = 4000 } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty or non-JSON body */ }
  if (!res.ok) {
    const err = new Error(json?.detail ?? `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

export const api = {
  state: () => request('/state'),
  history: (bedId, since) => request(`/beds/${bedId}/history${since ? `?since=${since}` : ''}`),
  events: () => request('/events?limit=300'),
  devices: () => request('/devices'),
  calibration: (bedId, action) => request(`/beds/${bedId}/calibration`, { method: 'POST', body: { action } }),
  updateBed1: (patch) => request('/beds/1/settings', { method: 'PATCH', body: patch }),
  resetSession: () => request('/beds/1/session/reset', { method: 'POST', body: {}, timeoutMs: 8000 }),
  reconnect: (force = false) => request('/devices/reconnect', { method: 'POST', body: { force }, timeoutMs: 25000 }),
  simulate: (bedId, body) => request(`/beds/${bedId}/simulation`, { method: 'POST', body }),
};

/** Backend bed number (1) <-> route id ('01'). */
export const routeId = (n) => String(n).padStart(2, '0');
export const bedNumber = (id) => Number(id);

/** One chart/table row from a bed snapshot (same shape as the backend history). */
export function historyRow(bed) {
  return {
    t: Date.parse(bed.timestamp),
    weightG: bed.weightDataFresh ? bed.weightGrams : null,
    volumeMl: bed.remainingFluidMl,
    percent: bed.remainingPercentage,
    dripRate: bed.dripRate,
    totalDrops: bed.dripDataFresh ? bed.totalDrops : null,
    flowStatus: bed.flowStatus,
    primaryStatus: bed.primaryStatus,
  };
}
