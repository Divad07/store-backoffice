"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export interface ChartPoint {
  date: string;
  value: number;
  /** The same weekday a week earlier (by day), or the same month a year earlier (by month), when it is known. */
  before?: number;
}

const H = 232;
const PAD = { top: 12, right: 12, bottom: 28, left: 52 };
const day = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", options);

/**
 * One measure per day as a line, with the week before as a dashed line behind it when there is one.
 * With `unit="month"` each point is a month (its date is the 1st) and the dashed line is the year before.
 * `table` is false when the screen has its own table of the days.
 * Point at a day, or use the arrow keys, to read its values.
 */
export function SalesChart({ data, label, format, whole, table = true, unit = "day" }: { data: ChartPoint[]; label: string; format: (value: number) => string; whole?: boolean; table?: boolean; unit?: "day" | "month" }) {
  const monthly = unit === "month";
  const tick = (iso: string) => day(iso, monthly ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" });
  const long = (iso: string) => day(iso, monthly ? { month: "long", year: "numeric" } : { weekday: "short", day: "numeric", month: "short" });
  const earlier = monthly ? "a year earlier" : "a week earlier";
  const first = data[0]?.date;
  const final = data.at(-1)?.date;
  const [hover, setHover] = useState<number | null>(null);
  // Draw at the real pixel width so axis text stays the same size on every screen.
  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(260, Math.round(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const compared = data.some((d) => d.before !== undefined);
  const { x, y, ticks } = useMemo(() => {
    // Before the first sale every day is 0; the axis still needs a height.
    const max = Math.max(...data.flatMap((d) => [d.value, d.before ?? 0])) || (whole ? 4 : 100);
    const step = whole ? Math.max(1, niceStep(max / 4)) : niceStep(max / 4);
    const top = Math.ceil(max / step) * step;
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
    return {
      x: (i: number) => PAD.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW),
      y,
      ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => ({ value: i * step, y: y(i * step) })),
    };
  }, [data, W, whole]);

  const line = (value: (d: ChartPoint) => number) => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(value(d)).toFixed(1)}`).join("");
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor((W - PAD.left) / 76))));
  const last = data.length - 1;
  const active = hover === null ? null : data[hover];

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - rect.left) / rect.width) * W;
    setHover(Math.max(0, Math.min(last, Math.round(((at - PAD.left) / (W - PAD.left - PAD.right)) * last))));
  }

  return (
    <div>
      <div ref={wrap} className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          tabIndex={0}
          className="block max-w-full touch-pan-y select-none rounded"
          role="img"
          aria-label={`${label} per ${unit}, ${data.length} ${unit}${data.length === 1 ? "" : "s"}. ${table ? "The table below has the numbers." : "The table on this page has the numbers."}`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            setHover((h) => Math.max(0, Math.min(last, (h ?? (by > 0 ? -1 : last + 1)) + by)));
          }}
        >
          {ticks.map((t) => (
            <g key={t.value}>
              <line x1={PAD.left} x2={W - PAD.right} y1={t.y} y2={t.y} stroke={t.value ? "var(--color-line-soft)" : "var(--color-line)"} />
              <text x={PAD.left - 10} y={t.y + 4} textAnchor="end" className="fill-muted text-xs">{compact(t.value)}</text>
            </g>
          ))}
          {data.map((d, i) =>
            (last - i) % labelEvery === 0 ? (
              <text key={d.date} x={x(i)} y={H - 8} textAnchor={i === last ? "end" : i === 0 ? "start" : "middle"} className="fill-muted text-xs">{tick(d.date)}</text>
            ) : null,
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-line-strong)" />}
          {compared && <path d={line((d) => d.before ?? 0)} fill="none" stroke="#a8c7ef" strokeWidth="2" strokeDasharray="4 4" strokeLinejoin="round" />}
          <path d={line((d) => d.value)} fill="none" stroke="var(--color-primary)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(hover ?? last)} cy={y(data[hover ?? last]!.value)} r="4.5" fill="var(--color-primary)" stroke="var(--color-surface)" strokeWidth="2" />
        </svg>
        {active && hover !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-control bg-surface px-3 py-2 text-note shadow-overlay"
            style={{ left: x(hover), transform: `translateX(${hover > last / 2 ? "calc(-100% - 12px)" : "12px"})` }}
          >
            <p className="font-medium">{long(active.date)}</p>
            <p className="text-ink-soft">{format(active.value)}</p>
            {active.before !== undefined && <p className="text-muted">{format(active.before)} {earlier}</p>}
          </div>
        )}
      </div>
      {compared && first && final && (
        <ul className="mt-2 flex gap-4 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span className="w-3 border-t-2 border-primary" aria-hidden />{monthly ? months(first, final) : range(first, final)}</li>
          <li className="flex items-center gap-1.5"><span className="w-3 border-t-2 border-dashed border-[#a8c7ef]" aria-hidden />{monthly ? months(yearBack(first), yearBack(final)) : range(shift(first, -data.length), shift(final, -data.length))}</li>
        </ul>
      )}
      {table && <details className="mt-1 text-note">
        <summary className="inline-block rounded text-muted hover:text-ink">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-y-auto border-t border-line-soft">
          <table className="w-full">
            <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 font-medium">{monthly ? "Month" : "Day"}</th><th className="py-1.5 text-right font-medium">{label}</th>{compared && <th className="py-1.5 text-right font-medium">{monthly ? "A year earlier" : "A week earlier"}</th>}</tr></thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date} className="border-t border-line-soft">
                  <td className="py-1.5">{long(d.date)}</td>
                  <td className="py-1.5 text-right">{format(d.value)}</td>
                  {compared && <td className="py-1.5 text-right text-muted">{d.before === undefined ? "—" : format(d.before)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>}
    </div>
  );
}

/** A YYYY-MM-DD date moved by whole days. */
function shift(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The same date a year earlier. */
const yearBack = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;

/** "Jan – Dec 2026", or "Jan 2025 – Dec 2026" across years. */
function months(from: string, to: string) {
  const short = (iso: string, year: boolean) => day(iso, year ? { month: "short", year: "numeric" } : { month: "short" });
  return from.slice(0, 4) === to.slice(0, 4) ? `${short(from, false)} – ${short(to, true)}` : `${short(from, true)} – ${short(to, true)}`;
}

/** "9–15 Dec", or "28 Nov – 4 Dec" across a month. */
function range(from: string, to: string) {
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${day(from, { day: "numeric" })}–${day(to, { day: "numeric", month: "short" })}`
    : `${day(from, { day: "numeric", month: "short" })} – ${day(to, { day: "numeric", month: "short" })}`;
}

const compact = (value: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);

function niceStep(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}
