import { useEffect, useId, useRef, useState } from 'react';
import { Cable, LoaderCircle, RotateCcw } from 'lucide-react';
import { useMonitor } from '../../hooks/useMonitor';
import { Button } from '../ui/primitives';

export const RESET_CONFIRM_TEXT =
  'Start a new monitoring session? This will reset session counters and alert history while preserving device connections and weight calibration.';

/** Accessible modal confirmation (Esc and backdrop cancel; focus starts on Cancel). */
export function ConfirmDialog({ title, children, confirmLabel, busy, onConfirm, onCancel }) {
  const titleId = useId();
  const cancelRef = useRef(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="presentation">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={busy ? undefined : onCancel} aria-hidden />
      <div role="alertdialog" aria-modal="true" aria-labelledby={titleId} className="view-enter relative w-full max-w-md rounded-[20px] border border-line bg-surface p-6 shadow-lift">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">{title}</h2>
        <div className="mt-2 text-sm leading-relaxed text-ink-2">{children}</div>
        <div className="mt-6 flex justify-end gap-2">
          <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={onConfirm} disabled={busy}>
            {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Starts a new backend-owned monitoring session after confirmation. */
export function ResetSessionButton({ compact = false, variant = 'secondary', className = '' }) {
  const { actions, notify, ready } = useMonitor();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await actions.resetSession();
      notify(true, 'New monitoring session started. Session counters and history were cleared; devices and calibration were not changed.');
    } catch (e) {
      notify(false, `Session was not reset: ${e.message}`);
    } finally {
      setBusy(false); setOpen(false);
    }
  };
  return (
    <>
      <Button variant={variant} size="sm" disabled={!ready} onClick={() => setOpen(true)} title="Start a new monitoring session" aria-label="Reset Session" className={`${compact ? 'max-lg:w-9 max-lg:px-0' : ''} ${className}`}>
        <RotateCcw className="size-4" aria-hidden />
        <span className={compact ? 'hidden lg:inline' : ''}>Reset Session</span>
      </Button>
      {open && (
        <ConfirmDialog title="Reset Session" confirmLabel="Reset Session" busy={busy} onConfirm={run} onCancel={() => setOpen(false)}>
          <p>{RESET_CONFIRM_TEXT}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** Re-discovers and re-opens the USB devices. Healthy connections are left untouched by the backend. */
export function ReconnectButton({ compact = false, variant = 'secondary', className = '' }) {
  const { actions, notify, ready, isDemo } = useMonitor();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await actions.reconnect();
      notify(r.ok, r.message);
    } catch (e) {
      notify(false, `Reconnect failed: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  const disabled = !ready || busy || isDemo;
  return (
    <Button variant={variant} size="sm" disabled={disabled} onClick={run}
      title={isDemo ? 'No USB hardware in simulation mode' : 'Re-detect and reconnect the ESP32 and Arduino UNO'}
      aria-label="Reconnect Devices" className={`${compact ? 'max-lg:w-9 max-lg:px-0' : ''} ${className}`}>
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Cable className="size-4" aria-hidden />}
      <span className={compact ? 'hidden lg:inline' : ''}>{busy ? 'Reconnecting…' : 'Reconnect Devices'}</span>
    </Button>
  );
}

/** Result of the last session/reconnect action. Stays until dismissed or replaced. */
export function Notice() {
  const { notice, notify } = useMonitor();
  useEffect(() => {
    if (!notice?.ok) return undefined;
    const t = setTimeout(() => notify(null), 8000);
    return () => clearTimeout(t);
  }, [notice, notify]);
  if (!notice) return null;
  return (
    <div className="fixed inset-x-4 bottom-20 z-[55] mx-auto max-w-lg md:bottom-6" role={notice.ok ? 'status' : 'alert'}>
      <div className={`view-enter flex items-start gap-3 rounded-2xl border bg-surface px-4 py-3 text-sm shadow-lift ${notice.ok ? 'border-ok/40' : 'border-crit/40'}`}>
        <p className={`min-w-0 flex-1 ${notice.ok ? 'text-ink' : 'text-crit'}`}>
          <span className="font-semibold">{notice.ok ? 'Done. ' : 'Problem. '}</span>{notice.text}
        </p>
        <button type="button" onClick={() => notify(null)} className="font-medium text-ink-3 hover:text-ink">Dismiss</button>
      </div>
    </div>
  );
}
