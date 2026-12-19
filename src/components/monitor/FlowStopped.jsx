import { CircleOff, Droplet, Info, Lock, ScanLine } from 'lucide-react';
import { useMonitor } from '../../hooks/useMonitor';
import { fmtClock12, fmtDate, fmtElapsed, fmtNum } from '../../lib/format';
import { Card, SEVERITY } from '../ui/primitives';

/** Primary panel while flow is stopped: how long, since when, and what the sensors still say. */
export function FlowStoppedHero({ className = '' }) {
  const { bed: b, now } = useMonitor();
  const s = SEVERITY.stopped;
  const Icon = s.icon;
  const since = b.stoppedSince ? Date.parse(b.stoppedSince) : null;
  const lastDrop = b.lastDropAt ? Date.parse(b.lastDropAt) : null;

  const facts = [
    { label: 'Since last detected drop', value: lastDrop ? fmtElapsed(now - lastDrop) : '—', note: lastDrop ? `at ${fmtClock12(lastDrop, true)}` : 'No drop seen since the backend started' },
    { label: 'Current drip rate', value: '0', unit: 'drops/min', note: 'Reported by a connected drip sensor' },
    {
      label: 'Remaining fluid',
      value: b.remainingFluidMl != null ? fmtNum(b.remainingFluidMl) : '—',
      unit: b.remainingFluidMl != null ? 'mL' : null,
      note: b.remainingPercentage != null ? `${Math.round(b.remainingPercentage)}% (estimate)` : (b.volumeMessage ?? 'No valid weight reading'),
    },
    { label: 'Session drops', value: b.totalDrops ?? '—', note: 'Unchanged while stopped' },
  ];

  return (
    <Card
      className={`flex flex-col p-7 ring-1 sm:p-8 ${s.ring} ${className}`}
      style={{ backgroundImage: 'linear-gradient(120deg, var(--crit-soft), var(--surface) 72%)' }}
      aria-labelledby="stop-title"
    >
      <div className="flex items-start gap-4" role="alert">
        <span className={`attention-pulse grid size-12 shrink-0 place-items-center rounded-2xl ${s.bg} ${s.text}`}>
          <Icon className="size-6" aria-hidden />
        </span>
        <div>
          <h3 id="stop-title" className={`text-3xl font-semibold tracking-tight ${s.text}`}>Flow stopped</h3>
          <p className="mt-1 text-sm text-ink-2">
            The drip sensor reported FLOW STOPPED: no drop for at least {b.firmwareStopTimeoutSeconds} s. Check the line, clamp and bag.
          </p>
        </div>
      </div>

      <div className="mt-8">
        <p className="text-sm font-medium text-ink-2">Stopped alert active for</p>
        {/* Not aria-live: announcing every second would flood screen readers */}
        <p className={`num mt-2 text-6xl font-semibold leading-none tracking-tight sm:text-7xl ${s.text}`}>
          {since ? fmtElapsed(now - since) : '—'}
        </p>
        {since && (
          <p className="num mt-4 text-sm text-ink-2">
            Declared at <span className="font-semibold text-ink">{fmtClock12(since, true)}</span> · {fmtDate(since)}
            {b.stopTimerRestartedAfterGap && <span className="block text-ink-3">Timer restarted after a gap in drip-sensor data; the stop may have started earlier.</span>}
          </p>
        )}
      </div>

      <dl className="mt-auto grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line-soft pt-6 sm:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label}>
            <dt className="text-xs text-ink-3">{f.label}</dt>
            <dd className="num mt-1 text-xl font-semibold tracking-tight">
              {f.value}{f.unit && f.value !== '—' && <span className="ml-1 text-xs font-medium text-ink-3">{f.unit}</span>}
            </dd>
            <dd className="mt-0.5 text-xs text-ink-3">{f.note}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const ICONS = { BAG_EMPTY: Droplet, CLAMP_CLOSED: Lock, TUBE_OBSTRUCTED: CircleOff, SENSOR_MISSED: ScanLine };

/** Things to check (from the backend). Explicitly not a diagnosis. */
export function PossibleCauses() {
  const { bed: b } = useMonitor();
  const causes = b.possibleCauses ?? [];
  return (
    <Card aria-labelledby="causes-title">
      <div className="px-6 pt-6">
        <h3 id="causes-title" className="text-base font-semibold tracking-tight">Possible causes</h3>
        <p className="mt-0.5 text-sm text-ink-3">Things to check, in no particular order.</p>
      </div>
      <ul className="grid gap-3 p-6 sm:grid-cols-2 xl:grid-cols-4">
        {causes.map((c) => {
          const Icon = ICONS[c.code] ?? Info;
          return (
            <li key={c.code} className="rounded-2xl bg-sunken p-4 ring-1 ring-line-soft">
              <span className="grid size-10 place-items-center rounded-xl bg-crit-soft text-crit">
                <Icon className="size-5" aria-hidden />
              </span>
              <p className="mt-3 text-sm font-medium text-ink">{c.text}</p>
              {c.note && <p className="mt-1 text-sm text-ink-2">{c.note}</p>}
            </li>
          );
        })}
      </ul>
      <p className="flex items-start gap-2 px-6 pb-6 text-xs text-ink-3">
        <Info className="mt-px size-3.5 shrink-0" aria-hidden />
        Possible explanations only, not a diagnosis. The sensors detect that drops have stopped; they cannot tell which of these is the cause.
      </p>
    </Card>
  );
}
