import { forwardRef } from 'react';
import { Ban, ChevronDown, CircleCheck, CircleDashed, FlaskConical, Info, OctagonAlert, Radio, Scale, TriangleAlert, Unplug } from 'lucide-react';

/*
  Type scale (kept deliberately small):
  xs 12 · sm 14 · base 16 (card titles) · xl 20 / 2xl 24 (status) · 4xl+ (key numbers)
  Radius: cards 20px · controls 12px · pills full
*/

export const SEVERITY = {
  ok: { label: 'Normal', icon: CircleCheck, text: 'text-ok', bg: 'bg-ok-soft', ring: 'ring-ok/25', dot: 'bg-ok' },
  info: { label: 'Info', icon: Info, text: 'text-brand', bg: 'bg-brand-soft', ring: 'ring-brand/25', dot: 'bg-brand' },
  warning: { label: 'Warning', icon: TriangleAlert, text: 'text-warn', bg: 'bg-warn-soft', ring: 'ring-warn/30', dot: 'bg-warn' },
  critical: { label: 'Critical', icon: OctagonAlert, text: 'text-crit', bg: 'bg-crit-soft', ring: 'ring-crit/30', dot: 'bg-crit' },
  neutral: { label: 'Pending', icon: CircleDashed, text: 'text-ink-3', bg: 'bg-sunken', ring: 'ring-line', dot: 'bg-ink-3' },
  stopped: { label: 'Flow stopped', icon: Ban, text: 'text-crit', bg: 'bg-crit-soft', ring: 'ring-crit/30', dot: 'bg-crit' },
  idle: { label: 'Not connected', icon: Unplug, text: 'text-demo', bg: 'bg-demo-soft', ring: 'ring-demo/20', dot: 'bg-demo' },
  // Sensor health, not a fluid condition: high-contrast neutral so red stays reserved for stopped flow.
  offline: { label: 'Disconnected', icon: Unplug, text: 'text-ink', bg: 'bg-sunken', ring: 'ring-ink-3/50', dot: 'bg-ink-3' },
  // The weight cannot be trusted (calibration unverified / tare reset / implausible value).
  calibration: { label: 'Calibration', icon: Scale, text: 'text-brand', bg: 'bg-brand-soft', ring: 'ring-brand/30', dot: 'bg-brand' },
};

export function Card({ as: Tag = 'section', className = '', hover = false, children, ...rest }) {
  return (
    <Tag className={`rounded-[20px] border border-line bg-surface shadow-card ${hover ? 'card-hover' : ''} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

export function CardHeader({ title, subtitle, action, id, className = '' }) {
  return (
    <div className={`flex items-center justify-between gap-4 px-6 pt-6 ${className}`}>
      <div className="min-w-0">
        <h2 id={id} className="text-base font-semibold tracking-tight text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-ink-3">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function StatusPill({ severity, label, className = '' }) {
  const s = SEVERITY[severity] ?? SEVERITY.neutral;
  const Icon = s.icon;
  return (
    <span className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset ${s.bg} ${s.text} ${s.ring} ${className}`}>
      <Icon className="size-3.5" aria-hidden />
      {label ?? s.label}
    </span>
  );
}

export function Dot({ severity, pulse = false }) {
  const s = SEVERITY[severity] ?? SEVERITY.neutral;
  return (
    <span className="relative inline-flex size-2 shrink-0" aria-hidden>
      {pulse && <span className={`soft-ping absolute inset-0 rounded-full ${s.dot}`} />}
      <span className={`relative inline-flex size-2 rounded-full ${s.dot}`} />
    </span>
  );
}

export function Skeleton({ className = '', ...rest }) {
  return <div className={`skeleton rounded-xl ${className}`} aria-hidden {...rest} />;
}

export function EmptyState({ icon: Icon, title, body, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center px-6 py-10 text-center ${className}`}>
      {Icon && (
        <span className="grid size-11 place-items-center rounded-full bg-sunken text-ink-3 ring-1 ring-line">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
      <p className="mt-3 text-sm font-medium text-ink">{title}</p>
      {body && <p className="mt-1 max-w-xs text-sm text-ink-3">{body}</p>}
    </div>
  );
}

export function Segmented({ value, onChange, options, label, size = 'md' }) {
  const h = size === 'sm' ? 'h-8 px-3' : 'h-9 px-4';
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl bg-sunken p-1 ring-1 ring-line-soft">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`${h} rounded-lg text-sm font-medium transition-all duration-200 ${
              active ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const Button = forwardRef(function Button({ variant = 'secondary', size = 'md', className = '', children, ...rest }, ref) {
  const variants = {
    primary: 'bg-brand text-surface hover:bg-brand-strong',
    secondary: 'bg-surface text-ink ring-1 ring-inset ring-line hover:bg-sunken',
    ghost: 'text-ink-2 hover:bg-sunken hover:text-ink',
  };
  const sizes = { sm: 'h-9 px-3 text-sm gap-1.5', md: 'h-10 px-4 text-sm gap-2' };
  return (
    <button
      ref={ref}
      type="button"
      className={`inline-flex items-center justify-center rounded-xl font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
});

export function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 text-sm">
      <dt className="text-ink-3">{label}</dt>
      <dd className="num text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

/** Progressive disclosure: secondary detail stays folded until asked for. */
export function Disclosure({ title, hint, children, defaultOpen = false, className = '' }) {
  return (
    <details open={defaultOpen} className={`group rounded-[20px] border border-line bg-surface shadow-card ${className}`}>
      <summary className="flex items-center justify-between gap-4 rounded-[20px] px-6 py-5 transition-colors hover:bg-sunken/60">
        <span className="min-w-0">
          <span className="block text-base font-semibold tracking-tight text-ink">{title}</span>
          {hint && <span className="mt-0.5 block text-sm text-ink-3">{hint}</span>}
        </span>
        <ChevronDown className="chevron size-5 shrink-0 text-ink-3" aria-hidden />
      </summary>
      <div className="border-t border-line-soft">{children}</div>
    </details>
  );
}

/** Data provenance. Always text + icon, never colour alone. */
export function SourceTag({ demo, className = '' }) {
  return demo ? (
    <span className={`inline-flex h-6 items-center gap-1.5 rounded-full bg-demo-soft px-2 text-[11px] font-semibold tracking-wide text-demo ring-1 ring-inset ring-demo/25 ${className}`}>
      <FlaskConical className="size-3" aria-hidden /> SIMULATED
    </span>
  ) : (
    <span className={`inline-flex h-6 items-center gap-1.5 rounded-full bg-ok-soft px-2 text-[11px] font-semibold tracking-wide text-ok ring-1 ring-inset ring-ok/25 ${className}`}>
      <Radio className="size-3" aria-hidden /> LIVE
    </span>
  );
}
