"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import styles from "./security.module.css";
import { Collection } from "./collection";

type Binding = { enabled: boolean; revision?: string; project?: string; changedAt?: string };
type System = { name: string; environments: { id: string; name: string; enabled: boolean }[] };
type Inventory = { content: System[]; totalPages: number };
type Summary = { system: string; environment: string; active: number; new: number; changed: number;
  unchanged: number; resolved: number; duplicates: number; observedAt: string };
type Preview = Summary & { proof: string; duplicate?: boolean };
type Upload = { revision: string; environmentId: string; observedAt: string; format: string; file: string };
type Activity = { action: string; at: string; actor: string };
type History = { items: Summary[]; hasMore: boolean };
const activityLabels: Record<string, string> = {
  CVENGINE_ACTIVATE: "Integration enabled", CVENGINE_ROTATE: "Credential rotated",
  CVENGINE_REVOKE: "Credential revoked", CVENGINE_READ: "Results viewed",
  CVENGINE_IMPORT: "Report imported", CVENGINE_CONNECTED: "External connection saved",
  CVENGINE_DISCONNECTED: "External connection removed",
  CVENGINE_MANAGED_SCHEDULE: "Managed collection scheduled", CVENGINE_MANAGED_PAUSE: "Managed collection paused",
  CVENGINE_MANAGED_COLLECT: "Managed collection requested", CVENGINE_EXTERNAL_SCHEDULE: "External collection scheduled",
  CVENGINE_EXTERNAL_PAUSE: "External collection paused", CVENGINE_EXTERNAL_COLLECT: "External collection requested",
};
const date = (value: string) => new Date(value).toLocaleString("en-US");
const errorText = (e: unknown) => e instanceof ApiError ? e.message : "Connection failed. Refresh to check the status.";

function useRead<T>(url: string) {
  const [state, setState] = useState<{ url: string; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<T>(url, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setState({ url, data });
    }).catch(e => {
      if (!controller.signal.aborted) setState({ url, error: errorText(e) });
    });
    return () => controller.abort();
  }, [url]);
  return state?.url === url ? state : undefined;
}

export function Managed({ root, slug, admin, results }: {
  root: string; slug: string; admin: boolean; results: (revision: string) => ReactNode;
}) {
  const [attempt, retry] = useState(0);
  const [notice, setNotice] = useState("");
  const url = root + "/managed";
  const status = useRead<Binding>(url + "?refresh=" + attempt);
  const [pending, setPending] = useState<"rotate" | "revoke">();
  const [panel, setPanel] = useState<"import" | "history" | "audit">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = status?.data;

  function refresh(message: string) {
    setPending(undefined);
    setPanel(undefined);
    setError("");
    setNotice(message);
    retry(n => n + 1);
  }
  async function action(kind: "activate" | "rotate" | "revoke" | "test") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (kind === "test") {
        await apiFetch(url + "/findings?page=1&revision=" + current?.revision);
        setNotice("Connection verified. Project access granted.");
      } else {
        await apiFetch(url, { method: "POST", body: JSON.stringify({ action: kind, revision: current?.revision }) });
        refresh(kind === "activate" ? "Integration enabled." : kind === "rotate" ? "Credential rotated."
          : "Integration disabled. History retained.");
      }
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  if (!status) return <p role="status">Checking project…</p>;
  if (!current) return <div role="alert">{status.error} <button className="secondary-button"
    onClick={() => refresh("")}>Try again</button></div>;
  const enabled = current.enabled && current.revision;
  return <section className={styles.provider} aria-label="Managed project">
    <h2>{enabled ? "Integration active" : "Integration disabled"}</h2>
    {current.project && <p>Project {current.project} · {date(current.changedAt!)}</p>}
    {!enabled && <p>{admin ? "Enable a dedicated project for this organization to import complete reports. No scans will run."
      : "An administrator can enable this integration for the organization."}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error} <button className="secondary-button" onClick={() => refresh("")}>Reload</button></p>}
    {admin && (pending ? <div className={styles.results}>
      <p>{pending === "rotate" ? "Rotating the credential pauses automatic collection. Enable collection again after rotation."
        : "Revoking access stops queries and imports for this organization. Reports will be retained."}</p>
      <div className={styles.actions}>
        <button className="primary-button" disabled={busy} onClick={() => action(pending)}>
          {pending === "rotate" ? "Confirm rotation" : "Revoke and disable"}</button>
        <button className="secondary-button" disabled={busy} onClick={() => setPending(undefined)}>Cancel</button>
      </div>
    </div> : <>
      <div className={styles.actions}>
        {enabled ? <>
          <button className="primary-button" disabled={busy} onClick={() => setPanel("import")}>Import report</button>
          <button className="secondary-button" disabled={busy} onClick={() => action("test")}>Test connection</button>
        </> : <button className="primary-button" disabled={busy} onClick={() => action("activate")}>Enable integration</button>}
        {current.project && <button className="secondary-button" onClick={() => setPanel("history")}>History</button>}
        <button className="secondary-button" onClick={() => setPanel("audit")}>Audit</button>
      </div>
      {panel === "import" && enabled && <ImportForm url={url} slug={slug} revision={enabled}
        close={() => setPanel(undefined)} done={refresh} />}
      {(panel === "history" || panel === "audit") && <Log key={panel} root={root} audit={panel === "audit"}
        close={() => setPanel(undefined)} />}
      {enabled && !panel && <details>
        <summary>Manage credential</summary>
        <p>Read-only access. Monitor encrypts the credential and never displays its value.</p>
        <div className={styles.actions}>
          <button className="secondary-button" disabled={busy} onClick={() => setPending("rotate")}>Rotate credential</button>
          <button className="secondary-button" disabled={busy} onClick={() => setPending("revoke")}>Disable integration</button>
        </div>
      </details>}
    </>)}
    {enabled && !pending && !panel && <>
      <Collection key={root + enabled} source="MANAGED" admin={admin} slug={slug} root={root} revision={enabled} />
      {results(enabled)}
    </>}
  </section>;
}

function Pagination({ page, more, go }: { page: number; more: boolean; go: (n: number) => void }) {
  if (page === 1 && !more) return null;
  return <div className={styles.actions}>
    <button type="button" className="secondary-button" disabled={page === 1} onClick={() => go(page - 1)}>Previous</button>
    <button type="button" className="secondary-button" disabled={!more} onClick={() => go(page + 1)}>Next</button>
  </div>;
}

function Log({ root, audit, close }: { root: string; audit: boolean; close: () => void }) {
  const [page, go] = useState(1);
  const result = useRead<History | Activity[]>(root + (audit ? "/activity" : "/managed/reports") + "?page=" + page);
  const data = result?.data;
  return <div className={styles.results}>
    <h2>{audit ? "Access and change log" : "Import history"}</h2>
    {!result && <p role="status">Loading…</p>}
    {result?.error && <p role="alert">{result.error}</p>}
    {data && <>
      {(Array.isArray(data) ? data : data.items).length === 0 && <p>No records on this page.</p>}
      <ul className={styles.timeline}>{Array.isArray(data) ? data.map((item, i) => <li key={i}>
        <strong>{activityLabels[item.action] ?? item.action}</strong><p>{date(item.at)} · Account ID {item.actor}</p>
      </li>) : data.items.map((item, i) => <li key={i}>
        <strong>{item.system} · {item.environment}</strong><p>Collected at {date(item.observedAt)}</p>
        <Counts value={item} />
      </li>)}</ul>
      <Pagination page={page} more={Array.isArray(data) ? data.length === 10 : data.hasMore} go={go} />
    </>}
    <button className="secondary-button" onClick={close}>Close</button>
  </div>;
}

function Counts({ value }: { value: Summary }) {
  return <p>{value.active} active · {value.new} new · {value.changed} changed · {value.unchanged} unchanged
    {" · "}{value.resolved} resolved · {value.duplicates} duplicates ignored</p>;
}

function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(file);
  });
}

function ImportForm({ url, slug, revision, close, done }: {
  url: string; slug: string; revision: string; close: () => void; done: (text: string) => void;
}) {
  const [page, go] = useState(1);
  const inventory = useRead<Inventory>("/api/v1/orgs/" + encodeURIComponent(slug) + "/systems?size=50&page=" + (page - 1));
  const [review, setReview] = useState<{ preview: Preview; upload: Upload }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const file = fields.get("file");
      if (!review && (!(file instanceof File) || !file.size || file.size > 1048576 || !/\.(csv|json)$/i.test(file.name))) {
        setError("Choose a nonempty .csv or .json file up to 1 MiB.");
        return;
      }
      const upload = review?.upload ?? { revision, environmentId: String(fields.get("environment")),
        observedAt: new Date(String(fields.get("observed"))).toISOString(),
        format: (file as File).name.toLowerCase().endsWith(".csv") ? "csv" : "json",
        file: await encode(file as File) };
      const result = await apiFetch<Preview>(url + "/reports", { method: "POST",
        body: JSON.stringify({ ...upload, proof: review?.preview.proof }) });
      if (result.duplicate) done("Report already imported. No changes applied.");
      else if (review) done("Report imported. Active findings in this environment · " + result.active);
      else setReview({ preview: result, upload });
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  return <form onSubmit={submit}>
    {review ? <>
      <div className={styles.review} role="status">
        <h3>{review.preview.system} · {review.preview.environment}</h3>
        <p>Collected at {date(review.upload.observedAt)}</p>
        <Counts value={review.preview} />
      </div>
      <label className={styles.confirm}><input required type="checkbox" />
        I confirm that this report covers the entire environment. Missing findings will be marked as resolved.</label>
    </> : <>
      <h2>Import full report</h2>
      <p>One file per environment, up to 1 MiB and 5,000 findings. Use Trivy v2 package JSON with CVEs, JSON with a findings list or <a download="modelo.csv" href="data:text/csv;charset=utf-8,asset%2Ccve%2Cseverity%0A">download the CSV template</a>.</p>
      <details><summary>File format</summary>
        <p>Use UTF-8 and the fields asset, cve and severity. Keep asset identifiers consistent across imports. Accepted severities are critical, high, medium, low, info and unknown.</p>
        <code>{'{"findings":[{"asset":"portal","cve":"CVE-2099-0001","severity":"high"}]}'}</code>
      </details>
      {inventory?.error && <p role="alert">{inventory.error}</p>}
      <label>System and environment
        <select key={page} name="environment" defaultValue="" required disabled={busy || !inventory?.data}>
          <option value="">{inventory ? "Select destination" : "Loading…"}</option>
          {inventory?.data?.content.flatMap(s => s.environments.filter(e => e.enabled)
            .map(e => <option key={e.id} value={e.id}>{s.name} · {e.name}</option>))}
        </select>
      </label>
      {inventory?.data && <>
        {!inventory.data.content.some(s => s.environments.some(e => e.enabled)) &&
          <p>No active environments on this page. Check <a href={"/org/" + slug + "/systems"}>Systems</a>.</p>}
        <Pagination page={page} more={page < inventory.data.totalPages} go={go} />
      </>}
      <label>Collection date and time (local time)<input type="datetime-local" name="observed" required disabled={busy} /></label>
      <label>Report file<input type="file" accept=".json,.csv" name="file" required disabled={busy} /></label>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className={styles.actions}>
      <button className="primary-button" disabled={busy || !inventory?.data}>
        {busy ? "Processing…" : review ? "Confirm import" : "Review preview"}</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={close}>Cancel</button>
    </div>
  </form>;
}
