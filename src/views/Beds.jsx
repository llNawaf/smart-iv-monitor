import { useBeds } from '../hooks/useBeds';
import { useMonitor } from '../hooks/useMonitor';
import { BedGrid } from '../components/beds/BedGrid';

/**
 * Home. Answers at a glance: which beds report data (live or simulated),
 * what state each is in, and which need attention.
 */
export default function Beds() {
  const beds = useBeds();
  const { prefs } = useMonitor();
  const live = beds.filter((b) => b.connected && b.isLive).length;
  const sim = beds.filter((b) => b.connected && b.isDemo).length;
  const attention = beds.filter((b) => b.connected && !['NORMAL', 'WAITING'].includes(b.state.key));
  const urgent = attention.some((b) => b.state.tone === 'stopped');

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <p className="text-sm text-ink-3">{prefs.bedLabel}</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            {live} live · {sim} simulated
          </h2>
        </div>
        <p className={`text-sm font-medium ${urgent ? 'text-crit' : attention.length ? 'text-ink' : 'text-ink-3'}`} role="status">
          {attention.length
            ? `${attention.length} ${attention.length === 1 ? 'bed needs' : 'beds need'} attention: ${attention.map((b) => `Bed ${b.id}`).join(', ')}`
            : 'No beds need attention'}
        </p>
      </div>

      <div className="mt-8">
        <BedGrid beds={beds} />
      </div>

      <p className="mt-6 text-xs text-ink-3">
        Only BED 01 can show real hardware data. Beds marked SIMULATED demonstrate the interface with generated data.
      </p>
    </div>
  );
}
