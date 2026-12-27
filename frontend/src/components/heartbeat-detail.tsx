"use client";

import { AlertTriangle, CheckCircle2, Clock3, HeartPulse, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
import { HeartbeatHistory, HeartbeatMonitor } from "@/lib/monitoring";

export function HeartbeatDetail({ slug, monitor, environmentName, onClose }: { slug: string; monitor: HeartbeatMonitor; environmentName?: string; onClose?: () => void }) {
  const [history, setHistory] = useState<HeartbeatHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      setHistory(await apiFetch<HeartbeatHistory>(`/api/v1/orgs/${slug}/monitors/heartbeats/${monitor.id}/history?size=20`));
    } catch (reason) {
      setHistory(null);
      setError(reason instanceof Error ? reason.message : "Could not load the heartbeat history.");
    } finally {
      setLoading(false);
    }
  }, [monitor.id, slug]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const schedule = useMemo(() => heartbeatSchedule(monitor), [monitor]);
  const visualState = monitor.enabled ? monitor.state.toLowerCase() : "paused";

  return <aside className="heartbeat-detail" aria-labelledby={`heartbeat-detail-${monitor.id}`} aria-live="polite">
    <header className="heartbeat-detail-heading">
      <div><HeartPulse/><span><h2 id={`heartbeat-detail-${monitor.id}`}>{monitor.name}</h2>{environmentName && <p>{environmentName}</p>}</span></div>
      <div className="heartbeat-detail-actions"><span className={`heartbeat-state ${visualState}`}>{monitor.enabled ? heartbeatStateLabel(monitor.state) : "Paused"}</span>{onClose && <button type="button" className="icon-button" onClick={onClose} aria-label="Close heartbeat detail"><X/></button>}</div>
    </header>

    <p className="heartbeat-state-copy">{heartbeatStateDescription(monitor, schedule.missingAt)}</p>

    <dl className="heartbeat-facts">
      <Fact label="Last signal" value={monitor.lastReceivedAt ? formatDate(monitor.lastReceivedAt) : "Not yet received"}/>
      <Fact label="Next expected" value={schedule.nextExpectedAt ? formatDate(schedule.nextExpectedAt) : "After the first signal"}/>
      <Fact label="Absence confirmed" value={schedule.missingAt ? formatDate(schedule.missingAt) : "After the first signal"}/>
      <Fact label="Evaluation rule" value={`Every ${formatDuration(monitor.expectedIntervalSeconds)} + ${formatDuration(monitor.gracePeriodSeconds)} tolerance`}/>
    </dl>

    <details className="heartbeat-technical-details">
      <summary>Heartbeat technical data</summary>
      <dl className="heartbeat-technical-facts">
        <Fact label="Last delay" value={monitor.lastLateAt ? formatDate(monitor.lastLateAt) : "Never registered"}/>
        <Fact label="Last absence" value={monitor.lastMissingAt ? formatDate(monitor.lastMissingAt) : "Never registered"}/>
        <Fact label="Expected interval" value={formatDuration(monitor.expectedIntervalSeconds)}/>
        <Fact label="Tolerance" value={formatDuration(monitor.gracePeriodSeconds)}/>
        <Fact label="Token identifier" value={`•••${monitor.tokenHint}`}/>
      </dl>
    </details>

    <section className="heartbeat-receipts" aria-labelledby={`heartbeat-history-${monitor.id}`}>
      <header><div><h3 id={`heartbeat-history-${monitor.id}`}>Recent signals</h3><p>Latest signals accepted and stored by the platform.</p></div>{history && <span>Query for {formatTime(history.generatedAt)}</span>}</header>
      {loading && <div className="heartbeat-history-state"><RefreshCw className="spin"/><span>Loading history…</span></div>}
      {error && <div className="heartbeat-history-state error" role="alert"><AlertTriangle/><span><strong>History unavailable</strong>{error}</span><button type="button" className="text-action" onClick={() => void load()}>Try again</button></div>}
      {!loading && history && history.receipts.length === 0 && <div className="heartbeat-history-state empty"><Clock3/><span><strong>No retained signal</strong>The heartbeat still has no receptions in the operational history.</span></div>}
      {!loading && history && history.receipts.length > 0 && <ol className="heartbeat-receipt-list">{history.receipts.map((receipt, index) => {
        const previous = history.receipts[index + 1];
        const elapsed = previous ? Math.max(0, (Date.parse(receipt.timestamp) - Date.parse(previous.timestamp)) / 1000) : null;
        return <li key={receipt.id}><CheckCircle2/><span><strong>Signal received</strong><time dateTime={receipt.timestamp}>{formatDate(receipt.timestamp)}</time></span><small>{elapsed == null ? "Oldest displayed record" : `${formatDuration(elapsed)} after the previous signal`}</small></li>;
      })}</ol>}
    </section>
  </aside>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
function heartbeatSchedule(monitor: HeartbeatMonitor) { if (!monitor.lastReceivedAt) return { nextExpectedAt: undefined, missingAt: undefined }; const received = Date.parse(monitor.lastReceivedAt); return { nextExpectedAt: new Date(received + monitor.expectedIntervalSeconds * 1000).toISOString(), missingAt: new Date(received + (monitor.expectedIntervalSeconds + monitor.gracePeriodSeconds) * 1000).toISOString() }; }
function heartbeatStateLabel(value: HeartbeatMonitor["state"]) { return ({ OK: "On time", LATE: "Late", MISSING: "Ausente", UNKNOWN: "No reading" })[value]; }
function heartbeatStateDescription(monitor: HeartbeatMonitor, missingAt?: string) { if (!monitor.enabled) return "The routine is paused and will not be evaluated until it is enabled again."; if (monitor.state === "MISSING") return "The signal has exceeded the set range and tolerance. Unavailability is confirmed for this routine."; if (monitor.state === "LATE") return `The expected interval is over; the signal is within tolerance until ${missingAt ? formatDate(missingAt) : "confirmation of absence"}.`; if (monitor.state === "OK") return "The last signal arrived within the expected window. For backup routines, this confirms that the configured validation was completed before upload."; return "The routine has not yet sent the first sign; the state should not be interpreted as healthy."; }
function formatDate(value: string) { return new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "medium" }).format(new Date(value)); }
function formatTime(value: string) { return new Intl.DateTimeFormat("en-US", { timeStyle: "short" }).format(new Date(value)); }
function formatDuration(value: number) { const seconds = Math.round(value); if (seconds >= 86400 && seconds % 86400 === 0) return `${seconds / 86400} ${seconds === 86400 ? "day" : "days"}`; if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600} h`; if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`; return `${seconds} s`; }
