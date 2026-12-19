// Display preferences kept in the browser. Monitoring settings (empty bag weight,
// thresholds, calibration) live in the backend, which makes every alert decision.
export const DEFAULT_PREFS = {
  bedLabel: 'Ward B',
};

/** Beds on the overview. Bed 01 is wired to the real hardware in LIVE mode; 02–04 are always simulated. */
export const BEDS = [{ id: '01' }, { id: '02' }, { id: '03' }, { id: '04' }];

export const POLL_MS = 1000;

// 30 minutes of 1 Hz readings
export const HISTORY_LIMIT = 1800;

// ETA needs this many consecutive valid weight samples
export const ETA_MIN_SAMPLES = 30;
export const ETA_WINDOW_MS = 120_000;

// Chart colours mirror the CSS tokens in index.css, one set per theme
// (SVG attributes in Recharts can't read CSS variables reliably).
export const CHART = {
  light: { fluid: '#2A5BA8', drip: '#5B7DB1', warn: '#925509', grid: '#ECF1F6', axis: '#5F6F87', cursor: '#9AA9BD', dotRing: '#FFFFFF' },
  dark: { fluid: '#82A9E2', drip: '#9CC3E6', warn: '#E3B263', grid: '#172438', axis: '#8595AC', cursor: '#50678A', dotRing: '#101C30' },
};
