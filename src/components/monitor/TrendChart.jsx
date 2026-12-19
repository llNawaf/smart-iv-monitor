import { useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartLine } from 'lucide-react';
import { CHART } from '../../config';
import { useTheme } from '../../hooks/useTheme';
import { fmtClock, fmtTime } from '../../lib/format';
import { EmptyState, Skeleton } from '../ui/primitives';

/** Readings in the last `minutes`, thinned to at most `maxPoints`. */
export function useSeries(history, minutes, maxPoints = 360) {
  return useMemo(() => {
    if (!history.length) return [];
    const from = history[history.length - 1].t - minutes * 60_000;
    const slice = history.filter((r) => r.t >= from);
    const stride = Math.max(1, Math.ceil(slice.length / maxPoints));
    const out = [];
    for (let i = 0; i < slice.length; i += stride) {
      const r = slice[i];
      out.push({ t: r.t, pct: r.percent, drip: r.dripRate });
    }
    const last = slice[slice.length - 1];
    if (out[out.length - 1].t !== last.t) {
      out.push({ t: last.t, pct: last.percent, drip: last.dripRate });
    }
    return out;
  }, [history, minutes, maxPoints]);
}

function ChartTooltip({ active, payload, unit, label }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 shadow-lift">
      <p className="num text-[11px] text-ink-3">{fmtTime(p.payload.t)}</p>
      <p className="mt-0.5 text-[11px] text-ink-3">{label}</p>
      <p className="num text-sm font-semibold text-ink">
        {p.value == null ? 'No reading' : p.value}
        {p.value != null && <span className="ml-1 font-normal text-ink-3">{unit}</span>}
      </p>
    </div>
  );
}

const TICK_STEPS_S = [15, 30, 60, 120, 180, 300, 600];

/** Evenly spaced time ticks on round clock boundaries (no repeated labels). */
function timeTicks(data) {
  const min = data[0].t;
  const max = data[data.length - 1].t;
  const spanS = (max - min) / 1000;
  const step = (TICK_STEPS_S.find((s) => spanS / s <= 6) ?? 600) * 1000;
  const out = [];
  for (let t = Math.ceil(min / step) * step; t <= max; t += step) out.push(t);
  return { ticks: out, withSeconds: step < 60_000 };
}

/** Y ticks in steps of 15 from 0, extending above the data. */
export function dripTicks(data) {
  const max = Math.max(0, ...data.map((d) => d.drip ?? 0));
  const top = Math.max(60, Math.ceil((max + 5) / 15) * 15);
  return Array.from({ length: top / 15 + 1 }, (_, i) => i * 15);
}

export function TrendChart({ data, dataKey, unit, label, domain, ticks, reference, height = 240, loading }) {
  const C = CHART[useTheme().theme];
  const color = C[dataKey === 'pct' ? 'fluid' : 'drip'];
  if (loading) return <Skeleton className="w-full" style={{ height }} />;
  if (data.length < 2 || data.every((d) => d[dataKey] == null)) {
    return (
      <div style={{ height }} className="grid place-items-center">
        <EmptyState icon={ChartLine} title="No valid values yet" body="The chart shows only validated readings. Gaps mean the value was unavailable." />
      </div>
    );
  }

  const gid = `grad-${dataKey}-${height}`;
  const x = timeTicks(data);
  const yTicks = typeof ticks === 'function' ? ticks(data) : ticks;
  const yDomain = typeof ticks === 'function' ? [0, yTicks[yTicks.length - 1]] : domain;
  const latest = data[data.length - 1][dataKey];

  return (
    <div style={{ height }} role="img" aria-label={`${label} over time. Latest value ${latest ?? 'unavailable'} ${unit}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.2} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={C.grid} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            ticks={x.ticks}
            tickFormatter={x.withSeconds ? fmtTime : fmtClock}
            tick={{ fill: C.axis, fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            tickMargin={10}
          />
          <YAxis
            domain={yDomain}
            ticks={yTicks}
            width={40}
            tick={{ fill: C.axis, fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            tickMargin={6}
            allowDecimals={false}
          />
          {reference && (
            <ReferenceLine
              y={reference.y}
              stroke={C.warn}
              strokeDasharray="4 4"
              strokeOpacity={0.7}
              label={{ value: reference.label, position: 'insideBottomRight', fill: C.warn, fontSize: 11, fontWeight: 500 }}
            />
          )}
          <Tooltip
            content={<ChartTooltip unit={unit} label={label} />}
            cursor={{ stroke: C.cursor, strokeDasharray: '3 3' }}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={2}
            fill={`url(#${gid})`}
            isAnimationActive={false}
            connectNulls={false}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: C.dotRing, fill: color }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
