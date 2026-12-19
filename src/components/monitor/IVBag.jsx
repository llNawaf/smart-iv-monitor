import { useId } from 'react';
import { clamp } from '../../lib/format';

// Vertical span of the fillable region inside the bag (SVG user units)
const TOP = 66;
const BOTTOM = 318;
const levelY = (pct) => BOTTOM - (clamp(pct, 0, 100) / 100) * (BOTTOM - TOP);

const BAG = 'M66 50 H174 Q198 50 198 74 V270 Q198 292 178 304 L140 326 Q120 336 100 326 L62 304 Q42 292 42 270 V74 Q42 50 66 50 Z';
const WAVE = `M0 0 q20 -3 40 0${' t40 0'.repeat(11)}`;
const EASE = 'transform 1.4s cubic-bezier(0.22, 1, 0.36, 1)';

const v = (name) => ({ fill: `var(--${name})` });
const stop = (name) => ({ stopColor: `var(--${name})` });

/**
 * Hanging IV bag that fills/empties with the measured level.
 * Colours come from theme tokens, so it reads correctly in light and dark mode.
 * tone: 'normal' | 'low' (soft amber) | 'fault' (muted, disabled look)
 */
export function IVBag({ percent, dripRate, lowThreshold, tone = 'normal', className = '' }) {
  const uid = useId().replace(/:/g, '');
  const pct = percent ?? 0;
  const y = levelY(pct);
  const lowY = levelY(lowThreshold);
  const dropSeconds = tone !== 'fault' && dripRate > 0 ? clamp(60 / dripRate, 0.6, 4) : null;

  return (
    <svg
      viewBox="20 0 200 440"
      className={className}
      role="img"
      aria-label={`IV bag ${percent == null ? 'level unknown' : `${Math.round(pct)} percent full`}${dripRate > 0 ? `, ${dripRate} drops per minute` : ', no drips'}`}
    >
      <defs>
        <clipPath id={`bag-${uid}`}><path d={BAG} /></clipPath>
        <clipPath id={`chamber-${uid}`}><rect x="102" y="344" width="36" height="58" rx="9" /></clipPath>
        <linearGradient id={`fluid-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={stop(`fluid-${tone}-1`)} />
          <stop offset="40%" style={stop(`fluid-${tone}-2`)} />
          <stop offset="100%" style={stop(`fluid-${tone}-3`)} />
        </linearGradient>
        <linearGradient id={`plastic-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" style={stop('bag-plastic-1')} />
          <stop offset="50%" style={stop('bag-plastic-2')} />
          <stop offset="100%" style={stop('bag-plastic-1')} />
        </linearGradient>
        <linearGradient id={`sheen-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff" stopOpacity="0" />
          <stop offset="50%" stopColor="#fff" style={{ stopOpacity: 'var(--bag-sheen)' }} />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`glow-${uid}`} cx="50%" cy="45%" r="50%">
          <stop offset="0%" style={stop('bag-glow')} />
          <stop offset="100%" style={stop('bag-glow')} stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="120" cy="200" rx="110" ry="190" fill={`url(#glow-${uid})`} />

      {/* Hanger */}
      <circle cx="120" cy="18" r="9" fill="none" strokeWidth="3" style={{ stroke: 'var(--bag-hook)' }} />
      <path d="M106 28 h28 a6 6 0 0 1 6 6 v18 h-40 v-18 a6 6 0 0 1 6 -6z" strokeWidth="1.5" style={{ ...v('bag-plastic-1'), stroke: 'var(--bag-stroke)' }} />
      <circle cx="120" cy="35" r="3.5" strokeWidth="1.5" style={{ fill: 'var(--canvas)', stroke: 'var(--bag-stroke)' }} />

      {/* Bag body + fluid */}
      <path d={BAG} fill={`url(#plastic-${uid})`} />
      <g clipPath={`url(#bag-${uid})`}>
        <g style={{ transform: `translateY(${y}px)`, transition: EASE }}>
          <g className="iv-wave">
            <path d={`${WAVE} V400 H0 Z`} fill={`url(#fluid-${uid})`} />
            <path d={WAVE} fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.5" />
          </g>
        </g>

        {/* Low-threshold line */}
        <line x1="44" x2="196" y1={lowY} y2={lowY} strokeDasharray="2 5" strokeLinecap="round" strokeWidth="1.5" style={{ stroke: 'var(--warn)' }} strokeOpacity="0.55">
          <title>Low-fluid threshold {lowThreshold}%</title>
        </line>

        {/* Graduations — quarter marks only */}
        {[0.25, 0.5, 0.75].map((f) => {
          const ty = BOTTOM - f * (BOTTOM - TOP);
          return <line key={f} x1={f === 0.5 ? 180 : 186} x2="198" y1={ty} y2={ty} strokeWidth="1.25" style={{ stroke: 'var(--bag-tick)' }} strokeOpacity="0.45" />;
        })}

        {/* Label — illustrative only, no text */}
        <g transform="translate(70 104)" opacity="0.9">
          <rect width="64" height="40" rx="6" style={{ fill: 'var(--bag-plastic-2)', stroke: 'var(--bag-stroke)' }} strokeOpacity="0.6" />
          <rect x="10" y="11" width="30" height="4" rx="2" style={v('brand')} opacity="0.75" />
          <rect x="10" y="21" width="44" height="3" rx="1.5" style={v('bag-tick')} opacity="0.35" />
          <rect x="10" y="29" width="22" height="3" rx="1.5" style={v('bag-tick')} opacity="0.35" />
        </g>

        <rect x="52" y="64" width="14" height="220" rx="7" fill={`url(#sheen-${uid})`} />
      </g>
      <path d={BAG} fill="none" strokeWidth="2" style={{ stroke: 'var(--bag-stroke)' }} />

      {/* Port + drip chamber */}
      <rect x="112" y="324" width="16" height="22" rx="3" strokeWidth="1.5" style={{ ...v('bag-plastic-1'), stroke: 'var(--bag-stroke)' }} />
      <rect x="102" y="344" width="36" height="58" rx="9" strokeWidth="2" style={{ ...v('bag-plastic-2'), stroke: 'var(--bag-stroke)' }} />
      <g clipPath={`url(#chamber-${uid})`}>
        {pct > 0 && <rect x="100" y="384" width="40" height="20" style={v(`fluid-${tone}-2`)} opacity="0.8" />}
        <rect x="106" y="348" width="5" height="48" rx="2.5" fill="#fff" opacity="0.35" />
      </g>
      {dropSeconds && (
        <path
          className="iv-drop"
          style={{ animationDuration: `${dropSeconds}s`, ...v(`fluid-${tone}-2`) }}
          d="M120 352 C123 357 125 360 125 363 a5 5 0 0 1 -10 0 C115 360 117 357 120 352Z"
        />
      )}

      {/* Tubing */}
      <path d="M120 402 V440" strokeWidth="4" strokeLinecap="round" style={{ stroke: 'var(--bag-stroke)' }} />
    </svg>
  );
}
