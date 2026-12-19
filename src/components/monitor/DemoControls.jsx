import { useState } from 'react';
import { useMonitor } from '../../hooks/useMonitor';
import { Segmented } from '../ui/primitives';

// Each button changes what the simulated devices *print*; the backend then detects the
// state with the same rules it uses for the real hardware.
const ORDER = ['normal', 'low_fluid', 'flow_stopped', 'resume', 'waiting', 'weight_disconnected', 'drip_disconnected', 'stale', 'invalid_calibration', 'reset'];

/** Simulation controls for the bed in scope. Rendered only for SIMULATED beds. */
export function SimControls() {
  const { bed: b, n, actions, mode } = useMonitor();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const labels = b?.simulation ? SIM_LABELS : {};
  const run = async (body) => {
    setBusy(true); setError(null);
    try { await actions.simulate(n, body); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  if (!b?.simulation) return <p className="text-sm text-ink-3">This bed shows live hardware data. Simulation controls are disabled.</p>;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium">Situation</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {ORDER.map((key) => (
            <button
              key={key}
              type="button"
              disabled={busy}
              aria-pressed={b.simulation.scenario === key}
              onClick={() => run({ scenario: key })}
              className={`h-9 rounded-full px-4 text-sm font-medium transition-colors disabled:opacity-60 ${
                b.simulation.scenario === key ? 'bg-ink text-surface' : 'text-ink-2 ring-1 ring-line hover:bg-sunken hover:text-ink'
              }`}
            >
              {labels[key]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-sm font-medium">Drain speed</p>
        <div className="mt-2">
          <Segmented
            size="sm" label="Simulation speed" value={b.simulation.speed}
            onChange={(v) => run({ speed: v })}
            options={[{ value: 1, label: '1×' }, { value: 10, label: '10×' }, { value: 60, label: '60×' }]}
          />
        </div>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-crit">{error}</p>}
      <p className="text-xs text-ink-3">
        Affects this simulated bed only{mode === 'LIVE' ? ', never the live BED 01' : ''}. States are detected by the same backend rules used for the real sensors.
      </p>
    </div>
  );
}

const SIM_LABELS = {
  normal: 'Normal', low_fluid: 'Low fluid', flow_stopped: 'Stop flow', resume: 'Resume flow', waiting: 'UNO restart (waiting)',
  weight_disconnected: 'Unplug ESP32', drip_disconnected: 'Unplug UNO', stale: 'Stale data', invalid_calibration: 'ESP32 restart (tare reset)',
  reset: 'Reset',
};
