import { useEffect, useState } from 'react';
import { Save, Scale } from 'lucide-react';
import { useBedMonitors, useMonitor } from '../hooks/useMonitor';
import { SimControls } from '../components/monitor/DemoControls';
import { ReconnectButton, ResetSessionButton } from '../components/monitor/SessionControls';
import { BedScope } from '../hooks/useMonitor';
import { Button, Card, CardHeader, Disclosure, StatusPill } from '../components/ui/primitives';
import { fmtTime } from '../lib/format';

const inputCls =
  'h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-sm text-ink transition-colors placeholder:text-ink-3 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 disabled:opacity-50';

function Field({ label, hint, htmlFor, children }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">{label}</label>
      <div className="mt-2">{children}</div>
      {hint && <p className="mt-1.5 text-xs text-ink-3">{hint}</p>}
    </div>
  );
}

const FIELDS = ['emptyBagWeightG', 'initialVolumeMl', 'fluidDensityGPerMl', 'lowFluidThresholdPercent', 'fluidName'];
const toDraft = (f) => Object.fromEntries(FIELDS.map((k) => [k, f?.[k] ?? '']));

export default function Settings() {
  const { bed: b, isLive, prefs, setPrefs, link } = useMonitor();
  const monitors = useBedMonitors();
  const simBeds = Object.values(monitors).filter((m) => m.isDemo);

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-24 lg:space-y-8">
      {!b && (
        <p role="alert" className="rounded-2xl bg-sunken px-5 py-4 text-sm text-ink ring-1 ring-line">
          The backend is not reachable ({link.error ?? 'connecting'}). Settings are stored by the backend, so they cannot be shown or changed now.
        </p>
      )}
      {b && <SessionAndDevices />}
      {b && isLive && <Calibration />}
      {b && isLive && <FluidSettings />}
      {b && !isLive && (
        <Card className="p-6">
          <p className="text-sm text-ink-2">BED 01 is running in <strong>simulation mode</strong>. Its fluid settings are fixed simulation values. Start the backend in live mode to configure the real IV bag.</p>
        </Card>
      )}

      {simBeds.length > 0 && (
        <Disclosure title="Simulation controls" hint="Trigger states on SIMULATED beds. Never affects live data.">
          <div className="space-y-8 p-6">
            {simBeds.map((m) => (
              <section key={m.bedId} aria-label={`Simulation controls for bed ${m.bedId}`}>
                <p className="mb-3 text-sm font-semibold">Bed {m.bedId} <span className="font-normal text-ink-3">· {m.state.label}</span></p>
                <BedScope bedId={m.bedId}><SimControls /></BedScope>
              </section>
            ))}
          </div>
        </Disclosure>
      )}

      <Card aria-labelledby="st-display">
        <CardHeader id="st-display" title="Display" subtitle="Stored in this browser only." />
        <div className="p-6">
          <Field label="Ward / location" htmlFor="ward">
            <input id="ward" className={inputCls} value={prefs.bedLabel} maxLength={32} onChange={(e) => setPrefs((p) => ({ ...p, bedLabel: e.target.value }))} />
          </Field>
        </div>
      </Card>

      <p className="text-center text-xs text-ink-3">Educational prototype · not a certified medical device · thresholds and alerts are not clinically validated.</p>
    </div>
  );
}

function Calibration() {
  const { bed: b, n, actions } = useMonitor();
  const [checked, setChecked] = useState(false);
  const [msg, setMsg] = useState(null);
  const verified = b.calibrationState === 'VERIFIED';
  const run = async (action) => {
    setMsg(null);
    try { await actions.calibration(n, action); setChecked(false); setMsg({ ok: true, text: action === 'confirm' ? 'Calibration confirmed.' : 'Marked as unverified.' }); } catch (e) { setMsg({ ok: false, text: e.message }); }
  };
  const label = { VERIFIED: 'Verified', UNVERIFIED: 'Not verified', TARE_RESET: 'Tare reset by ESP32 restart' }[b.calibrationState];

  return (
    <Card aria-labelledby="st-cal" className={verified ? '' : 'ring-1 ring-brand/30'}>
      <CardHeader id="st-cal" title="Weight calibration · BED 01"
        subtitle="The ESP32 firmware tares (sets zero) every time it starts. That zero is only correct if nothing was hanging on the load cell at that moment."
        action={<StatusPill severity={verified ? 'ok' : 'calibration'} label={label} />} />
      <div className="space-y-4 p-6">
        <p className="text-sm text-ink-2">
          {b.weightMessage}
          {b.calibrationChangedAt && ` (since ${fmtTime(Date.parse(b.calibrationChangedAt))})`}
        </p>
        <p className="text-sm text-ink-2">
          Current reading: <span className="num font-semibold text-ink">{b.weightGrams == null ? '—' : `${b.weightGrams.toFixed(2)} g`}</span>.
          The calibration factor is fixed in the ESP32 firmware and is not changed here.
        </p>
        {!verified && (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-2">
              <li>Remove the IV bag from the hook.</li>
              <li>Press the ESP32 reset button (EN) and wait for it to finish starting (about 3 s).</li>
              <li>Hang the bag again. The weight should read the full bag weight.</li>
              <li>Tick the box below and confirm.</li>
            </ol>
            <label className="flex items-start gap-3 text-sm text-ink">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--brand)]" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              I confirm the ESP32 last started with nothing hanging on the load cell, so the reading above is the real supported weight.
            </label>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {!verified && <Button variant="primary" disabled={!checked} onClick={() => run('confirm')}><Scale className="size-4" aria-hidden /> Confirm calibration</Button>}
          {verified && <Button onClick={() => run('revoke')}>Mark as unverified</Button>}
        </div>
        {msg && <p role="status" className={`text-sm font-medium ${msg.ok ? 'text-ok' : 'text-crit'}`}>{msg.text}</p>}
      </div>
    </Card>
  );
}

function FluidSettings() {
  const { bed: b, actions } = useMonitor();
  const [draft, setDraft] = useState(() => toDraft(b.fluid));
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const server = toDraft(b.fluid);
  const dirty = FIELDS.some((k) => String(draft[k]) !== String(server[k]));
  useEffect(() => { if (!dirty) setDraft(toDraft(b.fluid)); }, [JSON.stringify(b.fluid)]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    const patch = {};
    for (const k of FIELDS) {
      if (String(draft[k]) === String(server[k])) continue;
      patch[k] = k === 'fluidName' ? draft[k] : draft[k] === '' ? null : Number(draft[k]);
    }
    setSaving(true); setMsg(null);
    try { await actions.updateBed1(patch); setMsg({ ok: true, text: 'Saved to backend/config.json.' }); } catch (err) { setMsg({ ok: false, text: err.message }); } finally { setSaving(false); }
  };
  const knownWeight = b.weightGrams != null && b.weightDataFresh ? b.weightGrams.toFixed(1) : null;

  return (
    <form onSubmit={save}>
      <Card aria-labelledby="st-fluid">
        <CardHeader id="st-fluid" title="IV bag · BED 01" subtitle="Remaining fluid = (measured weight − empty bag weight) ÷ density. Leave a value empty if it is not known: nothing is estimated without it." />
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <Field label="Empty supported weight (g)" htmlFor="empty" hint={`Weight of the empty bag plus anything else on the hook that was not tared away. Measure it; never guess.${knownWeight ? ` Current reading: ${knownWeight} g.` : ''}`}>
            <input id="empty" type="number" step="0.1" min={0} max={2000} placeholder="Not set" className={inputCls} value={draft.emptyBagWeightG} onChange={set('emptyBagWeightG')} />
          </Field>
          <Field label="Initial fluid volume (mL)" htmlFor="init" hint="Volume in the bag when this infusion started. Used for the percentage.">
            <input id="init" type="number" step="1" min={1} max={5000} placeholder="Not set" className={inputCls} value={draft.initialVolumeMl} onChange={set('initialVolumeMl')} />
          </Field>
          <Field label="Fluid density (g/mL)" htmlFor="dens" hint="About 1.0 for water. An assumption, not a measurement.">
            <input id="dens" type="number" step="0.01" min={0.5} max={2} required className={inputCls} value={draft.fluidDensityGPerMl} onChange={set('fluidDensityGPerMl')} />
          </Field>
          <Field label="Low-fluid alert at (%)" htmlFor="low" hint="Prototype threshold, not clinically validated.">
            <input id="low" type="number" step="1" min={1} max={90} required className={inputCls} value={draft.lowFluidThresholdPercent} onChange={set('lowFluidThresholdPercent')} />
          </Field>
          <Field label="Fluid name" htmlFor="fname">
            <input id="fname" maxLength={40} required className={inputCls} value={draft.fluidName} onChange={set('fluidName')} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line-soft px-6 py-4">
          {msg && <p role="status" className={`mr-auto text-sm font-medium ${msg.ok ? 'text-ok' : 'text-crit'}`}>{msg.text}</p>}
          {dirty && <Button variant="ghost" onClick={() => setDraft(server)}>Discard</Button>}
          <Button variant="primary" type="submit" disabled={!dirty || saving}><Save className="size-4" aria-hidden /> {saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </Card>
    </form>
  );
}

function SessionAndDevices() {
  const { bed: b, isLive } = useMonitor();
  return (
    <Card aria-labelledby="st-session">
      <CardHeader id="st-session" title="Session and devices · BED 01"
        subtitle={`Current session #${b.sessionId}${b.sessionStartedAt ? ` · started ${fmtTime(Date.parse(b.sessionStartedAt))}` : ' · since the backend started'}`} />
      <div className="space-y-4 p-6">
        <div className="flex flex-wrap gap-2">
          <ResetSessionButton variant="primary" />
          <ReconnectButton />
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
          <li><strong>Reset Session</strong> restarts the session drop count, stopped timer, alerts and charts. It never zeroes the weight, never re-tares, never restarts a board, and keeps calibration and fluid settings.</li>
          <li><strong>Reconnect Devices</strong> re-detects both USB boards after unplugging or closing the Arduino IDE Serial Monitor. A connection that is already healthy is left alone.</li>
        </ul>
        {!isLive && <p className="text-sm text-ink-3">Reconnect is unavailable in simulation mode (no USB hardware).</p>}
      </div>
    </Card>
  );
}
