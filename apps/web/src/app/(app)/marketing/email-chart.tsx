"use client";

import { useEffect, useRef, useState } from "react";
import type { EmailStats } from "@/lib/emails";

type Day = EmailStats["byDay"][number];

const H = 220;
const PAD = { top: 12, right: 8, bottom: 28, left: 36 };
const day = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", options);

/** Emails sent per day. One series, so no legend; the details of a day show when you point at it or use the arrow keys. */
export function EmailChart({ data, tracking }: { data: Day[]; tracking: boolean }) {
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

  const step = niceStep(Math.max(...data.map((d) => d.sent)) / 4);
  const top = Math.max(step * 4, Math.ceil(Math.max(...data.map((d) => d.sent)) / step) * step);
  const innerW = W - PAD.left - PAD.right;
  const base = H - PAD.bottom;
  const y = (value: number) => base - (value / top) * (base - PAD.top);
  const slot = innerW / data.length;
  const bar = Math.min(24, Math.max(1, slot - 2));
  const center = (i: number) => PAD.left + slot * (i + 0.5);
  const labelEvery = Math.ceil(64 / slot);
  const active = hover === null ? null : data[hover];

  return (
    <div ref={wrap} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        tabIndex={0}
        className="block max-w-full touch-pan-y select-none rounded"
        role="img"
        aria-label={`Emails sent per day, last ${data.length} days: ${data.reduce((n, d) => n + d.sent, 0)} in all`}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const i = Math.floor((((e.clientX - rect.left) / rect.width) * W - PAD.left) / slot);
          setHover(i >= 0 && i < data.length ? i : null);
        }}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!by) return;
          e.preventDefault();
          setHover((h) => Math.max(0, Math.min(data.length - 1, (h ?? (by > 0 ? -1 : data.length)) + by)));
        }}
      >
        {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((value) => (
          <g key={value}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(value)} y2={y(value)} stroke="var(--color-line-soft)" />
            <text x={PAD.left - 8} y={y(value) + 4} textAnchor="end" className="fill-muted text-xs">{value.toLocaleString("en")}</text>
          </g>
        ))}
        {hover !== null && <rect x={PAD.left + slot * hover} y={PAD.top} width={slot} height={base - PAD.top} fill="var(--color-line-soft)" opacity="0.6" />}
        {data.map((d, i) => {
          if (!d.sent) return null;
          const r = Math.min(4, bar / 2, base - y(d.sent));
          const left = center(i) - bar / 2;
          return <path key={d.date} d={`M${left},${base}V${y(d.sent) + r}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}V${base}Z`} fill="var(--color-primary)" />;
        })}
        {data.map((d, i) =>
          (data.length - 1 - i) % labelEvery === 0 ? (
            <text key={d.date} x={i === data.length - 1 ? W - PAD.right : center(i)} y={H - 8} textAnchor={i === data.length - 1 ? "end" : "middle"} className="fill-muted text-xs">{day(d.date, { day: "numeric", month: "short" })}</text>
          ) : null,
        )}
      </svg>
      {active && hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 whitespace-nowrap rounded-control bg-surface px-3 py-2 text-note shadow-overlay"
          style={{ left: center(hover), transform: `translateX(${hover > data.length / 2 ? "calc(-100% - 12px)" : "12px"})` }}
        >
          <p className="font-medium">{day(active.date, { weekday: "short", day: "numeric", month: "short" })}</p>
          <p className="text-ink-soft">{active.sent.toLocaleString("en")} sent{tracking && `, ${active.delivered.toLocaleString("en")} delivered`}</p>
          {active.problems > 0 && <p className="text-ink-soft">{active.problems.toLocaleString("en")} bounced or failed</p>}
        </div>
      )}
    </div>
  );
}

/** Whole numbers only: there is no half an email. */
function niceStep(raw: number) {
  if (raw <= 1) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}
