import { BEDS } from '../config';
import { useBedMonitors } from './useMonitor';

/** One entry per bed for the overview: its monitor plus a `connected` flag. */
export function useBeds() {
  const monitors = useBedMonitors();
  return BEDS.map(({ id }) => {
    const m = monitors[id];
    return { ...m, id, connected: !!m?.bed };
  });
}

export const findBed = (id) => BEDS.find((b) => b.id === id) ?? null;
