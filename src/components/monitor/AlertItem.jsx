import { Check } from 'lucide-react';
import { fmtAgo, fmtTime } from '../../lib/format';
import { SEVERITY } from '../ui/primitives';
import { toneForCode } from '../../lib/bedState';

export function AlertItem({ alert, now, onAck, detailed = false }) {
  const tone = alert.kind === 'raised' ? toneForCode(alert.code) : alert.kind === 'cleared' ? 'ok' : 'info';
  const s = SEVERITY[tone] ?? SEVERITY.info;
  const Icon = s.icon;
  const pending = !alert.acknowledged;

  return (
    <li className="flex items-center gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-sunken">
      <span className={`grid size-9 shrink-0 place-items-center rounded-full ${s.bg} ${s.text}`}>
        <Icon className="size-4" aria-hidden />
        <span className="sr-only">{s.label}:</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium text-ink">
          <span className="truncate">{alert.title}</span>
          {pending && <span className="size-1.5 shrink-0 rounded-full bg-brand" aria-label="Not acknowledged" />}
        </p>
        <p className="num mt-0.5 truncate text-xs text-ink-3">
          {alert.bedId ? `Bed ${alert.bedId} · ` : ''}
          {detailed ? `${alert.message} · ` : ''}
          <time dateTime={new Date(alert.t).toISOString()} title={fmtTime(alert.t)}>{detailed ? fmtTime(alert.t) : fmtAgo(alert.t, now)}</time>
        </p>
      </div>
      {pending && onAck && (
        <button
          type="button"
          onClick={() => onAck(alert.id)}
          aria-label={`Acknowledge ${alert.title}`}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-ink-2 ring-1 ring-line transition-colors hover:bg-surface hover:text-ink"
        >
          <Check className="size-4" aria-hidden />
          <span className="hidden sm:inline">Acknowledge</span>
        </button>
      )}
    </li>
  );
}
