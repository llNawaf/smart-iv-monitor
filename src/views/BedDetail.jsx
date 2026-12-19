import { useState } from 'react';
import { ArrowLeft, ArrowRight, BedSingle, BellRing, ChartLine, CheckCheck, Cpu, FlaskConical, Scale, Table2, Unplug } from 'lucide-react';
import { useBeds } from '../hooks/useBeds';
import { BedScope, useMonitor } from '../hooks/useMonitor';
import { fmtAgo, fmtClock, fmtNum, splitDuration } from '../lib/format';
import { toneForCode } from '../lib/bedState';
import { AlertItem } from '../components/monitor/AlertItem';
import { ChartCard } from '../components/monitor/ChartCard';
import { SimControls } from '../components/monitor/DemoControls';
import { FlowStoppedHero, PossibleCauses } from '../components/monitor/FlowStopped';
import { IVBagCard } from '../components/monitor/cards';
import { deviceHealth } from '../components/monitor/devices';
import { ReadingsTable } from '../components/monitor/ReadingsTable';
import { Button, Card, EmptyState, SEVERITY, SourceTag, StatusPill } from '../components/ui/primitives';
import { Tabs } from '../components/ui/Tabs';

const BackLink = () => (
  <a href="#/beds" className="-ml-3 inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-ink-2 transition-colors hover:bg-surface hover:text-ink">
    <ArrowLeft className="size-4" aria-hidden /> All beds
  </a>
);

export default function BedDetail({ id, navigate }) {
  const bed = useBeds().find((b) => b.id === id);
  if (!bed || !bed.connected) return <NoData id={id} navigate={navigate} bed={bed} />;
  return (
    <BedScope bedId={bed.id}>
      <ConnectedBed navigate={navigate} />
    </BedScope>
  );
}

function ConnectedBed({ navigate }) {
  const m = useMonitor();
  const { bed: b, state } = m;
  const [tab, setTab] = useState('trends');
  const unread = m.bedAlerts.filter((a) => !a.acknowledged).length;
  const stopped = b.primaryStatus === 'FLOW_STOPPED';

  const tabs = [
    { id: 'trends', label: 'Trends', icon: ChartLine, render: () => <ChartCard controls height={300} /> },
    { id: 'alerts', label: 'Alerts', icon: BellRing, badge: unread, render: () => <BedAlerts navigate={navigate} /> },
    { id: 'device', label: 'Sensors', icon: Cpu, render: () => <BedSensors navigate={navigate} /> },
    { id: 'readings', label: 'Readings', icon: Table2, render: () => <Card className="py-3"><ReadingsTable /></Card> },
    ...(m.isDemo ? [{ id: 'sim', label: 'Simulation', icon: FlaskConical, render: () => <Card className="p-6"><SimControls /></Card> }] : []),
  ];

  return (
    <div className="space-y-8">
      <header>
        <BackLink />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className={`grid size-14 place-items-center rounded-2xl ${stopped ? 'bg-crit-soft text-crit' : 'bg-brand-soft text-brand'}`}>
              <BedSingle className="size-7" strokeWidth={1.6} aria-hidden />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-[0.22em] text-ink-3">BED</p>
              <h2 className="num text-4xl font-semibold leading-none tracking-tight">{m.bedId}</h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <StatusPill severity={state.tone} label={state.label} className="h-8 px-3 text-sm" />
            <SourceTag demo={m.isDemo} />
            <span className="num text-xs text-ink-3">Updated {fmtAgo(Date.parse(b.timestamp), m.now)}</span>
          </div>
        </div>
        {m.isDemo && (
          <p className="mt-4 flex items-center gap-2 rounded-xl bg-demo-soft px-4 py-2.5 text-sm text-demo">
            <FlaskConical className="size-4 shrink-0" aria-hidden />
            Simulated bed: these readings are generated, not measured. No real IV bag is connected.
          </p>
        )}
      </header>

      {m.isLive && ['CALIBRATION_REQUIRED', 'INVALID_MEASUREMENT'].includes(b.primaryStatus) && <CalibrationNotice navigate={navigate} />}

      <div className="grid grid-cols-12 gap-6 lg:gap-8">
        {stopped
          ? <FlowStoppedHero className="col-span-12 lg:col-span-7 lg:col-start-6 lg:row-start-1" />
          : <StatusHero className="col-span-12 lg:col-span-7 lg:col-start-6 lg:row-start-1" />}
        <IVBagCard size="lg" showReadout={false} className="col-span-12 lg:col-span-5 lg:col-start-1 lg:row-start-1" />
      </div>

      <ActiveConditions />
      {stopped && <PossibleCauses />}

      <section aria-label="More about this bed">
        <Tabs label="Bed details" tabs={tabs} value={tab} onChange={setTab} />
      </section>
    </div>
  );
}

/** Every active condition, in priority order: simultaneous alerts are never hidden. */
function ActiveConditions() {
  const { bed: b } = useMonitor();
  const list = b.activeAlerts;
  if (list.length < 2 && !list.some((a) => !a.status)) return null;
  return (
    <Card aria-labelledby="cond-title" className="p-6">
      <h3 id="cond-title" className="text-base font-semibold tracking-tight">Active conditions ({list.length})</h3>
      <p className="mt-0.5 text-sm text-ink-3">Highest priority first. The first one sets the bed status.</p>
      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {list.map((a, i) => {
          const t = SEVERITY[toneForCode(a.code)];
          const Icon = t.icon;
          return (
            <li key={a.code} className={`flex items-start gap-3 rounded-2xl p-4 ring-1 ring-inset ${t.ring} ${i === 0 ? t.bg : 'bg-sunken'}`}>
              <Icon className={`mt-0.5 size-5 shrink-0 ${t.text}`} aria-hidden />
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${t.text}`}>{i === 0 && a.status ? 'Primary · ' : ''}{a.title}</p>
                <p className="mt-0.5 text-sm text-ink-2">{a.message}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function CalibrationNotice({ navigate }) {
  const { bed: b } = useMonitor();
  return (
    <div role="alert" className="flex flex-wrap items-start gap-4 rounded-[20px] bg-brand-soft p-5 ring-1 ring-brand/30 sm:p-6">
      <Scale className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-brand">The weight reading is not trusted yet</p>
        <p className="mt-1 text-sm text-ink-2">{b.weightMessage}{b.volumeStatus === 'INVALID' ? ` ${b.volumeMessage}` : ''}</p>
        <p className="mt-1 text-sm text-ink-2">Remaining fluid and low-fluid alerts stay off until this is resolved. The measured weight is still shown.</p>
      </div>
      <Button variant="primary" onClick={() => navigate('settings')}>Review calibration <ArrowRight className="size-4" aria-hidden /></Button>
    </div>
  );
}

function Fact({ label, value, unit, note }) {
  return (
    <div>
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="num mt-1 text-xl font-semibold tracking-tight">
        {value}{unit && value !== '—' && <span className="ml-1 text-xs font-medium text-ink-3">{unit}</span>}
      </dd>
      {note && <dd className="mt-0.5 text-xs text-ink-3">{note}</dd>}
    </div>
  );
}

function StatusHero({ className }) {
  const { bed: b, state, eta, now } = useMonitor();
  const s = SEVERITY[state.tone];
  const Icon = s.icon;
  const alarming = state.key !== 'NORMAL';
  const tint = { warning: 'warn', offline: 'demo', calibration: 'brand', neutral: 'demo' }[state.tone];
  const pct = b.remainingPercentage;
  const fs = b.fluid;

  let headline;
  if (eta?.state === 'ok') {
    const { h, m } = splitDuration(eta.minutes);
    headline = (
      <>
        <p className="num mt-3 flex flex-wrap items-baseline font-semibold leading-none tracking-tight text-ink">
          <span className="text-6xl sm:text-7xl">{String(h).padStart(2, '0')}</span>
          <span className="ml-2 mr-5 text-2xl font-medium text-ink-3">h</span>
          <span className="text-6xl sm:text-7xl">{String(m).padStart(2, '0')}</span>
          <span className="ml-2 text-2xl font-medium text-ink-3">min</span>
        </p>
        <p className="num mt-3 text-sm text-ink-2">Ends around {fmtClock(eta.endsAt)} · estimated from the weight trend of the last 2 min</p>
      </>
    );
  } else {
    headline = (
      <>
        <p className="mt-3 text-3xl font-semibold tracking-tight text-ink-3 sm:text-4xl">{eta?.state === 'collecting' ? 'Calculating…' : 'Unavailable'}</p>
        <p className="num mt-3 text-sm text-ink-2">
          {eta?.state === 'collecting' ? `Waiting for ${eta.need} consecutive valid readings (${eta.have}/${eta.need}).` : `${(eta?.reason ?? 'No estimate').replace(/\.$/, '')}. No estimate is shown without valid data.`}
        </p>
      </>
    );
  }

  const lastDrop = b.lastDropAt ? fmtAgo(Date.parse(b.lastDropAt), now) : 'none yet';
  const weightNote = b.weightGrams == null ? 'No reading' : b.weightDataValid ? 'Valid' : b.weightDataFresh ? 'Shown, not trusted' : 'Last known, not current';

  return (
    <Card
      className={`flex flex-col p-7 sm:p-8 ${alarming ? `ring-1 ${s.ring}` : ''} ${className}`}
      style={alarming && tint ? { backgroundImage: `linear-gradient(120deg, var(--${tint}-soft), var(--surface) 70%)` } : undefined}
      aria-labelledby="eta-title"
    >
      {alarming && (
        <div className={`mb-7 flex items-start gap-3 rounded-2xl px-4 py-3 ${s.bg} ${s.text}`} role={state.tone === 'warning' ? 'alert' : 'status'}>
          <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{state.label}</p>
            <p className="text-sm">{state.detail} {state.action}</p>
          </div>
        </div>
      )}

      <p id="eta-title" className="text-sm font-medium text-ink-2">Estimated IV time remaining</p>
      {headline}

      <div className="mt-auto pt-9">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-medium text-ink-2">Remaining fluid (estimate)</p>
          <p className="num text-sm text-ink-2">
            {pct == null ? (
              <span className="text-lg font-semibold text-ink-3">Unavailable</span>
            ) : (
              <>
                <span className="text-lg font-semibold text-ink">{Math.round(pct)}%</span>
                <span className="text-ink-3"> · {fmtNum(b.remainingFluidMl)} of {fs.initialVolumeMl} mL</span>
              </>
            )}
          </p>
        </div>
        <div
          className="relative mt-3 h-3 rounded-full bg-line-soft"
          role="progressbar"
          aria-label="Remaining IV fluid"
          aria-valuemin={0}
          aria-valuemax={100}
          {...(pct == null ? { 'aria-valuetext': 'Unavailable' } : { 'aria-valuenow': Math.round(pct), 'aria-valuetext': `${Math.round(pct)} percent` })}
        >
          {pct != null && <div className={`h-full rounded-full ${state.tone === 'warning' ? 'bg-warn' : 'bg-brand'} transition-[width] duration-[1200ms] ease-out`} style={{ width: `${pct}%` }} />}
          <span className="absolute -top-1 h-5 w-0.5 rounded-full bg-warn/70" style={{ left: `${fs.lowFluidThresholdPercent}%` }} aria-hidden />
        </div>
        <p className="mt-2 text-xs text-ink-3">
          {pct == null ? b.volumeMessage : `Amber mark: low-fluid alert at ${fs.lowFluidThresholdPercent}%.`}
        </p>

        <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line-soft pt-6 sm:grid-cols-3">
          <Fact label="Measured weight" value={b.weightGrams == null ? '—' : b.weightGrams.toFixed(1)} unit="g" note={weightNote} />
          <Fact label="Drip rate" value={fmtNum(b.dripRate, 1)} unit="drops/min" note={b.dripRateAverage != null ? `30 s average ${b.dripRateAverage}` : b.flowStatus === 'FLOWING' ? 'Measuring…' : null} />
          <Fact label="Session drops" value={b.totalDrops ?? '—'} note={b.devices.arduino.sessionRestarts ? `Kept across ${b.devices.arduino.sessionRestarts} UNO restart(s) this session` : `Session #${b.sessionId}`} />
          <Fact label="Flow status" value={b.flowStatus ? { FLOWING: 'Flowing', 'FLOW STOPPED': 'Stopped', WAITING: 'Waiting' }[b.flowStatus] : '—'} note={b.flowStatus ? (b.awaitingFirstDrop ? `New session · device still reports ${b.deviceFlowStatus}` : `Reported: ${b.flowStatus}`) : 'No current drip data'} />
          <Fact label="Last drop" value={lastDrop} />
          <Fact label="Fluid" value={fs.fluidName} />
        </dl>
      </div>
    </Card>
  );
}

function BedAlerts({ navigate }) {
  const { bedAlerts: alerts, now, ackAlert } = useMonitor();
  const unread = alerts.some((a) => !a.acknowledged);
  const ackAll = () => alerts.filter((a) => !a.acknowledged).forEach((a) => ackAlert(a.id));
  return (
    <Card>
      <div className="flex items-center justify-between gap-3 px-6 pt-5">
        <p className="text-sm text-ink-3">Latest {Math.min(alerts.length, 8)} of {alerts.length}</p>
        <div className="flex gap-2">
          {unread && <Button size="sm" variant="ghost" onClick={ackAll}><CheckCheck className="size-4" aria-hidden /> Acknowledge all</Button>}
          <Button size="sm" onClick={() => navigate('alerts')}>Full history <ArrowRight className="size-4" aria-hidden /></Button>
        </div>
      </div>
      <div className="px-3 pb-4 pt-2">
        {alerts.length ? (
          <ul>{alerts.slice(0, 8).map((a) => <AlertItem key={a.id} alert={a} now={now} onAck={ackAlert} detailed />)}</ul>
        ) : (
          <EmptyState icon={BellRing} title="No alerts for this bed" />
        )}
      </div>
    </Card>
  );
}

function BedSensors({ navigate }) {
  const m = useMonitor();
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {deviceHealth(m).map((d) => {
          const Icon = d.icon;
          return (
            <Card key={d.id} className="p-5">
              <div className="flex items-center justify-between gap-2">
                <Icon className="size-5 text-ink-3" aria-hidden />
                <StatusPill severity={d.severity} label={d.state} />
              </div>
              <p className="mt-4 text-sm font-semibold">{d.name}</p>
              <p className="num text-sm text-ink-3">{d.value} · last data {fmtAgo(d.lastAt, m.now)}</p>
              <p className="mt-1 text-sm text-ink-2">{d.message}</p>
            </Card>
          );
        })}
      </div>
      <Button size="sm" variant="ghost" onClick={() => navigate('devices')}>
        Device status details <ArrowRight className="size-4" aria-hidden />
      </Button>
    </div>
  );
}

function NoData({ id, navigate, bed }) {
  return (
    <div className="space-y-6">
      <BackLink />
      <Card className="mx-auto max-w-xl border-dashed bg-sunken px-8 py-14 text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-demo-soft text-demo">
          <Unplug className="size-7" aria-hidden />
        </span>
        <p className="mt-6 text-xs font-semibold tracking-[0.22em] text-ink-3">BED {id}</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">{bed?.state.label ?? 'No data'}</h2>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-ink-2">
          {bed?.state.detail ?? 'This bed is not configured.'} No readings, alerts or estimates are shown without current data.
        </p>
        {bed?.state.action && <p className="mx-auto mt-2 max-w-sm text-sm text-ink-3">{bed.state.action}</p>}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button variant="primary" onClick={() => navigate('beds')}><ArrowLeft className="size-4" aria-hidden /> All beds</Button>
          <Button onClick={() => navigate('devices')}>Device status</Button>
        </div>
      </Card>
    </div>
  );
}
