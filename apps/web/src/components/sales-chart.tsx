"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formatMoney } from "@/lib/utils";

interface Point {
  date: string;
  revenue: number;
  paidOrders: number;
}

const H = 240;
const PAD = { top: 16, right: 20, bottom: 30, left: 44 };

/** Single-series revenue line with a hover crosshair. One series, so no legend. */
export function SalesChart({ data, currency }: { data: Point[]; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = useId();
  // Draw at the real pixel width so axis text stays the same size on every screen.
  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const labelEvery = W < 520 ? 4 : 2;

  const { xs, ys, ticks, path, area } = useMemo(() => {
    // Before the first sale every day is 0; the axis still needs a height.
    const max = Math.max(...data.map((d) => d.revenue)) || 100;
    const step = niceStep(max / 4);
    const top = Math.ceil(max / step) * step;
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const xs = data.map((_, i) => PAD.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW));
    const ys = data.map((d) => PAD.top + innerH - (d.revenue / top) * innerH);
    const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => ({ value: i * step, y: PAD.top + innerH - ((i * step) / top) * innerH }));
    const path = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${ys[i]!.toFixed(1)}`).join("");
    const area = `${path}L${xs[xs.length - 1]},${PAD.top + innerH}L${xs[0]},${PAD.top + innerH}Z`;
    return { xs, ys, ticks, path, area };
  }, [data, W]);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    let nearest = 0;
    xs.forEach((px, i) => {
      if (Math.abs(px - x) < Math.abs(xs[nearest]! - x)) nearest = i;
    });
    setHover(nearest);
  }

  const active = hover !== null ? data[hover] : null;
  const label = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  return (
    <div ref={wrap} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block max-w-full touch-none select-none"
        role="img"
        aria-label={`Revenue for the last ${data.length} days`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--color-shelf)" stopOpacity="0.14" />
            <stop offset="1" stopColor="var(--color-shelf)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t.value}>
            <line x1={PAD.left} x2={W - PAD.right} y1={t.y} y2={t.y} stroke="var(--color-line-soft)" />
            <text x={PAD.left - 10} y={t.y + 4} textAnchor="end" className="fill-faint text-[12px]">
              {t.value >= 1000 ? `${t.value / 1000}k` : t.value}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          (data.length - 1 - i) % labelEvery === 0 ? (
            <text key={d.date} x={xs[i]} y={H - 8} textAnchor={i === data.length - 1 ? "end" : "middle"} className="fill-faint text-[12px]">
              {label(d.date)}
            </text>
          ) : null,
        )}
        <path d={area} fill={`url(#${gradientId})`} />
        <path d={path} fill="none" stroke="var(--color-shelf)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && (
          <g>
            <line x1={xs[hover]} x2={xs[hover]} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-faint)" strokeDasharray="3 3" />
            <circle cx={xs[hover]} cy={ys[hover]} r="5" fill="var(--color-shelf)" stroke="white" strokeWidth="2" />
          </g>
        )}
        {/* Today's point is always marked. */}
        <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="4" fill="var(--color-shelf)" stroke="white" strokeWidth="2" />
      </svg>
      {active && hover !== null && (
        <div
          className="pointer-events-none absolute top-2 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-[13px] shadow-[0_6px_18px_-10px_rgba(22,32,42,0.4)]"
          style={{ left: `${(xs[hover]! / W) * 100}%`, transform: `translateX(${hover > data.length / 2 ? "calc(-100% - 12px)" : "12px"})` }}
        >
          <p className="font-semibold">{new Date(active.date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</p>
          <p className="text-ink-soft">{formatMoney(active.revenue, currency)} from {active.paidOrders} {active.paidOrders === 1 ? "order" : "orders"}</p>
        </div>
      )}
    </div>
  );
}

function niceStep(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}
