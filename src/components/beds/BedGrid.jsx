import { useEffect, useRef, useState } from 'react';
import { motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from 'motion/react';
import { BedSingle } from 'lucide-react';
import { useReducedMotion } from '../../hooks/utils';
import { fmtClock12, fmtElapsed, fmtNum, splitDuration } from '../../lib/format';
import { toneForCode } from '../../lib/bedState';
import { SEVERITY, SourceTag } from '../ui/primitives';

// Dock tuning for wide cards: peak growth 3.5% ≈ 10 px per side on a 550 px card, and the
// nearest neighbour reaches ~1.2% (≈ 3 px), keeping both well inside the 24 px gutter.
const MAX_SCALE = 0.035;
const MAX_LIFT = 8;
const REACH = 1.8; // influence radius, in card-sizes
const SPRING = { stiffness: 320, damping: 28, mass: 0.6 };

// Status tint: the whole card carries its state, not just the badge.
const TINT = {
  ok: 'ok',
  warning: 'warn',
  critical: 'crit',
  stopped: 'crit',
  neutral: 'demo',
  idle: 'demo',
  offline: 'demo',
  calibration: 'brand',
};

function useFinePointer() {
  const q = '(hover: hover) and (pointer: fine)';
  const [fine, setFine] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setFine(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return fine;
}

/** 2×2 grid of wide bed cards with a macOS-Dock-style proximity magnification. */
export function BedGrid({ beds }) {
  const mx = useMotionValue(Infinity);
  const my = useMotionValue(Infinity);
  const reduced = useReducedMotion();
  const fine = useFinePointer();
  const magnify = fine && !reduced;

  return (
    <ul
      className="grid gap-6 py-2 lg:grid-cols-2"
      onPointerMove={(e) => { if (e.pointerType === 'mouse') { mx.set(e.clientX); my.set(e.clientY); } }}
      onPointerLeave={() => { mx.set(Infinity); my.set(Infinity); }}
    >
      {beds.map((bed) => (
        <BedCard key={bed.id} bed={bed} mx={mx} my={my} magnify={magnify} />
      ))}
    </ul>
  );
}

function BedCard({ bed, mx, my, magnify }) {
  // Measure the untransformed <li>, so the card's own scale never feeds back into the distance.
  const slot = useRef(null);
  const focused = useMotionValue(0);

  const proximity = useTransform([mx, my, focused], ([x, y, f]) => {
    if (!magnify) return 0;
    let p = 0;
    if (slot.current && Number.isFinite(x)) {
      const r = slot.current.getBoundingClientRect();
      const d = Math.hypot((x - (r.left + r.width / 2)) / r.width, (y - (r.top + r.height / 2)) / r.height);
      p = Math.cos((Math.min(d / REACH, 1) * Math.PI) / 2) ** 2; // smooth bell falloff
    }
    return Math.max(p, f * 0.7);
  });
  const p = useSpring(proximity, SPRING);
  const scale = useTransform(p, (v) => 1 + v * MAX_SCALE);
  const y = useTransform(p, (v) => -v * MAX_LIFT);
  const glowPct = useTransform(p, (v) => Math.round(v * 40));
  const shadowY = useTransform(p, (v) => 6 + v * 20);
  const boxShadow = useMotionTemplate`0 ${shadowY}px 52px -20px color-mix(in srgb, var(--brand) ${glowPct}%, transparent)`;
  const zIndex = useTransform(p, (v) => (v > 0.4 ? 2 : 1));

  const b = bed.bed;
  const tone = bed.state.tone;
  const s = SEVERITY[tone];
  const Icon = s.icon;
  const tint = TINT[tone] ?? 'demo';
  const metric = metricText(bed);
  const urgent = bed.connected && tone === 'stopped';
  // Every other active condition stays visible next to the primary one.
  const secondary = b ? b.activeAlerts.filter((a) => a.status && a.status !== b.primaryStatus) : [];

  return (
    <li ref={slot} className="relative">
      <motion.a
        href={`#/bed/${bed.id}`}
        style={{
          scale, y, boxShadow, zIndex,
          backgroundImage: bed.connected
            ? `linear-gradient(115deg, var(--${tint}-soft) 0%, var(--surface) 72%)`
            : 'linear-gradient(115deg, var(--demo-soft) 0%, var(--sunken) 80%)',
          borderColor: `color-mix(in srgb, var(--${tint}) ${bed.connected ? 28 : 16}%, var(--line))`,
        }}
        onFocus={() => focused.set(1)}
        onBlur={() => focused.set(0)}
        aria-label={`Bed ${bed.id}. ${bed.isDemo ? 'Simulated data' : bed.isLive ? 'Live data' : 'No data'}. ${bed.state.label}. ${secondary.map((a) => `Also: ${a.title}.`).join(' ')} ${metric.aria}`}
        className="group flex min-h-[200px] flex-col rounded-[24px] border p-6 transition-[filter] duration-300 will-change-transform focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand active:brightness-95 sm:p-7"
      >
        <div className="flex flex-1 items-stretch justify-between gap-5">
          <div className="flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold tracking-[0.18em] text-ink-2">
                BED <span className="num text-ink">{bed.id}</span>
              </p>
              {bed.connected && <SourceTag demo={bed.isDemo} />}
            </div>
            <span
              className={`grid size-16 place-items-center rounded-[20px] ring-1 ring-inset sm:size-20 ${
                bed.connected ? `${s.bg} ${s.text} ${s.ring}` : 'bg-surface/50 text-ink-3 ring-line'
              }`}
            >
              <BedSingle className="size-9 sm:size-11" strokeWidth={1.5} aria-hidden />
            </span>
          </div>

          <div className="flex min-w-0 flex-col items-end justify-between gap-3 text-right">
            <div className="flex flex-col items-end gap-1.5">
              {/* attention-pulse is disabled by the reduced-motion rule in index.css */}
              <span className={`inline-flex min-h-9 items-center gap-2 rounded-full px-3.5 py-1 text-sm font-semibold ring-1 ring-inset ${s.bg} ${s.text} ${s.ring} ${urgent ? 'attention-pulse' : ''}`}>
                <Icon className="size-4 shrink-0" aria-hidden />
                {bed.state.label}
              </span>
              {secondary.map((a) => {
                const t = SEVERITY[toneForCode(a.code)];
                const AIcon = t.icon;
                return (
                  <span key={a.code} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${t.bg} ${t.text} ${t.ring}`}>
                    <AIcon className="size-3.5 shrink-0" aria-hidden /> Also: {a.title}
                  </span>
                );
              })}
            </div>
            <div>
              <p className={`text-xs ${metric.alert ? 'font-medium text-crit' : 'text-ink-3'}`}>{metric.label}</p>
              <p className={`num mt-1 whitespace-nowrap text-4xl font-semibold leading-none tracking-tight lg:text-[42px] ${metric.alert ? 'text-crit' : metric.muted ? 'text-ink-3' : 'text-ink'}`}>
                {metric.value}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5">
          {tone === 'stopped' ? (
            <div className="h-1.5 rounded-full border border-dashed border-crit/50" aria-hidden />
          ) : b?.remainingPercentage != null ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-line-soft" aria-hidden>
              <div
                className={`h-full rounded-full transition-[width] duration-1000 ease-out ${tone === 'warning' ? 'bg-warn' : 'bg-brand'}`}
                style={{ width: `${b.remainingPercentage}%` }}
              />
            </div>
          ) : (
            <div className="h-1.5 rounded-full border border-dashed border-line" aria-hidden />
          )}
          <p className="num mt-2 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs text-ink-3">
            <span>{footnote(bed)}</span>
            {tone === 'stopped' && b?.stoppedSince && <span className="whitespace-nowrap">Stopped at {fmtClock12(Date.parse(b.stoppedSince))}</span>}
          </p>
        </div>
      </motion.a>
    </li>
  );
}

function footnote(bed) {
  const b = bed.bed;
  if (!b) return bed.state.detail;
  const parts = [];
  if (b.flowStatus) parts.push(b.flowStatus === 'FLOW STOPPED' ? 'Flow stopped' : b.flowStatus === 'FLOWING' ? 'Flowing' : 'Waiting');
  if (b.totalDrops != null && b.dripDataFresh) parts.push(`${b.totalDrops} drops`);
  if (b.remainingFluidMl != null) parts.push(`${fmtNum(b.remainingFluidMl)} mL left`);
  else if (b.weightGrams != null && b.weightDataFresh) parts.push(`${b.weightGrams.toFixed(1)} g measured`);
  return parts.join(' · ') || bed.state.detail;
}

/** The one big number on the card, chosen by state. Never shows a value the backend did not validate. */
function metricText(bed) {
  const b = bed.bed;
  if (!b) return { label: 'No current data', value: '—', muted: true, aria: 'No current data.' };
  if (b.primaryStatus === 'FLOW_STOPPED' && b.stoppedSince) {
    const ms = bed.now - Date.parse(b.stoppedSince);
    const secs = Math.max(0, Math.floor(ms / 1000));
    return { label: 'Stopped for', value: fmtElapsed(ms), alert: true, aria: `Stopped for ${Math.floor(secs / 60)} minutes ${secs % 60} seconds.` };
  }
  if (bed.eta?.state === 'ok') {
    const { h, m } = splitDuration(bed.eta.minutes);
    return { label: 'IV time remaining (estimate)', value: `${h}h ${String(m).padStart(2, '0')}m`, aria: `About ${h} hours ${m} minutes remaining.` };
  }
  if (b.remainingPercentage != null) {
    return { label: 'Remaining fluid', value: `${Math.round(b.remainingPercentage)}%`, aria: `${Math.round(b.remainingPercentage)} percent remaining.` };
  }
  if (b.dripRate != null) {
    return { label: 'Drip rate · drops/min', value: fmtNum(b.dripRate, 1), aria: `${b.dripRate} drops per minute.` };
  }
  return { label: 'Remaining fluid', value: '—', muted: true, aria: 'Remaining fluid unavailable.' };
}
