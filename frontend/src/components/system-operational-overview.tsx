"use client";

import { Activity, AlertTriangle, CheckCircle2, Clock3, Gauge, RadioTower, RefreshCw } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ChartInspector } from "@/components/chart-inspector";
import { apiFetch } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { SystemOperationalSummary } from "@/lib/operations";

type Period = SystemOperationalSummary["period"];
type Trend = "availability" | "events" | "latency";

export function SystemOperationalOverview({ slug, systemId }: { slug: string; systemId: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const period = parsePeriod(search.get("period"));
  const [summary, setSummary] = useState<SystemOperationalSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [trend, setTrend] = useState<Trend>("availability");

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const result = await apiFetch<SystemOperationalSummary>(`/api/v1/orgs/${slug}/systems/${systemId}/operational-summary?period=${period}`);
        if (current) setSummary(result);
      } catch (reason) {
        if (current) {
          setSummary(null);
          setError(reason instanceof Error ? reason.message : "Could not load the system.");
        }
      } finally {
        if (current) setLoading(false);
      }
    }
    void Promise.resolve().then(() => { if (current) void load(); });
    return () => { current = false; };
  }, [slug, systemId, period, revision]);

  function selectPeriod(value: Period) {
    const next = new URLSearchParams(search.toString());
    next.set("period", value);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  const availability = useMemo(() => summary?.points.map(point => point.availabilityPercent ?? null) ?? [], [summary]);
  const latency = useMemo(() => summary?.points.map(point => point.latencyMs ?? null) ?? [], [summary]);
  const events = useMemo(() => summary?.points.map(point => point.eventCount) ?? [], [summary]);
  const errors = useMemo(() => summary?.points.map(point => point.errorCount) ?? [], [summary]);
  const trendView = summary ? trendDefinition(trend, summary, availability, events, errors, latency) : null;

  return <section className="system-operational" aria-labelledby="system-operational-title">
    <h2 id="system-operational-title" className="visually-hidden">Operational health</h2>
    {loading && <div className="system-operational-state" role="status"><RefreshCw className="spin"/><p>Loading signals and history…</p></div>}
    {error && <div className="system-operational-state error-state" role="alert"><AlertTriangle/><div><strong>Operational summary unavailable</strong><p>{error}</p></div><button className="secondary-button" onClick={() => setRevision(value => value + 1)}>Try again</button></div>}

    {!loading && summary && <>
      <section className={`system-now ${summary.state.toLowerCase()}`} aria-label="Current situation">
        <div className="now-verdict">
          <span className="verdict-icon">{stateIcon(summary.state)}</span>
          <div><small>Current situation</small><h3>{stateLabel(summary.state)}</h3></div>
        </div>
        <dl className="now-numbers">
          <div><dt>Active sources</dt><dd>{summary.monitors.up} <small>of {summary.monitors.total}</small></dd></div>
          <div><dt>Open incidents</dt><dd>{summary.activeIncidents}</dd></div>
        </dl>
      </section>

      <section className="system-history" aria-labelledby="history-title">
        <header className="history-heading">
          <div><h3 id="history-title">System History</h3><p>{formatDate(summary.from)} – {formatDate(summary.to)}</p></div>
          <div className="period-control" role="group" aria-label="History period">{(["24h", "7d", "30d"] as Period[]).map(value => <button type="button" key={value} aria-pressed={period === value} className={period === value ? "active" : ""} onClick={() => selectPeriod(value)}>{periodLabel(value)}</button>)}</div>
        </header>
        {summary.historyState === "UNAVAILABLE" ? <div className="history-notice" role="status"><Clock3/><div><strong>History unavailable</strong><p>Current signals remain visible above.</p></div><button className="secondary-button" onClick={() => setRevision(value => value + 1)}>Try again</button></div> : <>
          {summary.historyState === "PARTIAL" && <p className="history-caveat">Partial coverage. Availability and latency calculations include up to 500 HTTP and TCP monitors.</p>}
          <dl className="period-readings">
            <Metric label="HTTP/TCP availability" value={summary.availabilityPercent == null ? "No measurements" : formatPercent(summary.availabilityPercent)} help={formatCount(summary.points.reduce((sum, p) => sum + p.monitorChecks, 0), "check in this period", "checks in this period")}/>
            <Metric label="Application events" value={summary.totalEvents.toLocaleString("en-US")} help={summary.totalEvents ? formatCount(summary.errorEvents, "error event", "error events") : "No event received"}/>
            <Metric label="Last event in the period" value={summary.lastEventAt ? relative(summary.lastEventAt) : "No Events"} help={summary.lastEventAt ? formatDate(summary.lastEventAt) : undefined}/>
          </dl>
          {trendView && <section className={`system-trend-workspace ${trendView.color}`} aria-label="Trends">
            <header><h4>Trends</h4><div className="system-trend-selector" role="group" aria-label="Historical signal">
              <TrendButton value="availability" current={trend} icon={<CheckCircle2/>} label="Availability" onSelect={setTrend}/>
              <TrendButton value="events" current={trend} icon={<Activity/>} label="Events" onSelect={setTrend}/>
              <TrendButton value="latency" current={trend} icon={<Gauge/>} label="Latency" onSelect={setTrend}/>
            </div></header>
            <TrendPanel key={`${trend}-${period}`} seconds={summary.bucketSeconds ?? ({ "24h": 900, "7d": 3600, "30d": 21600 })[period]} checks={summary.points.map(point => point.monitorChecks)} {...trendView} trend={trend} period={period} from={summary.from} to={summary.to} times={summary.points.map(point => point.timestamp)}/>
          </section>}
        </>}
      </section>

      {summary.recentErrors.length > 0 && <section className="system-recent-errors" aria-labelledby="system-recent-errors-title">
        <header><div><AlertTriangle/><span><h3 id="system-recent-errors-title">Issues requiring attention</h3><p>Recent issues for this system.</p></span></div><Link href={`/org/${slug}/errors?systemId=${systemId}`}>View all</Link></header>
        <div className="system-error-list">{summary.recentErrors.map(issue => <Link key={issue.id} href={`/org/${slug}/errors?systemId=${systemId}&issueId=${issue.id}`}><span><strong>{issue.title}</strong><small>{issue.environment.name || "Unidentified environment"} · last seen {relative(issue.lastSeen)}</small></span><b>{issue.occurrences.toLocaleString("en-US")}</b></Link>)}</div>
      </section>}
    </>}
  </section>;
}

function Metric({ label, value, help }: { label: string; value: string; help?: string }) { return <div><dt>{label}</dt><dd><span className="system-kpi-value">{value}</span>{help && <small>{help}</small>}</dd></div>; }

function TrendButton({ value, current, icon, label, onSelect }: { value: Trend; current: Trend; icon: React.ReactNode; label: string; onSelect: (value: Trend) => void }) { return <button type="button" aria-pressed={current === value} className={current === value ? "active" : ""} onClick={() => onSelect(value)}>{icon}<span>{label}</span></button>; }

function TrendPanel({ icon, title, value, description, values, secondary, period, trend, from, to, times, seconds, checks }: {
  icon: React.ReactNode; title: string; value: string; description: string;
  values: Array<number | null>; secondary?: Array<number | null>; period: Period;
  trend: Trend; from: string; to: string; times: string[]; seconds: number; checks: number[];
}) {
  const unit = trend === "availability" ? "%" : trend === "latency" ? " ms" : "";
  const ceiling = trend === "availability" ? 100 : Math.max(1, ...values.map(n => n ?? 0), ...(secondary ?? []).map(n => n ?? 0));
  const hasReadings = trend === "events" ? values.some(n => n != null && n > 0) : values.some(n => n != null);
  if (!hasReadings) return <div className="history-empty" role="status"><RadioTower/><div>
    <strong>{trend === "events" ? "No application events in this period" : trend === "latency" ? "No latency measurements" : "No availability readings"}</strong>
    <p>{trend === "events" ? "The graph appears when the application sends events." : "This graph uses HTTP and TCP checks. Heartbeats only inform if the signal has arrived."}</p>
  </div></div>;
  return <div className="system-trend-view" aria-live="polite">
    <div className="system-trend-summary"><span>{icon}</span><div><h4>{title}</h4><strong>{value}</strong><p>{description}</p></div></div>
    <ChartInspector from={from} to={to} seconds={seconds} columns={trend === "events" ? ["Events", "Errors"] : [title]}
      sampleLabel={trend === "events" ? undefined : "Checks"} rows={times.map((timestamp,i) => ({
        timestamp, samples: trend === "events" ? (values[i] ?? 0) : checks[i],
        values: (secondary ? [values[i], secondary[i]] : [values[i]]).map(n => n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 2 }) + unit)
      }))}>
    {({ position, selectPoint }) => <div className="trend-figure">
      <div className="trend-scale"><span>{ceiling.toLocaleString("en-US")}{unit}</span><span>0{unit}</span></div>
      <svg onPointerDown={selectPoint} className="trend-plot" viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label={`${title}, ${periodLabel(period)}`}>
        {[8, 60, 112].map(y => <line key={y} x1="0" x2="600" y1={y} y2={y} className="trend-baseline"/>)}
        {[values, ...(secondary ? [secondary] : [])].map((series, index) => {
          const segments = chartSegments(series, times, from, to, ceiling, seconds);
          return <g key={index}>{segments.map((segment, i) => <g key={i}>
            {segment.length > 1 && <path className={index ? "trend-secondary" : "trend-primary"} d={segment.map(([x,y], j) => `${j ? "L" : "M"}${x},${y}`).join(" ")}/>}
            <circle className={index ? "trend-dot secondary" : "trend-dot"} cx={segment.at(-1)![0]} cy={segment.at(-1)![1]} r="2.8"/>
          </g>)}</g>;
        })}
        <line className="chart-hair" x1={position*600} x2={position*600} y1={8} y2={112}/>
      </svg>
    </div>}</ChartInspector>
    <footer><time dateTime={from}>{formatDate(from)}</time><time dateTime={to}>{formatDate(to)}</time></footer>
  </div>;
}

function chartSegments(values: Array<number | null>, times: string[], from: string, to: string, ceiling: number, seconds: number) {
  const start = Date.parse(from);
  const duration = Math.max(1, Date.parse(to) - start);
  const result: number[][][] = [];
  let segment: number[][] = [];
  values.forEach((value, i) => {
    if (value == null) { segment = []; return; }
    if (i > 0 && Date.parse(times[i]) - Date.parse(times[i-1]) > seconds * 1500) segment = [];
    if (!segment.length) result.push(segment);
    const x = Math.max(0, Math.min(1, (Date.parse(times[i]) - start) / duration));
    segment.push([x * 600, 112 - value / ceiling * 104]);
  });
  return result;
}

function trendDefinition(trend: Trend, summary: SystemOperationalSummary, availability: Array<number | null>, events: Array<number | null>, errors: Array<number | null>, latency: Array<number | null>) {
  if (trend === "events") return { icon: <Activity/>, title: "Events and issues", value: `${summary.totalEvents.toLocaleString("en-US")} events`, description: "Solid line shows all events. Dashed line shows errors.", values: events, secondary: errors, color: "accent" as const };
  if (trend === "latency") return { icon: <Gauge/>, title: "Mean latency", value: latestValue(latency, " ms"), description: "Average for the most recent interval with data.", values: latency, color: "warning" as const };
  return { icon: <CheckCircle2/>, title: "Availability", value: formatPercent(summary.availabilityPercent), description: "Percentage of successful HTTP and TCP executions.", values: availability, color: "success" as const };
}

function parsePeriod(value: string | null): Period { return value === "7d" || value === "30d" ? value : "24h"; }
function periodLabel(value: Period) { return value === "24h" ? "24 hours" : value === "7d" ? "7 days" : "30 days"; }
function stateLabel(value: SystemOperationalSummary["state"]) {
  return ({ HEALTHY: "Active sources", DEGRADED: "Monitoring needs attention", DOWN: "Confirmed failure", NO_DATA: "Insufficient signals" })[value];
}
function stateIcon(value: SystemOperationalSummary["state"]) { return value === "HEALTHY" ? <CheckCircle2/> : value === "NO_DATA" ? <Clock3/> : <AlertTriangle/>; }
function formatPercent(value?: number) { return value == null ? "No data" : `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)}%`; }
function latestValue(values: Array<number | null>, suffix: string) { const value = [...values].reverse().find(item => item != null); return value == null ? "No data" : `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value)}${suffix}`; }
function formatDate(value: string) { return new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function relative(value: string) { const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60000)); if (minutes < 1) return "now"; if (minutes < 60) return `${minutes} min ago`; const hours = Math.floor(minutes / 60); if (hours < 24) return `${hours} h ago`; return formatDate(value); }
