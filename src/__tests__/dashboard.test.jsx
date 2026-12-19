import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitorProvider } from '../hooks/useMonitor';
import Beds from '../views/Beds';
import { makeBed, snapshot, stoppedOver } from './fixtures';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let state;
let down = false;
function mockFetch() {
  globalThis.fetch = vi.fn(async (url) => {
    if (down) throw new TypeError('Failed to fetch');
    const body = url.includes('/history') ? { history: [] } : url.includes('/events') ? { events: [] } : state;
    return { ok: true, status: 200, json: async () => body };
  });
}

let root, el;
beforeEach(() => {
  down = false;
  window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  mockFetch();
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
});

const tick = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
const text = () => el.textContent;
const cards = () => [...el.querySelectorAll('a[href^="#/bed/"]')];
const tagged = (word) => cards().filter((c) => c.textContent.includes(word)).length;

describe('dashboard', () => {
  it('updates when the API state changes, without a reload', async () => {
    state = snapshot([makeBed(1), makeBed(2), makeBed(3), makeBed(4)]);
    await act(async () => root.render(<MonitorProvider><Beds /></MonitorProvider>));
    await tick(50);
    expect(text()).toContain('No beds need attention');

    state = snapshot([makeBed(1, stoppedOver()), makeBed(2), makeBed(3), makeBed(4)]);
    await tick(1200); // one poll interval
    expect(text()).toContain('Flow stopped');
    expect(text()).toContain('Stopped for');
    expect(text()).toContain('Also: Low fluid'); // simultaneous alert stays visible
    expect(text()).toMatch(/1 bed needs attention: Bed 01/);
  });

  it('labels the live bed and every simulated bed', async () => {
    state = snapshot([makeBed(1), makeBed(2), makeBed(3), makeBed(4)]);
    await act(async () => root.render(<MonitorProvider><Beds /></MonitorProvider>));
    await tick(50);
    expect(cards()).toHaveLength(4);
    expect(tagged('SIMULATED')).toBe(3);
    expect(tagged('LIVE')).toBe(1);
    expect(cards()[0].textContent).toContain('LIVE');
    expect(text()).toContain('1 live · 3 simulated');
  });

  it('shows no values at all when the backend is unreachable (no silent simulation)', async () => {
    down = true;
    await act(async () => root.render(<MonitorProvider><Beds /></MonitorProvider>));
    await tick(50);
    expect(text()).toContain('0 live · 0 simulated');
    expect(text()).not.toMatch(/\d+%/);
    expect(tagged('SIMULATED') + tagged('LIVE')).toBe(0);
    expect(tagged('Backend offline')).toBe(4);
  });

  it('never shows a remaining-fluid figure the backend did not provide', async () => {
    state = snapshot([
      makeBed(1, { remainingFluidMl: null, remainingPercentage: null, volumeStatus: 'UNAVAILABLE', dripRate: null,
        primaryStatus: 'CALIBRATION_REQUIRED', calibrationState: 'TARE_RESET', weightGrams: 0.07,
        activeAlerts: [{ code: 'CALIBRATION_REQUIRED', status: 'CALIBRATION_REQUIRED', severity: 'fault', title: 'Weight calibration required', message: 'Tare reset.' }] }),
    ]);
    await act(async () => root.render(<MonitorProvider><Beds /></MonitorProvider>));
    await tick(50);
    const card = el.querySelector('a[href="#/bed/01"]');
    expect(card.textContent).toContain('Calibration required');
    expect(card.textContent).not.toMatch(/\d+%/);
    expect(card.textContent).not.toContain('Low fluid');
  });
});
