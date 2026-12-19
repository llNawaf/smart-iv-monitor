import { useEffect } from 'react';
import { BEDS } from './config';
import { DemoBanner, SessionNotice, MobileNav, NAV, Sidebar, Topbar, section } from './components/layout/shell';
import { MonitorProvider } from './hooks/useMonitor';
import { ThemeProvider } from './hooks/useTheme';
import { useHashRoute, useLenis } from './hooks/utils';
import Alerts from './views/Alerts';
import BedDetail from './views/BedDetail';
import Beds from './views/Beds';
import Devices from './views/Devices';
import Settings from './views/Settings';

const VIEWS = { beds: Beds, alerts: Alerts, devices: Devices, settings: Settings };
const isValid = (path) => path in VIEWS || BEDS.some((b) => path === `bed/${b.id}`);

export default function App() {
  const [route, navigate] = useHashRoute('beds', isValid);
  const lenis = useLenis();

  useEffect(() => {
    if (lenis.current) lenis.current.scrollTo(0, { immediate: true });
    else window.scrollTo(0, 0);
    const bed = route.startsWith('bed/') ? `Bed ${route.slice(4)}` : null;
    document.title = `${bed ?? NAV.find((n) => n.id === section(route)).label} · IV Monitor`;
  }, [route, lenis]);

  const bedId = route.startsWith('bed/') ? route.slice(4) : null;
  const View = bedId ? BedDetail : VIEWS[route];

  return (
    <ThemeProvider>
      <MonitorProvider>
        <div className="min-h-dvh bg-canvas text-ink">
          <button
            type="button"
            onClick={() => document.getElementById('main')?.focus()}
            className="sr-only z-50 rounded-lg bg-surface px-4 py-2 text-sm font-medium shadow-lift focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
          >
            Skip to content
          </button>
          <Sidebar route={route} navigate={navigate} />
          <div className="md:pl-[76px] xl:pl-60">
            <Topbar route={route} navigate={navigate} />
            <DemoBanner navigate={navigate} />
            <main id="main" tabIndex={-1} className="mx-auto max-w-[1320px] px-4 pb-28 pt-6 outline-none sm:px-6 md:pb-12 lg:px-10">
              <div key={route} className="view-enter">
                <View navigate={navigate} id={bedId} />
              </div>
            </main>
          </div>
          <MobileNav route={route} navigate={navigate} />
          <SessionNotice />
        </div>
      </MonitorProvider>
    </ThemeProvider>
  );
}
