import { Cpu, ScanLine } from 'lucide-react';

const SEV = { OK: 'ok', DISCONNECTED: 'offline', STALE: 'offline', NO_DATA: 'neutral' };
const LABEL = {
  OK: 'OK', DISCONNECTED: 'Disconnected', STALE: 'Stale data', NO_DATA: 'No data',
  FROZEN: 'Not updating', IMPLAUSIBLE: 'Implausible', TARE_RESET: 'Tare reset', CALIBRATION_UNVERIFIED: 'Unverified',
};

/**
 * Health of the two microcontrollers of a bed, straight from the backend snapshot.
 * Returns [{ id, name, part, icon, severity, state, message, lastAt, value, port }]
 */
export function deviceHealth({ bed: b }) {
  if (!b) return [];
  const ms = (iso) => (iso ? Date.parse(iso) : null);
  return [
    {
      id: 'esp32', name: 'ESP32 · Load cell + HX711', short: 'Weight', part: 'Measures supported weight', icon: Cpu,
      severity: SEV[b.weightStatus] ?? 'calibration',
      state: LABEL[b.weightStatus] ?? b.weightStatus,
      message: b.weightMessage,
      lastAt: ms(b.devices.esp32.lastLineAt),
      value: b.weightGrams != null ? `${b.weightGrams.toFixed(2)} g` : '—',
      port: b.devices.esp32.port,
      dev: b.devices.esp32,
    },
    {
      id: 'arduino', name: 'Arduino UNO · Laser + LDR', short: 'Drips', part: 'Counts drops on D7', icon: ScanLine,
      severity: SEV[b.dripStatus] ?? 'neutral',
      state: LABEL[b.dripStatus] ?? b.dripStatus,
      message: b.dripMessage,
      lastAt: ms(b.devices.arduino.lastLineAt),
      value: b.lastReportedFlowStatus ? `${b.lastReportedFlowStatus} · ${b.deviceDropCount ?? '—'} drops` : '—',
      port: b.devices.arduino.port,
      dev: b.devices.arduino,
    },
  ];
}
