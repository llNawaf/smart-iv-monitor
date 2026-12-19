import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useMonitor } from '../../hooks/useMonitor';
import { Card, Segmented } from '../ui/primitives';
import { TrendChart, dripTicks, useSeries } from './TrendChart';

const METRICS = [
  { value: 'pct', label: 'Remaining fluid' },
  { value: 'drip', label: 'Drip rate' },
];
const RANGES = [
  { value: 5, label: '5m' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
];

/** One chart at a time; the toggle switches metric instead of stacking charts. */
export function ChartCard({ className = '', height = 260, controls = false }) {
  const { history, bed, ready } = useMonitor();
  const low = bed?.fluid.lowFluidThresholdPercent ?? 20;
  const [metric, setMetric] = useState('pct');
  const [range, setRange] = useState(15);
  const [frozen, setFrozen] = useState(null);
  const live = useSeries(history, range);
  const data = frozen ?? live;
  const paused = frozen !== null;

  const chart = metric === 'pct'
    ? { unit: '%', label: 'Remaining fluid', domain: [0, 100], ticks: [0, 25, 50, 75, 100], reference: { y: low, label: `Low ${low}%` } }
    : { unit: 'drops/min', label: 'Drip rate', ticks: dripTicks };

  return (
    <Card className={className} aria-label="Trend chart">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-6">
        <Segmented label="Chart metric" value={metric} onChange={setMetric} options={METRICS} />
        <div className="flex items-center gap-2">
          {controls && (
            <>
              <Segmented size="sm" label="Time range" value={range} onChange={(v) => { setRange(v); setFrozen(null); }} options={RANGES} />
              <button
                type="button"
                onClick={() => setFrozen(paused ? null : live)}
                aria-pressed={paused}
                aria-label={paused ? 'Resume live chart' : 'Pause chart'}
                title={paused ? 'Resume' : 'Pause'}
                className="grid size-10 place-items-center rounded-xl text-ink-2 ring-1 ring-line-soft transition-colors hover:bg-sunken hover:text-ink"
              >
                {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
              </button>
            </>
          )}
          {!controls && <span className="text-sm text-ink-3">Last 15 min</span>}
        </div>
      </div>
      <div className="px-3 pb-5 pt-5 sm:px-5">
        <TrendChart data={data} dataKey={metric} height={height} loading={!ready} {...chart} />
      </div>
      {paused && <p className="-mt-2 px-6 pb-5 text-xs text-ink-3">Paused. New readings are still being recorded.</p>}
    </Card>
  );
}
