import { describe, expect, it } from 'vitest';
import { bedState, toneForCode } from '../lib/bedState';
import { computeEta } from '../lib/analysis';
import { historyRow } from '../data/api';
import { makeBed, stoppedOver } from './fixtures';

describe('bedState', () => {
  it('maps every backend status to a label and a tone (never colour alone)', () => {
    for (const s of ['NORMAL', 'LOW_FLUID', 'FLOW_STOPPED', 'WAITING', 'DISCONNECTED', 'CALIBRATION_REQUIRED', 'INVALID_MEASUREMENT']) {
      const st = bedState(makeBed(1, { primaryStatus: s, activeAlerts: [] }));
      expect(st.label).toBeTruthy();
      expect(st.tone).toBeTruthy();
    }
  });
  it('reserves the red "stopped" tone for flow stopped', () => {
    expect(bedState(makeBed(1, stoppedOver())).tone).toBe('stopped');
    expect(bedState(makeBed(1, { primaryStatus: 'DISCONNECTED' })).tone).toBe('offline');
    expect(bedState(makeBed(1, { primaryStatus: 'CALIBRATION_REQUIRED' })).tone).toBe('calibration');
    expect(toneForCode('DRIP_SENSOR_DISCONNECTED')).toBe('offline');
  });
  it('no bed data means no status claim', () => {
    expect(bedState(null, { state: 'lost' }).label).toBe('Backend offline');
  });
});

describe('computeEta', () => {
  it('is unavailable without a valid volume (never invented)', () => {
    const bed = makeBed(1, { volumeStatus: 'NOT_CONFIGURED', remainingFluidMl: null, volumeMessage: 'Set it.' });
    expect(computeEta([], bed).state).toBe('unavailable');
  });
  it('is unavailable while flow is stopped', () => {
    expect(computeEta([], makeBed(1, stoppedOver())).state).toBe('unavailable');
  });
  it('estimates from a falling trend', () => {
    const t0 = Date.now();
    const hist = Array.from({ length: 60 }, (_, i) => ({ t: t0 + i * 1000, volumeMl: 400 - i * 0.1 }));
    const eta = computeEta(hist, makeBed(1));
    expect(eta.state).toBe('ok');
    expect(eta.flowMlMin).toBeCloseTo(6, 1);
  });
});

describe('historyRow', () => {
  it('does not record stale values as measurements', () => {
    const row = historyRow(makeBed(1, { weightDataFresh: false, dripDataFresh: false }));
    expect(row.weightG).toBeNull();
    expect(row.totalDrops).toBeNull();
  });
});
