import { useMonitor } from '../../hooks/useMonitor';
import { fmtAgo, fmtNum } from '../../lib/format';
import { Card, Dot, SEVERITY, Skeleton, SourceTag } from '../ui/primitives';
import { deviceHealth } from './devices';
import { IVBag } from './IVBag';

/** The focal element: the animated bag. With no valid estimate it is drawn muted and says so. */
export function IVBagCard({ className = '', size = 'md', showReadout = true }) {
  const { bed: b, isDemo, ready, state } = useMonitor();
  const pct = b?.remainingPercentage ?? null;
  const tone = pct == null ? 'fault' : state.tone === 'warning' ? 'low' : 'normal';
  const bagH = size === 'lg' ? 'h-[360px] sm:h-[420px]' : 'h-[340px] sm:h-[360px]';
  const flowing = b?.flowStatus === 'FLOWING' ? b.dripRate ?? 0 : 0;

  return (
    <Card className={`relative flex flex-col overflow-hidden ${className}`} aria-labelledby="bag-title">
      <div className="flex items-center justify-between px-6 pt-6">
        <h2 id="bag-title" className="text-base font-semibold tracking-tight">IV bag</h2>
        {ready && <SourceTag demo={isDemo} />}
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-8 pt-2">
        {ready ? (
          // Unknown level: drawn muted and unfilled, with the reason underneath (never a guessed fill).
          <IVBag className={`${bagH} w-auto max-w-full shrink-0 ${pct == null ? 'opacity-60' : ''}`} percent={pct} dripRate={flowing} lowThreshold={b.fluid.lowFluidThresholdPercent} tone={tone} />
        ) : (
          <Skeleton className={`${bagH} w-40 rounded-[32px]`} />
        )}
        <div className="text-center">
          {showReadout && (
            <p className="num text-5xl font-semibold leading-none tracking-tight">
              {pct == null ? '—' : Math.round(pct)}<span className="ml-1 text-2xl font-medium text-ink-3">%</span>
            </p>
          )}
          <p className="num mt-2 text-sm text-ink-2">
            {pct == null ? 'Level unavailable' : `${fmtNum(b.remainingFluidMl)} mL remaining (estimate)`}
          </p>
          {pct == null && b && <p className="mx-auto mt-1 max-w-[260px] text-xs text-ink-3">{b.volumeMessage}</p>}
          {b && <p className="mt-1 text-xs text-ink-3">{b.fluid.fluidName}</p>}
        </div>
      </div>
    </Card>
  );
}

/** Large status summary (used on the Alerts page). */
export function StatusCard({ className = '', showSensors = true }) {
  const m = useMonitor();
  const { state, bed: b, now } = m;
  const s = SEVERITY[state.tone];
  const Icon = s.icon;
  const sensors = deviceHealth(m);

  return (
    <Card className={`relative overflow-hidden ring-1 ${s.ring} ${className}`} aria-live="polite" aria-labelledby="status-title">
      <div className="flex flex-col gap-6 p-6 sm:p-7">
        <div className="flex items-start gap-4">
          <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${s.bg} ${s.text}`}>
            <Icon className="size-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="status-title" className={`text-2xl font-semibold tracking-tight sm:text-3xl ${s.text}`}>
              Bed {m.bedId}: {state.label}
            </h2>
            <p className="mt-1.5 text-sm text-ink-2">{state.detail} {state.action}</p>
          </div>
          <p className="num hidden shrink-0 text-xs text-ink-3 sm:block">{b ? fmtAgo(Date.parse(b.timestamp), now) : ''}</p>
        </div>
        {showSensors && (
          <ul className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line-soft pt-5 text-sm" aria-label="Device status">
            {sensors.map((d) => (
              <li key={d.id} className="flex items-center gap-2">
                <Dot severity={d.severity} />
                <span className="text-ink-2">{d.short}</span>
                <span className="font-medium text-ink">{d.state}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
