/**
 * Maps the backend's primaryStatus onto what a bed card shows.
 * `tone` indexes SEVERITY (components/ui/primitives.jsx), which supplies the icon and
 * colour, so every state is told apart by label + icon + colour together.
 *
 *   FLOW_STOPPED          stopped      red — the only red state
 *   LOW_FLUID             warning      amber
 *   NORMAL                ok           green
 *   DISCONNECTED          offline      neutral, unplug icon (sensor health, not a fluid condition)
 *   CALIBRATION_REQUIRED  calibration  blue, scale icon (weight cannot be trusted)
 *   INVALID_MEASUREMENT   calibration  blue, scale icon
 *   WAITING               neutral      grey, dashed icon
 */
export const STATUS_META = {
  NORMAL: { tone: 'ok', label: 'Normal', action: null },
  LOW_FLUID: { tone: 'warning', label: 'Low fluid', action: 'Prepare a replacement bag.' },
  FLOW_STOPPED: { tone: 'stopped', label: 'Flow stopped', action: 'Check the line, clamp and bag.' },
  WAITING: { tone: 'neutral', label: 'Waiting for first drop', action: 'Start the drip to begin flow monitoring.' },
  DISCONNECTED: { tone: 'offline', label: 'Sensor disconnected', action: 'Check the USB cable and that the device is powered.' },
  CALIBRATION_REQUIRED: { tone: 'calibration', label: 'Calibration required', action: 'Confirm the weight calibration in Settings.' },
  INVALID_MEASUREMENT: { tone: 'calibration', label: 'Invalid measurement', action: 'Check the load cell, its tare and the empty-bag setting.' },
};

/** Tone for an individual alert or event code. */
export function toneForCode(code) {
  if (!code) return 'info';
  if (code === 'FLOW_STOPPED') return 'stopped';
  if (code === 'LOW_FLUID') return 'warning';
  if (code === 'WAITING') return 'neutral';
  if (code === 'CALIBRATION_REQUIRED' || code === 'INVALID_MEASUREMENT') return 'calibration';
  if (code.includes('DISCONNECTED') || code.includes('NO_DATA')) return 'offline';
  return 'info';
}

export function bedState(bed, link) {
  if (!bed) {
    const lost = link?.state === 'lost';
    return {
      key: 'nodata', tone: 'offline', label: lost ? 'Backend offline' : 'Connecting',
      detail: lost ? 'The dashboard cannot reach the local backend. No current readings.' : 'Connecting to the local backend…',
      action: lost ? 'Start the backend (./start.sh) and keep this page open.' : null,
    };
  }
  const meta = STATUS_META[bed.primaryStatus] ?? STATUS_META.WAITING;
  const top = bed.activeAlerts.find((a) => a.status === bed.primaryStatus);
  return {
    key: bed.primaryStatus,
    tone: meta.tone,
    label: meta.label,
    detail: top?.message ?? (bed.primaryStatus === 'NORMAL' ? 'All readings are fresh and within range.' : ''),
    action: meta.action,
  };
}
