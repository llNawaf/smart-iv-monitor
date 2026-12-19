import { useId, useRef } from 'react';

/**
 * Accessible tabs (WAI-ARIA pattern): Left/Right/Home/End move between tabs,
 * only the active panel is rendered.
 */
export function Tabs({ tabs, value, onChange, label }) {
  const uid = useId().replace(/:/g, '');
  const refs = useRef({});
  const idx = tabs.findIndex((t) => t.id === value);

  const onKeyDown = (e) => {
    const moves = { ArrowRight: idx + 1, ArrowLeft: idx - 1, Home: 0, End: tabs.length - 1 };
    if (!(e.key in moves)) return;
    e.preventDefault();
    const next = tabs[(moves[e.key] + tabs.length) % tabs.length];
    onChange(next.id);
    refs.current[next.id]?.focus();
  };

  const active = tabs[idx] ?? tabs[0];

  return (
    <div>
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-line pb-px" data-lenis-prevent>
        {tabs.map((t) => {
          const selected = t.id === active.id;
          return (
            <button
              key={t.id}
              ref={(el) => { refs.current[t.id] = el; }}
              type="button"
              role="tab"
              id={`${uid}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${uid}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(t.id)}
              className={`relative -mb-px inline-flex h-11 shrink-0 items-center gap-2 rounded-t-xl px-4 text-sm font-medium transition-colors ${
                selected ? 'text-ink' : 'text-ink-3 hover:text-ink'
              }`}
            >
              {t.icon && <t.icon className="size-4" aria-hidden />}
              {t.label}
              {t.badge > 0 && <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-crit px-1.5 text-[11px] font-semibold text-surface">{t.badge}</span>}
              <span className={`absolute inset-x-3 bottom-0 h-0.5 rounded-full transition-colors ${selected ? 'bg-brand' : 'bg-transparent'}`} aria-hidden />
            </button>
          );
        })}
      </div>
      <div key={active.id} role="tabpanel" id={`${uid}-panel-${active.id}`} aria-labelledby={`${uid}-tab-${active.id}`} tabIndex={0} className="view-enter pt-6 focus-visible:outline-offset-4">
        {active.render()}
      </div>
    </div>
  );
}
