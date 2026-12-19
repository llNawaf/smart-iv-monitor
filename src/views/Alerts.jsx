import { useState } from 'react';
import { CheckCheck, Download, Inbox } from 'lucide-react';
import { BedScope, useBedMonitors, useMonitor } from '../hooks/useMonitor';
import { AlertItem } from '../components/monitor/AlertItem';
import { StatusCard } from '../components/monitor/cards';
import { Button, Card, Disclosure, EmptyState, SEVERITY, Segmented } from '../components/ui/primitives';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'raised', label: 'Raised' },
  { value: 'cleared', label: 'Cleared' },
  { value: 'info', label: 'System' },
];

const GUIDE = [
  ['stopped', 'Flow stopped: the drip sensor reports no drops. Highest priority.'],
  ['offline', 'Sensor disconnected or silent: its data is not current.'],
  ['warning', 'Low fluid: the estimate is at or below the threshold.'],
  ['calibration', 'Calibration required / invalid measurement: the weight cannot be trusted.'],
  ['neutral', 'Waiting: the drip sensor has not seen its first drop.'],
  ['ok', 'A condition cleared.'],
  ['info', 'System events, such as a device restart.'],
];

function exportCsv(alerts) {
  const lines = [['time', 'bed', 'data', 'kind', 'code', 'title', 'message', 'acknowledged']].concat(
    alerts.map((a) => [new Date(a.t).toISOString(), a.bedId, a.dataMode, a.kind, a.code, a.title, a.message, a.acknowledged]),
  );
  const csv = lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: `iv-alerts-${Date.now()}.csv` }).click();
  URL.revokeObjectURL(url);
}

export default function Alerts() {
  const { alerts, unread, ackAlert, ackAll, now } = useMonitor();
  const monitors = useBedMonitors();
  const [filter, setFilter] = useState('all');
  const shown = alerts.filter((a) => filter === 'all' || a.kind === filter);
  const active = Object.values(monitors).filter((m) => m.bed && !['NORMAL', 'WAITING'].includes(m.bed.primaryStatus));

  return (
    <div className="mx-auto max-w-4xl space-y-6 lg:space-y-8">
      {active.map((m) => (
        <BedScope key={m.bedId} bedId={m.bedId}><StatusCard showSensors={false} /></BedScope>
      ))}

      <Card aria-labelledby="al-title">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 pt-6">
          <div>
            <h2 id="al-title" className="text-base font-semibold tracking-tight">History</h2>
            <p className="mt-0.5 text-sm text-ink-3">
              {unread ? `${unread} awaiting acknowledgement` : 'All alerts acknowledged'} · {alerts.length} total
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={ackAll} disabled={!unread} aria-label="Acknowledge all">
              <CheckCheck className="size-4" aria-hidden /> <span className="hidden sm:inline">Acknowledge all</span>
            </Button>
            <Button size="sm" onClick={() => exportCsv(alerts)} disabled={!alerts.length} aria-label="Export CSV">
              <Download className="size-4" aria-hidden /> <span className="hidden sm:inline">Export</span>
            </Button>
          </div>
        </div>
        <div className="px-6 pt-5">
          <Segmented label="Filter by severity" value={filter} onChange={setFilter} options={FILTERS} />
        </div>
        <div className="px-3 pb-4 pt-3">
          {shown.length ? (
            <ol>{shown.map((a) => <AlertItem key={a.id} alert={a} now={now} onAck={ackAlert} detailed />)}</ol>
          ) : (
            <EmptyState
              icon={Inbox}
              title={alerts.length ? 'Nothing matches this filter' : 'No alerts yet'}
              body={alerts.length ? 'Try another severity.' : 'Status changes will appear here.'}
            />
          )}
        </div>
      </Card>

      <Disclosure title="What the severities mean">
        <ul className="space-y-4 p-6">
          {GUIDE.map(([sev, text]) => {
            const s = SEVERITY[sev];
            const Icon = s.icon;
            return (
              <li key={sev} className="flex items-center gap-3">
                <span className={`grid size-9 shrink-0 place-items-center rounded-full ${s.bg} ${s.text}`}><Icon className="size-4" aria-hidden /></span>
                <p className="text-sm text-ink-2"><span className={`font-semibold ${s.text}`}>{s.label}.</span> {text}</p>
              </li>
            );
          })}
        </ul>
        <p className="px-6 pb-6 text-sm text-ink-3">The backend keeps the last 300 events per bed while it runs. Acknowledgements are stored in this browser. Use Export to keep a copy.</p>
      </Disclosure>
    </div>
  );
}
