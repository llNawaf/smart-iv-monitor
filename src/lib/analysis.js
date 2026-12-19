import { ETA_MIN_SAMPLES, ETA_WINDOW_MS } from '../config';

/** Consecutive valid samples, cut at any gap, discontinuity (bag change) or invalid reading. */
function trendWindow(history) {
  const end = history[history.length - 1];
  const out = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const r = history[i];
    if (r.volumeMl == null || end.t - r.t > ETA_WINDOW_MS) break;
    const prev = out[out.length - 1];
    if (prev && (Math.abs(prev.volumeMl - r.volumeMl) > 5 || prev.t - r.t > 5000)) break;
    out.push(r);
  }
  return out;
}

/**
 * Estimated time remaining from the weight trend (least-squares slope). Display only:
 * it never affects alerts. Shown only while flow is active and enough consecutive
 * valid volume samples exist.
 */
export function computeEta(history, bed, backendOk = true) {
  if (!bed || !backendOk) return { state: 'unavailable', reason: 'No current data' };
  if (bed.volumeStatus !== 'OK') return { state: 'unavailable', reason: bed.volumeMessage ?? 'Remaining fluid is not available' };
  if (bed.primaryStatus === 'FLOW_STOPPED') return { state: 'unavailable', reason: 'Flow is stopped' };
  if (bed.flowStatus !== 'FLOWING') return { state: 'unavailable', reason: 'Flow has not started' };
  if (!history.length) return { state: 'collecting', have: 0, need: ETA_MIN_SAMPLES };

  const win = trendWindow(history);
  if (win.length < ETA_MIN_SAMPLES) return { state: 'collecting', have: win.length, need: ETA_MIN_SAMPLES };

  const n = win.length;
  const t0 = win[n - 1].t;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const r of win) {
    const x = (r.t - t0) / 60000; // minutes
    sx += x; sy += r.volumeMl; sxx += x * x; sxy += x * r.volumeMl;
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx); // mL per minute
  const flowMlMin = -slope;
  if (!(flowMlMin > 0.05)) return { state: 'unavailable', reason: 'Fluid weight is not decreasing yet' };

  const remaining = win[0].volumeMl;
  const minutes = remaining / flowMlMin;
  return { state: 'ok', minutes, flowMlMin, endsAt: win[0].t + minutes * 60000, samples: n };
}

/** Last item matching a predicate (searching backwards). */
export function findLast(list, pred) {
  for (let i = list.length - 1; i >= 0; i--) if (pred(list[i])) return list[i];
  return null;
}
