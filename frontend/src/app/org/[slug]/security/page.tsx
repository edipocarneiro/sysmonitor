"use client";

import { Bell, CheckCircle2, ChevronDown, FlaskConical, ShieldAlert } from "lucide-react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { ApiError, apiFetch } from "@/lib/api";
import styles from "./security.module.css";
import { Provider } from "./provider";

const stages = ["Detection", "Remediation", "Recurrence"];
const severity = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
type Observation = {
  timestamp: string;
  active: boolean;
  episode: number;
  open: boolean;
  alert: "TRIGGER" | "RECOVERY" | null;
};
type Finding = {
  id: string;
  system: string;
  component: string;
  cve: string;
  severity: keyof typeof severity;
  history: Observation[];
};
type Snapshot = { simulated: boolean; findings: Finding[] };
const date = new Intl.DateTimeFormat("en-US", {
  day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
});

export default function SecurityPage() {
  const { slug } = useParams<{ slug: string }>();
  return <AppShell tenantSlug={slug} key={slug}>
    <SecurityWorkspace slug={slug} />
  </AppShell>;
}

function SecurityWorkspace({ slug }: { slug: string }) {
  const [live, setLive] = useState(false);
  return <>
    <header className={styles.heading}>
      <div className={styles.label}>{live ? <ShieldAlert size={16} /> : <FlaskConical size={16} />}
        {live ? "Results · cvENGINE" : "Simulation · cvENGINE"}
      </div>
      <h1>Security center</h1>
      <div className={styles.sources} role="group" aria-label="Vulnerability source">
        <button aria-pressed={!live} onClick={() => setLive(false)}>Simulation</button>
        <button aria-pressed={live} onClick={() => setLive(true)}>Query cvENGINE</button>
      </div>
      {!live && <p>These systems and vulnerabilities are fictional. No real incidents will open or alerts will be sent.</p>}
    </header>
    {live ? <Provider slug={slug} /> : <Simulation slug={slug} />}
  </>;
}

function Simulation({ slug }: { slug: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Snapshot | "error" | "signin" | "denied" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<Snapshot>(`/api/v1/orgs/${encodeURIComponent(slug)}/security/simulation`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        if (data.simulated !== true || !Array.isArray(data.findings)
          || !data.findings.every(item => item.history?.length === stages.length)) {
          setResult("error");
        } else setResult(data);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        const status = error instanceof ApiError ? error.status : 0;
        setResult(status === 401 ? "signin" : status === 403 ? "denied" : "error");
      });
    return () => controller.abort();
  }, [slug, attempt]);

  if (!result) return <p role="status">Loading simulation…</p>;
  if (result === "signin") return <div className={styles.empty} role="status">
    Sign in to view the simulation.
    <Link className="primary-button" href={"/login?" + new URLSearchParams({ securityOrg: slug })}>
      Sign in to continue
    </Link>
  </div>;
  if (result === "denied") return <p role="alert">Access denied. Check your session and selected organization.</p>;
  if (result === "error") return <div role="alert">
    <p>Could not load the simulation.</p>
    <button className="secondary-button" onClick={() => { setResult(null); setAttempt(attempt + 1); }}>Try again</button>
  </div>;
  if (!result.findings.length) return <p role="status">No scenarios available for this organization.</p>;
  return <Board findings={result.findings} />;
}

function status(finding: Finding, step: number) {
  if (!finding.history[step].active) return "Fixed";
  return step && !finding.history[step - 1].active ? "Recurring" : "Active";
}

function Board({ findings }: { findings: Finding[] }) {
  const [step, setStep] = useState(2);
  const [system, setSystem] = useState("");
  const [risk, setRisk] = useState("");
  const [state, setState] = useState("");
  const [expanded, setExpanded] = useState(false);
  const applied = [system, risk, state].filter(Boolean).length;
  const systems = [...new Set(findings.map(item => item.system))];
  const rows = findings.filter(item => (!system || item.system === system) && (!risk || item.severity === risk)
    && (!state || (state === "active" ? item.history[step].active : status(item, step) === state)))
    .sort((a, b) => Number(b.history[step].active) - Number(a.history[step].active));
  const active = rows.filter(item => item.history[step].active);
  const counts = [
    ["Active findings", active.length],
    ["Active critical findings", active.filter(item => item.severity === "critical").length],
    ["Open incidents", rows.filter(item => item.history[step].open).length],
    ["Alerts at this stage", rows.filter(item => item.history[step].alert).length],
  ] as const;
  function reset() { setSystem(""); setRisk(""); setState(""); }

  return <section className={styles.board} aria-label="Simulated vulnerabilities">
    <div className={styles.steps} role="group" aria-label="Simulation stage">
      {stages.map((stage, index) => <button key={stage} aria-pressed={step === index} onClick={() => setStep(index)}>
        <span>{index + 1}</span>{stage}
      </button>)}
    </div>
    <button className={styles.disclosure} aria-controls="security-filters" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? "Hide filters" : "Filters"}{applied > 0 && ` (${applied})`}<ChevronDown size={16} />
    </button>
    <div id="security-filters" className={styles.filters} data-expanded={expanded}>
      <label>System<select value={system} onChange={event => setSystem(event.target.value)}>
        <option value="">All systems</option>
        {systems.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>Severity<select value={risk} onChange={event => setRisk(event.target.value)}>
        <option value="">All</option>
        {Object.entries(severity).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Status<select value={state} onChange={event => setState(event.target.value)}>
        <option value="">All</option>
        <option value="active">Active and recurring</option>
        <option value="Recurring">Recurring</option>
        <option value="Fixed">Fixed</option>
      </select></label>
      <button className="secondary-button" disabled={!system && !risk && !state} onClick={reset}>Clear filters</button>
    </div>
    <div aria-live="polite" aria-atomic="true">
      <dl className={styles.metrics}>{counts.map(([label, count]) =>
        <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
      <h2>Vulnerabilities <span>{rows.length} of {findings.length}</span></h2>
    </div>
    <p className={styles.rule}>High and critical findings open incidents. The simulation shows alerts when incidents open and recover.</p>
    {rows.length === 0 && <div className={styles.empty}>
      <p>No vulnerabilities match these filters at this stage.</p>
      <button className="secondary-button" onClick={reset}>Show all</button>
    </div>}
    {rows.map(item => <FindingRow key={item.id} item={item} step={step} />)}
  </section>;
}

function FindingRow({ item, step }: { item: Finding; step: number }) {
  const latest = item.history[step];
  return <details className={styles.row}>
    <summary>
      <span className={styles.identity}><strong>{item.cve}</strong><small>{item.system} · {item.component}</small></span>
      <span className={styles.severity} data-risk={item.severity}>{severity[item.severity]}</span>
      <span className={styles.status} data-active={latest.active}>
        {latest.active ? <ShieldAlert size={16} /> : <CheckCircle2 size={16} />}{status(item, step)}
      </span>
      <span className={styles.incident}>{latest.open ? "Open incident" : latest.episode ? "Resolved incident" : "No incident"}</span>
      <ChevronDown className={styles.chevron} size={18} />
    </summary>
    <div className={styles.detail}>
      <h3>Simulated history <span>Brasília time</span></h3>
      <ol>{item.history.slice(0, step + 1).map((event, index) => <li key={event.timestamp}>
        <time dateTime={event.timestamp}>{date.format(new Date(event.timestamp))}</time>
        <div><strong>{status(item, index)}</strong>
          <span>{event.episode ? `Incident ${event.episode} · ${event.open ? "Open" : "Resolved"}` : "Tracking without an incident"}</span>
        </div>
        {event.alert ? <span className={styles.alert}><Bell size={15} />
          {event.alert === "TRIGGER" ? "Opening alert" : "Recovery alert"}
        </span> : <span>No new alert</span>}
      </li>)}</ol>
    </div>
  </details>;
}
