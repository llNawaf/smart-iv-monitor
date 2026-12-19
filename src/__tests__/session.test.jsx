import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitorProvider } from '../hooks/useMonitor';
import { Notice, ReconnectButton, ResetSessionButton, RESET_CONFIRM_TEXT } from '../components/monitor/SessionControls';
import { makeBed, snapshot } from './fixtures';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let state, calls, reconnectResult, root, el;
beforeEach(() => {
  calls = [];
  state = snapshot([makeBed(1, { totalDrops: 406, sessionDrops: 406 })]);
  reconnectResult = { ok: true, message: 'Both devices are connected and sending data.' };
  window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const method = opts.method ?? 'GET';
    calls.push(`${method} ${url}`);
    let body = state;
    if (url.includes('/history')) body = { history: [] };
    else if (url.includes('/events')) body = { events: [] };
    else if (url.includes('/session/reset')) {
      state = snapshot([makeBed(1, { totalDrops: 0, sessionDrops: 0, sessionId: 2 })]);
      body = { sessionId: 2, bed: state.beds[0] };
    } else if (url.includes('/devices/reconnect')) body = reconnectResult;
    return { ok: true, status: 200, json: async () => body };
  });
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

const tick = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
const btn = (label) => [...document.body.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent.trim() === label);
const click = async (b) => { await act(async () => b.dispatchEvent(new MouseEvent('click', { bubbles: true }))); await tick(30); };
const mount = async () => {
  await act(async () => root.render(<MonitorProvider><ResetSessionButton /><ReconnectButton /><Notice /></MonitorProvider>));
  await tick(50);
};

describe('Reset Session', () => {
  it('asks for confirmation and does nothing when cancelled', async () => {
    await mount();
    await click(btn('Reset Session'));
    expect(document.body.textContent).toContain(RESET_CONFIRM_TEXT);
    await click(btn('Cancel'));
    expect(calls.some((c) => c.includes('/session/reset'))).toBe(false);
    expect(document.body.textContent).not.toContain(RESET_CONFIRM_TEXT);
  });

  it('calls the backend (not a cosmetic reset) and reports success', async () => {
    await mount();
    await click(btn('Reset Session'));
    const confirm = [...document.body.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent.includes('Reset Session'));
    await click(confirm);
    expect(calls).toContain('POST /api/beds/1/session/reset');
    expect(document.body.textContent).toContain('New monitoring session started');
    expect(document.body.textContent).toContain('calibration were not changed');
  });
});

describe('Reconnect Devices', () => {
  it('shows the backend result', async () => {
    await mount();
    await click(btn('Reconnect Devices'));
    expect(calls).toContain('POST /api/devices/reconnect');
    expect(document.body.textContent).toContain('Both devices are connected');
  });

  it('shows a failure honestly', async () => {
    reconnectResult = { ok: false, message: 'ESP32 is busy, held by serial-monitor (pid 5531).' };
    await mount();
    await click(btn('Reconnect Devices'));
    expect(document.body.textContent).toContain('Problem.');
    expect(document.body.textContent).toContain('held by serial-monitor');
  });

  it('is disabled in simulation mode', async () => {
    state = snapshot([makeBed(1, { dataMode: 'SIMULATION' })]);
    await mount();
    expect(btn('Reconnect Devices').disabled).toBe(true);
  });
});
