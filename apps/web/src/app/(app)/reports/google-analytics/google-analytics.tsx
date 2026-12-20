"use client";

import { useMemo, useState } from "react";
import { ModulePlaceholder } from "@/components/module-placeholder";
import { SalesChart } from "@/components/sales-chart";
import { useSession } from "@/components/session-provider";
import { Alert } from "@/components/ui/form";
import { PageHeader, Segmented } from "@/components/ui/page";
import { Badge, Panel, PanelHeader } from "@/components/ui/panel";
import { canView } from "@/lib/permissions";
import { DEVICES, PAGES, SOURCES, sampleDays } from "./sample-data";

const PERIODS = [{ value: 7, label: "7 days" }, { value: 28, label: "28 days" }] as const;
const MEASURES = [{ value: "visits", label: "Visits" }, { value: "views", label: "Page views" }] as const;
const number = (value: number) => value.toLocaleString("en");

/** Shows sample numbers only: nothing here comes from Google yet. */
export function GoogleAnalytics() {
  const { me } = useSession();
  const [days, setDays] = useState<7 | 28>(7);
  const [measure, setMeasure] = useState<"visits" | "views">("visits");
  const all = useMemo(sampleDays, []);

  if (!canView(me.permissions, "reports")) return <ModulePlaceholder moduleKey="reports" />;

  const period = all.slice(-days);
  const before = days === 7 ? all.slice(-14, -7) : null;
  const sum = (key: "visits" | "views" | "purchases") => period.reduce((n, d) => n + d[key], 0);
  const visits = sum("visits");
  const views = sum("views");
  const purchases = sum("purchases");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Google Analytics"
        badges={<Badge tone="warn">Sample data</Badge>}
        description="Visits to the store's website: how many, where they come from and what people look at."
        actions={<Segmented label="Period" options={PERIODS} value={days} onChange={setDays} />}
      />

      <Alert tone="warning">
        These numbers are made up, to show what this screen will look like. Real ones need a public website for the store and a connection to Google.
      </Alert>

      <Panel>
        <dl className="grid grid-cols-2 border-b border-line lg:grid-cols-4 lg:divide-x lg:divide-line">
          <Figure label="Visits" value={number(visits)} note={`Last ${days} days`} />
          <Figure label="Page views" value={number(views)} note={`Last ${days} days`} />
          <Figure label="Pages per visit" value={(views / visits).toFixed(1)} note="On average" />
          <Figure label="Visits with a purchase" value={`${((purchases / visits) * 100).toFixed(1)}%`} note={`${number(purchases)} purchases`} />
        </dl>
        <div className="px-4 pb-4 pt-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <h2 className="text-section">{measure === "visits" ? "Visits per day" : "Page views per day"}</h2>
            <Segmented label="Show" options={MEASURES} value={measure} onChange={setMeasure} />
          </div>
          <SalesChart
            data={period.map((d, i) => ({ date: d.date, value: d[measure], before: before?.[i]?.[measure] }))}
            label={measure === "visits" ? "Visits" : "Page views"}
            format={(v) => `${number(v)} ${measure === "visits" ? "visits" : "page views"}`}
            whole
          />
        </div>
      </Panel>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <Shares title="Where visits come from" unit="visits" items={SOURCES} total={visits} />
        <Shares title="Most viewed" unit="page views" items={PAGES} total={views} />
        <Shares title="Devices" unit="visits" items={DEVICES} total={visits} />
      </div>
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="px-4 py-4">
      <dt className="text-note text-muted">{label}</dt>
      <dd className="mt-0.5 text-metric">{value}</dd>
      <dd className="mt-0.5 text-note text-muted">{note}</dd>
    </div>
  );
}

/** Parts of a total as bars. Every number is written out, so there is nothing to point at. */
function Shares({ title, unit, items, total }: { title: string; unit: string; items: { label: string; percent: number }[]; total: number }) {
  const largest = Math.max(...items.map((i) => i.percent));
  return (
    <Panel>
      <PanelHeader title={title} description={`Share of ${unit}`} />
      <ul className="space-y-3 p-4 pt-3 text-note">
        {items.map((i) => (
          <li key={i.label}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-ink-soft">{i.label}</span>
              <span className="shrink-0"><span className="font-medium">{i.percent}%</span> <span className="text-muted">about {number(Math.round((total * i.percent) / 100))}</span></span>
            </div>
            <div className="mt-1 h-2" aria-hidden><div className="h-full rounded-r bg-primary" style={{ width: `${(i.percent / largest) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
