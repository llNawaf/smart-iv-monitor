import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BEDS, DEFAULT_PREFS, HISTORY_LIMIT, POLL_MS } from '../config';
import { api, historyRow, routeId } from '../data/api';
import { computeEta } from '../lib/analysis';
import { bedState } from '../lib/bedState';
import { useNow, useStoredState } from './utils';

/*
  All monitoring decisions (status, alerts, stopped timers, validity) are made by the
  Python backend. This provider only polls it and keeps a short client-side history
  for charts. If the backend is unreachable, beds report "Backend offline" with no
  values: nothing is ever filled in or simulated here.
*/

const MonitorContext = createContext(null);
const BedMonitorsContext = createContext({});

/** The monitor in scope: BED 01 by default, or the bed set by <BedScope>. */
export const useMonitor = () => useContext(MonitorContext);
/** All bed monitors, keyed by route id ('01'). */
export const useBedMonitors = () => useContext(BedMonitorsContext);

export function BedScope({ bedId, children }) {
  const monitors = useBedMonitors();
  const fallback = useMonitor();
  return <MonitorContext.Provider value={monitors[bedId] ?? fallback}>{children}</MonitorContext.Provider>;
}

function appendRow(list, row) {
  if (!row || Number.isNaN(row.t)) return list;
  if (list.length && list[list.length - 1].t >= row.t) return list;
  const next = list.concat(row);
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

function useBackend() {
  const [snapshot, setSnapshot] = useState(null);
  const [link, setLink] = useState({ state: 'connecting', error: null, lastOkAt: null });
  const [histories, setHistories] = useState({});
  const [events, setEvents] = useState([]);
  const backfilled = useRef(false);
  const tick = useRef(0);
  const sessions = useRef({});

  const refresh = useCallback(async () => {
    try {
      const snap = await api.state();
      setSnapshot(snap);
      setLink({ state: 'ok', error: null, lastOkAt: Date.now() });
      // A new backend session (Reset Session, maybe from another tab) invalidates the charts and the event list.
      const changed = snap.beds.some((b) => b.sessionId != null && sessions.current[b.bedId] != null && sessions.current[b.bedId] !== b.sessionId);
      for (const b of snap.beds) if (b.sessionId != null) sessions.current[b.bedId] = b.sessionId;
      if (changed) { backfilled.current = false; tick.current = 0; }
      if (!backfilled.current) {
        backfilled.current = true;
        const entries = await Promise.all(snap.beds.map(async (b) => [b.bedId, (await api.history(b.bedId)).history]));
        setHistories(Object.fromEntries(entries));
      } else {
        setHistories((h) => {
          const out = { ...h };
          for (const b of snap.beds) out[b.bedId] = appendRow(h[b.bedId] ?? [], historyRow(b));
          return out;
        });
      }
      if (tick.current++ % 2 === 0) setEvents((await api.events()).events);
    } catch (err) {
      // Keep the last snapshot only to show what was last known; every view marks it as stale.
      backfilled.current = false; // re-sync history after a gap instead of drawing a false line
      setLink((l) => ({ state: 'lost', error: err.name === 'TimeoutError' ? 'Request timed out' : err.message, lastOkAt: l.lastOkAt }));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    let timer;
    const loop = async () => {
      await refresh();
      if (alive) timer = setTimeout(loop, POLL_MS);
    };
    loop();
    return () => { alive = false; clearTimeout(timer); };
  }, [refresh]);

  return { snapshot, link, histories, events, refresh };
}

export function MonitorProvider({ children }) {
  const [prefs, setPrefs] = useStoredState('ivm.prefs.v3', DEFAULT_PREFS);
  const [acked, setAcked] = useStoredState('ivm.acked.v3', { ids: [] });
  const { snapshot, link, histories, events, refresh } = useBackend();
  const now = useNow(1000);
  const [notice, setNotice] = useState(null);
  const notify = useCallback((ok, text) => setNotice(ok === null ? null : { ok, text, id: Date.now() }), []);

  const backendOk = link.state === 'ok';
  const ackedSet = useMemo(() => new Set(acked.ids), [acked]);

  // Only raised conditions need acknowledging; clears and system notes are informational.
  const alerts = useMemo(() => events.map((e) => ({
    ...e,
    bedId: routeId(e.bedId),
    acknowledged: e.kind !== 'raised' || ackedSet.has(e.id),
  })), [events, ackedSet]);
  const unread = alerts.filter((a) => !a.acknowledged).length;

  const ackAlert = useCallback((id) => setAcked((a) => ({ ids: [...a.ids, id].slice(-500) })), [setAcked]);
  const ackAll = useCallback(
    () => setAcked((a) => ({ ids: [...new Set([...a.ids, ...events.filter((e) => e.kind === 'raised').map((e) => e.id)])].slice(-500) })),
    [setAcked, events],
  );

  const actions = useMemo(() => ({
    async simulate(n, body) { const r = await api.simulate(n, body); refresh(); return r; },
    async calibration(n, action) { const r = await api.calibration(n, action); refresh(); return r; },
    async resetSession() { const r = await api.resetSession(); await refresh(); return r; },
    async reconnect(force) { const r = await api.reconnect(force); await refresh(); return r; },
    async updateBed1(patch) { const r = await api.updateBed1(patch); refresh(); return r; },
  }), [refresh]);

  const shared = {
    prefs, setPrefs, alerts, ackAlert, ackAll, unread, now, link, backendOk,
    mode: snapshot?.mode ?? null, actions, refresh, notice, notify,
  };

  const monitors = {};
  for (const { id } of BEDS) {
    const n = Number(id);
    // While the backend is unreachable there is no current bed data at all: the last
    // snapshot is not shown as if it were a measurement.
    const bed = backendOk ? snapshot?.beds.find((b) => b.bedId === n) ?? null : null;
    const history = bed ? histories[n] ?? [] : [];
    monitors[id] = {
      ...shared,
      bedId: id,
      n,
      bed,
      ready: !!bed,
      isDemo: bed?.dataMode === 'SIMULATION',
      isLive: bed?.dataMode === 'LIVE',
      state: bedState(bed, link),
      history,
      eta: computeEta(history, bed, backendOk),
      bedAlerts: alerts.filter((a) => a.bedId === id),
    };
  }

  return (
    <BedMonitorsContext.Provider value={monitors}>
      <MonitorContext.Provider value={monitors['01']}>{children}</MonitorContext.Provider>
    </BedMonitorsContext.Provider>
  );
}
