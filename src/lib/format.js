const two = (n) => String(n).padStart(2, '0');

export function fmtTime(t) {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

export function fmtClock(t) {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function fmtDate(t) {
  return new Date(t).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function splitDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  return { h: Math.floor(total / 60), m: total % 60 };
}

export function fmtDuration(minutes) {
  if (minutes < 1) return '< 1 min';
  const { h, m } = splitDuration(minutes);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function fmtAgo(t, now) {
  if (!t) return 'never';
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 3) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

export function fmtNum(v, digits = 0) {
  return v == null || Number.isNaN(v) ? '—' : v.toFixed(digits);
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Elapsed time as "04m 32s" (or "1h 04m 32s"). */
export function fmtElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h ? `${h}h ` : ''}${two(m)}m ${two(s)}s`;
}

/** 12-hour clock, e.g. "08:42 AM" (or "08:42:10 AM" with seconds). */
export function fmtClock12(t, seconds = false) {
  return new Date(t).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });
}
