import { useMonitor } from '../../hooks/useMonitor';
import { fmtTime } from '../../lib/format';
import { STATUS_META } from '../../lib/bedState';
import { EmptyState, StatusPill } from '../ui/primitives';

export function ReadingsTable({ count = 12 }) {
  const { history, isDemo } = useMonitor();
  const rows = history.slice(-count).reverse();
  if (!rows.length) return <EmptyState title="No readings yet" />;
  const dash = (v, f = (x) => x) => (v == null ? '—' : f(v));

  return (
    <div className="overflow-x-auto" data-lenis-prevent>
      <table className="w-full min-w-[720px] text-sm">
        <caption className="sr-only">The {count} most recent readings, newest first. A dash means no valid value.</caption>
        <thead>
          <tr className="text-left text-xs text-ink-3">
            {['Time', 'Weight', 'Remaining', 'Drip rate', 'Drops', 'Flow', 'Status', 'Source'].map((h) => (
              <th key={h} scope="col" className="px-5 py-3 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="num divide-y divide-line-soft">
          {rows.map((r) => {
            const meta = STATUS_META[r.primaryStatus];
            return (
              <tr key={r.t} className="transition-colors hover:bg-sunken">
                <td className="px-5 py-3 text-ink-2">{fmtTime(r.t)}</td>
                <td className="px-5 py-3">{dash(r.weightG, (v) => `${v.toFixed(1)} g`)}</td>
                <td className="px-5 py-3">{dash(r.volumeMl, (v) => `${v.toFixed(0)} mL · ${r.percent?.toFixed(0)}%`)}</td>
                <td className="px-5 py-3">{dash(r.dripRate, (v) => v.toFixed(1))}</td>
                <td className="px-5 py-3">{dash(r.totalDrops)}</td>
                <td className="px-5 py-3">{dash(r.flowStatus)}</td>
                <td className="px-5 py-3">{meta ? <StatusPill severity={meta.tone} label={meta.label} /> : '—'}</td>
                <td className="px-5 py-3 text-ink-3">{isDemo ? 'Simulated' : 'Live'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
