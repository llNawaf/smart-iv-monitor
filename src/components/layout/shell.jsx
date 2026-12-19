import { useCallback, useId, useState } from 'react';
import {
  BedDouble, Bell, BellRing, Cpu, FlaskConical, LoaderCircle, Moon, Radio, Settings2, ShieldCheck, Sun, Unplug,
} from 'lucide-react';
import { useBeds } from '../../hooks/useBeds';
import { useMonitor } from '../../hooks/useMonitor';
import { useTheme } from '../../hooks/useTheme';
import { useDismiss } from '../../hooks/utils';
import { fmtDate, fmtTime } from '../../lib/format';
import { AlertItem } from '../monitor/AlertItem';
import { Notice, ReconnectButton, ResetSessionButton } from '../monitor/SessionControls';
import { EmptyState } from '../ui/primitives';

export const NAV = [
  { id: 'beds', label: 'Beds', icon: BedDouble },
  { id: 'alerts', label: 'Alerts', icon: BellRing },
  { id: 'devices', label: 'Device Status', short: 'Devices', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

/** Nav section a route belongs to: "bed/01" -> "beds". */
export const section = (route) => (route.startsWith('bed/') ? 'beds' : route);

export function LogoMark({ className = 'size-9' }) {
  const gid = `logo-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3A6CBD" />
          <stop offset="100%" stopColor="#1B3A6E" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="11" fill={`url(#${gid})`} />
      <path d="M18 7.5c4.6 5.6 7.6 9.5 7.6 13.3a7.6 7.6 0 0 1-15.2 0c0-3.8 3-7.7 7.6-13.3z" fill="#fff" />
      <path d="M18 16.8v7.2M14.4 20.4h7.2" stroke="#2A5BA8" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function NavLink({ item, active, navigate, badge }) {
  const Icon = item.icon;
  return (
    <a
      href={`#/${item.id}`}
      onClick={(e) => { e.preventDefault(); navigate(item.id); }}
      aria-current={active ? 'page' : undefined}
      title={item.label}
      className={`group relative flex h-11 items-center justify-center gap-3 rounded-xl px-3 text-sm font-medium transition-all duration-200 xl:justify-start ${
        active ? 'bg-surface text-ink shadow-card ring-1 ring-line-soft' : 'text-ink-3 hover:bg-surface/60 hover:text-ink'
      }`}
    >
      <Icon className={`size-[18px] shrink-0 ${active ? 'text-brand' : ''}`} aria-hidden />
      <span className="sr-only xl:not-sr-only">{item.label}</span>
      {badge > 0 && (
        <span className="num absolute right-1.5 top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-crit px-1.5 text-[11px] font-semibold text-surface xl:static xl:ml-auto">
          {badge}
        </span>
      )}
    </a>
  );
}

export function Sidebar({ route, navigate }) {
  const { unread, prefs, mode } = useMonitor();
  const beds = useBeds();
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col border-r border-line-soft bg-canvas md:flex xl:w-60">
      <div className="flex h-20 items-center justify-center gap-3 px-5 xl:justify-start">
        <LogoMark />
        <div className="hidden leading-tight xl:block">
          <p className="text-[15px] font-semibold tracking-tight">IV Monitor</p>
          <p className="text-xs text-ink-3">Smart IV Monitoring</p>
        </div>
      </div>

      <nav aria-label="Main" className="flex-1 px-3 pt-4">
        <ul className="space-y-1.5">
          {NAV.map((item) => (
            <li key={item.id}>
              <NavLink item={item} active={section(route) === item.id} navigate={navigate} badge={item.id === 'alerts' ? unread : 0} />
            </li>
          ))}
        </ul>
      </nav>

      <div className="hidden px-6 pb-6 xl:block">
        <p className="text-sm font-medium text-ink">{prefs.bedLabel}</p>
        <p className="text-xs text-ink-3">
          {beds.filter((b) => b.isLive).length} live · {beds.filter((b) => b.isDemo).length} simulated{mode ? ` · ${mode.toLowerCase()} mode` : ''}
        </p>
        <p className="mt-4 flex gap-2 text-xs leading-relaxed text-ink-3">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Educational prototype, not a clinical device.
        </p>
      </div>
    </aside>
  );
}

export function MobileNav({ route, navigate }) {
  const { unread } = useMonitor();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul className="grid grid-cols-4">
        {NAV.map((item) => {
          const active = section(route) === item.id;
          const Icon = item.icon;
          return (
            <li key={item.id}>
              <a
                href={`#/${item.id}`}
                onClick={(e) => { e.preventDefault(); navigate(item.id); }}
                aria-current={active ? 'page' : undefined}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${active ? 'text-brand' : 'text-ink-3'}`}
              >
                <span className="relative">
                  <Icon className="size-5" aria-hidden />
                  {item.id === 'alerts' && unread > 0 && (
                    <span className="absolute -right-1.5 -top-1 size-2.5 rounded-full bg-crit ring-2 ring-surface" aria-label={`${unread} unread`} />
                  )}
                </span>
                {item.short ?? item.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function ConnectionChip() {
  const { link, mode, bed } = useMonitor();
  let cls, icon, text;
  if (link.state !== 'ok') {
    cls = 'bg-sunken text-ink ring-1 ring-inset ring-ink-3/50';
    icon = link.state === 'lost' ? <Unplug className="size-3.5" aria-hidden /> : <LoaderCircle className="size-3.5 animate-spin" aria-hidden />;
    text = link.state === 'lost' ? 'Backend offline' : 'Connecting';
  } else if (mode === 'SIMULATION') {
    cls = 'bg-demo-soft text-demo';
    icon = <FlaskConical className="size-3.5" aria-hidden />;
    text = 'Simulation mode';
  } else {
    const both = bed?.weightDataFresh && bed?.dripDataFresh;
    cls = both ? 'bg-ok-soft text-ok' : 'bg-sunken text-ink ring-1 ring-inset ring-ink-3/50';
    icon = both ? <Radio className="size-3.5" aria-hidden /> : <Unplug className="size-3.5" aria-hidden />;
    text = both ? 'Live · both devices' : `Live · ${[!bed?.weightDataFresh && 'ESP32', !bed?.dripDataFresh && 'UNO'].filter(Boolean).join(' + ')} offline`;
  }
  return (
    <span role="status" className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium ${cls}`}>
      {icon}
      <span className="hidden sm:inline">{text}</span>
      <span className="sm:hidden">{text.split(' ·')[0]}</span>
    </span>
  );
}

const iconBtn = 'relative grid size-9 place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface hover:text-ink';

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <button type="button" onClick={toggle} className={iconBtn} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
      {dark ? <Sun className="size-[18px]" aria-hidden /> : <Moon className="size-[18px]" aria-hidden />}
    </button>
  );
}

function NotificationBell({ navigate }) {
  const { alerts, unread, ackAll, now } = useMonitor();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const pending = alerts.filter((a) => !a.acknowledged).slice(0, 4);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        className={iconBtn}
      >
        <Bell className="size-[18px]" aria-hidden />
        {unread > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-crit ring-2 ring-canvas" aria-hidden />}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="view-enter absolute right-0 top-12 z-50 w-[min(360px,calc(100vw-2rem))] rounded-[20px] border border-line bg-surface shadow-lift">
          <div className="flex items-center justify-between px-5 pb-2 pt-4">
            <p className="text-base font-semibold">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={ackAll} className="text-sm font-medium text-brand hover:text-brand-strong">Acknowledge all</button>
            )}
          </div>
          <div className="max-h-[340px] overflow-y-auto px-2" data-lenis-prevent>
            {pending.length ? (
              <ul>{pending.map((a) => <AlertItem key={a.id} alert={a} now={now} />)}</ul>
            ) : (
              <EmptyState icon={Bell} title="All caught up" className="py-8" />
            )}
          </div>
          <div className="p-2">
            <button type="button" onClick={() => { close(); navigate('alerts'); }} className="h-10 w-full rounded-xl text-sm font-medium text-ink-2 hover:bg-sunken hover:text-ink">
              View all alerts
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Topbar({ route, navigate }) {
  const { now } = useMonitor();
  const item = NAV.find((n) => n.id === section(route));
  return (
    <header className="sticky top-0 z-30 bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex h-20 max-w-[1320px] items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-10">
        <div className="md:hidden"><LogoMark className="size-8" /></div>
        <h1 className="min-w-0 flex-1 truncate pl-1 text-xl font-semibold tracking-tight md:pl-0 md:text-2xl">{item.label}</h1>
        <div className="hidden pr-2 text-right leading-tight 2xl:block">
          <p className="num text-sm font-medium text-ink">{fmtTime(now)}</p>
          <p className="text-xs text-ink-3">{fmtDate(now)}</p>
        </div>
        <ConnectionChip />
        <ReconnectButton compact />
        <ResetSessionButton compact variant="primary" />
        <ThemeToggle />
        <NotificationBell navigate={navigate} />
      </div>
    </header>
  );
}

/** Honest data-provenance strip. Never dismissable. */
export function SessionNotice() {
  return <Notice />;
}

/** Honest data-provenance strip. Never dismissable. */
export function DemoBanner() {
  const { link, mode } = useMonitor();
  const wrap = 'mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-10';
  if (link.state === 'lost') {
    return (
      <div className={wrap} role="alert">
        <div className="flex items-start gap-3 rounded-2xl bg-sunken px-4 py-2.5 text-sm text-ink ring-1 ring-ink-3/50">
          <Unplug className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p><span className="font-semibold">Backend connection lost.</span> No current readings are shown. Start the backend with <code>./start.sh</code>; this page reconnects automatically.</p>
        </div>
      </div>
    );
  }
  if (mode === 'SIMULATION') {
    return (
      <div className={wrap}>
        <div className="flex items-center gap-3 rounded-2xl bg-demo-soft px-4 py-2.5 text-sm text-demo">
          <FlaskConical className="size-4 shrink-0" aria-hidden />
          <p><span className="font-semibold">Simulation mode.</span> All four beds show generated data. No real IV bag is being measured.</p>
        </div>
      </div>
    );
  }
  return null;
}
