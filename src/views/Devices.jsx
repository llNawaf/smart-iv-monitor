import { useEffect, useState } from 'react';
import { FlaskConical, Radio, ServerOff } from 'lucide-react';
import { useBedMonitors, useMonitor } from '../hooks/useMonitor';
import { api } from '../data/api';
import { fmtAgo, fmtTime } from '../lib/format';
import { deviceHealth } from '../components/monitor/devices';
import { ReconnectButton } from '../components/monitor/SessionControls';
import { Card, Disclosure, Row, SEVERITY, StatusPill } from '../components/ui/primitives';

export default function Devices() {
  const m = useMonitor();
  const all = useBedMonitors();
  const { bed: b, now, link, mode } = m;
  const [ports, setPorts] = useState(null);
  useEffect(() => {
    let alive = true;
    api.devices().then((d) => alive && setPorts(d)).catch(() => alive && setPorts(null));
    return () => { alive = false; };
  }, [link.state]);

  return (
    <div className="space-y-6 lg:space-y-8">
      {/* Where BED 01's data comes from */}
      <Card className={b?.isLive ? 'ring-1 ring-ok/25' : ''} aria-labelledby="dv-source">
        <div className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
          <div className="flex items-center gap-4">
            <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${!b ? 'bg-sunken text-ink' : m.isDemo ? 'bg-demo-soft text-demo' : 'bg-ok-soft text-ok'}`}>
              {!b ? <ServerOff className="size-6" aria-hidden /> : m.isDemo ? <FlaskConical className="size-6" aria-hidden /> : <Radio className="size-6" aria-hidden />}
            </span>
            <div>
              <p className="text-xs font-semibold tracking-[0.22em] text-ink-3">BED 01</p>
              <h2 id="dv-source" className="mt-1 text-2xl font-semibold tracking-tight">
                {!b ? 'Backend not reachable' : m.isDemo ? 'Simulation mode' : 'Live hardware (USB serial)'}
              </h2>
              <p className="mt-1 text-sm text-ink-2">
                {!b ? `${link.error ?? 'Waiting for the backend'}. Start it with ./start.sh.`
                  : m.isDemo ? 'Backend started with --mode simulation. No real IV bag is being measured.'
                    : 'ESP32 (weight) and Arduino UNO (drips) are read independently by the local Python backend.'}
              </p>
            </div>
          </div>
          <div className="sm:text-right">
            <div className="mb-3 sm:flex sm:justify-end"><ReconnectButton /></div>
            <p className="text-sm text-ink-3">Backend</p>
            <p className="mt-0.5 text-xl font-semibold">{link.state === 'ok' ? `Connected · ${mode}` : link.state === 'lost' ? 'Lost' : 'Connecting'}</p>
          </div>
        </div>
      </Card>

      {b && (
        <div className="grid gap-6 md:grid-cols-2 lg:gap-8">
          {deviceHealth(m).map((d) => {
            const Icon = d.icon;
            const s = SEVERITY[d.severity];
            return (
              <Card key={d.id} hover className="flex flex-col p-6" aria-labelledby={`dv-${d.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <span className={`grid size-11 place-items-center rounded-2xl ${s.bg} ${s.text}`}>
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <StatusPill severity={d.severity} label={d.state} />
                </div>
                <h3 id={`dv-${d.id}`} className="mt-5 text-base font-semibold tracking-tight">{d.name}</h3>
                <p className="text-sm text-ink-3">{d.part}</p>
                <p className="num mt-5 text-2xl font-semibold tracking-tight">{d.value}</p>
                <p className="mt-1 text-sm text-ink-2">{d.message}</p>
                <dl className="mt-5 divide-y divide-line-soft border-t border-line-soft">
                  <Row label="Serial port">{d.port ?? '—'}</Row>
                  <Row label="Port open">{d.dev.portOpen ? 'Yes' : 'No'}</Row>
                  <Row label="Last data">{d.lastAt ? `${fmtTime(d.lastAt)} · ${fmtAgo(d.lastAt, now)}` : 'never'}</Row>
                  <Row label="Restarts seen">{d.dev.restarts}</Row>
                  <Row label="Malformed lines">{d.dev.malformedLines}</Row>
                  <Row label="Last raw line"><code className="break-all text-xs">{d.dev.lastRawLine ?? '—'}</code></Row>
                </dl>
                {d.dev.error && <p className="mt-3 rounded-xl bg-sunken px-3 py-2 text-sm text-ink-2">{d.dev.error}</p>}
              </Card>
            );
          })}
        </div>
      )}

      <Disclosure title="All beds" hint="Data source of every bed">
        <dl className="divide-y divide-line-soft px-6 py-2">
          {Object.values(all).map((x) => (
            <Row key={x.bedId} label={`Bed ${x.bedId}`}>{!x.bed ? 'No data' : x.isLive ? 'LIVE · USB hardware' : 'SIMULATED · generated data'}</Row>
          ))}
        </dl>
      </Disclosure>

      <Disclosure title="USB serial devices" hint="As seen by the backend right now">
        <div className="overflow-x-auto px-6 py-4" data-lenis-prevent>
          {ports ? (
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-left text-xs text-ink-3"><th className="py-2 font-medium">Device</th><th className="py-2 font-medium">USB ID</th><th className="py-2 font-medium">Description</th></tr></thead>
              <tbody className="num divide-y divide-line-soft">
                {ports.serialPorts.map((p) => (
                  <tr key={p.device}><td className="py-2">{p.device}</td><td className="py-2">{p.vidPid ?? '—'}</td><td className="py-2 text-ink-2">{[p.manufacturer, p.product].filter(Boolean).join(' · ') || '—'}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-ink-3">Unavailable while the backend is not reachable.</p>}
        </div>
      </Disclosure>

      <Disclosure title="How a reading reaches this screen">
        <ol className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['ESP32 + HX711', 'Prints "Weight: 437.24 g" over USB serial.'],
            ['Arduino UNO + laser/LDR', 'Prints drops, rate and FLOWING / FLOW STOPPED / WAITING every 0.5 s.'],
            ['Python backend', 'Reads both ports independently, validates every line and decides each status.'],
            ['Dashboard', 'Polls the backend once per second and shows its decisions.'],
          ].map(([title, text], i) => (
            <li key={title} className="rounded-2xl bg-sunken p-5">
              <p className="num text-xs font-semibold text-brand">{i + 1}</p>
              <p className="mt-1 text-sm font-semibold">{title}</p>
              <p className="mt-1 text-sm text-ink-2">{text}</p>
            </li>
          ))}
        </ol>
      </Disclosure>
    </div>
  );
}
