"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import styles from "./security.module.css";
import { Managed } from "./managed";
import { Collection } from "./collection";

type Connection = { origin: string; project: string; revision: string; verifiedAt: string };
type Settings = { canManage: boolean; connection: Connection | null; managedAvailable?: boolean };
const severity = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Informational", unknown: "Unknown" };
const changes = { new: "New", changed: "Changed", unchanged: "Unchanged", resolved: "Resolved" };
type Page = {
  page: number;
  total: number;
  queriedAt: string;
  hasMore: boolean;
  items: { id: number; cve: string; severity: keyof typeof severity; diff: keyof typeof changes | null;
    system?: string; environment?: string; observedAt?: string }[];
};

function time(value: string) {
  return new Date(value).toLocaleString("en-US", { timeZone: "America/Sao_Paulo" });
}

export function Provider({ slug }: { slug: string }) {
  const root = `/api/v1/orgs/${encodeURIComponent(slug)}/security/cvengine`;
  const [settings, setSettings] = useState<Settings>();
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState("");
  const [signin, setSignin] = useState(false);
  const [local, setLocal] = useState<boolean>();
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<Settings>(root, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setSettings(data);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) setSignin(true);
      else setFailure(error instanceof ApiError && error.status === 403
        ? "Access denied for this organization." : "Could not load settings.");
    });
    return () => controller.abort();
  }, [root, attempt]);

  function refresh() {
    setSettings(undefined);
    setFailure("");
    setAttempt(value => value + 1);
  }

  if (signin) return <Link className="primary-button" href={"/login?" + new URLSearchParams({ securityOrg: slug })}>
    Entrar na Security center
  </Link>;
  if (failure) return <div role="alert"><p>{failure}</p>
    <button className="secondary-button" onClick={refresh}>Try again</button></div>;
  if (!settings) return <p role="status">Checking organization connection…</p>;
  const managed = settings.managedAvailable && (local ?? !settings.connection);
  return <>
    {settings.managedAvailable && <div className={styles.sources} role="group" aria-label="Instance">
      <button aria-pressed={managed} onClick={() => setLocal(true)}>Managed by Monitor</button>
      <button aria-pressed={!managed} onClick={() => setLocal(false)}>External instance</button>
    </div>}
    {managed ? <Managed root={root} slug={slug} admin={settings.canManage}
      results={revision => <Results root={root + "/managed"} revision={revision} managed />} />
      : <ConnectionPanel settings={settings} root={root} slug={slug} refresh={refresh} />}
  </>;
}

function ConnectionPanel({ settings, root, refresh, slug }: { settings: Settings; root: string; slug: string; refresh: () => void }) {
  const { connection, canManage } = settings;
  const [mode, setMode] = useState<"view" | "edit" | "remove">("view");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const remove = mode === "remove" && connection;
    setSaving(true);
    setError("");
    const token = form.elements.namedItem("token");
    if (token instanceof HTMLInputElement) token.value = "";
    try {
      if (remove) await apiFetch(root + "?revision=" + connection.revision, { method: "DELETE" });
      else await apiFetch(root, { method: "PUT", body: JSON.stringify({
        origin: data.get("origin"), project: data.get("project"), token: data.get("token"), revision: connection?.revision,
      }) });
      refresh();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not confirm the change. Reload settings.");
    } finally {
      setSaving(false);
    }
  }

  return <section className={styles.provider} aria-label="cvENGINE connection">
    <h2>{connection ? `Project · ${connection.project}` : "No instance connected"}</h2>
    {connection ? <p>{connection.origin} · Connection verified at {time(connection.verifiedAt)} (Brasília)</p>
      : <p>Verify the connection to see actual results.
        {!canManage && " An organization administrator can configure access."}</p>}
    {mode === "view" && <>
      {canManage && <div className={styles.actions}>
        <button className="secondary-button" onClick={() => setMode("edit")}>
          {connection ? "Edit connection" : "Connect instance"}
        </button>
        {connection && <button className="secondary-button" onClick={() => setMode("remove")}>Disconnect</button>}
      </div>}
      {connection && <>
        <Collection key={root + connection.revision} source="EXTERNAL" admin={canManage} slug={slug} root={root} revision={connection.revision} />
        <Results root={root} revision={connection.revision} />
      </>}
    </>}
    {canManage && mode !== "view" && <form onSubmit={submit} autoComplete="off">
      {connection && <p>Changing or removing a connection pauses automatic collection.</p>}
      {mode === "remove" ? <p>Remove this connection and credential? Data in cvENGINE will be retained.</p> : <>
        <p>Use a read-only credential limited to this project. Confirm the domain before submitting. Validation reads one page without starting a scan.</p>
        <label>Instance HTTPS address
          <input type="url" name="origin" required maxLength={255} defaultValue={connection?.origin}
            placeholder="https://reports.example.test" autoCapitalize="none" />
        </label>
        <label>Project ID
          <input name="project" required maxLength={100} defaultValue={connection?.project} autoCapitalize="none" />
        </label>
        <label>Read-only credential
          <input type="password" name="token" autoComplete="new-password" required maxLength={512} />
        </label>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className="primary-button" disabled={saving}>{saving ? "Please wait…" : mode === "remove" ? "Confirm removal" : "Validate and save"}</button>
        <button className="secondary-button" type="button" disabled={saving} onClick={() => { setMode("view"); setError(""); }}>Cancel</button>
      </div>
    </form>}
  </section>;
}

function Results({ root, revision, managed }: { root: string; revision: string; managed?: boolean }) {
  const [result, setResult] = useState<Page>();
  const [failure, setFailure] = useState("");
  const [loading, setLoading] = useState(false);
  async function load(page: number) {
    setLoading(true);
    setFailure("");
    try {
      setResult(await apiFetch<Page>(`${root}/findings?revision=${revision}&page=${page}`));
    } catch {
      setResult(undefined);
      setFailure("Query unavailable. Check the connection and try again.");
    } finally {
      setLoading(false);
    }
  }
  return <div className={styles.results}>
    <h2>CVE findings</h2>
    <p>Results show matches by asset. A CVE can appear more than once.
      {managed ? "The comparison uses the last two imports for each environment. Totals include resolved findings."
        : "Changes reflect the last two provider checks."}</p>
    <div className={styles.actions}>
      <button className="primary-button" disabled={loading} onClick={() => load(1)}>
        {loading ? "Loading…" : result ? "Refresh results" : "View results"}
      </button>
    </div>
    {failure && <p role="alert">{failure}</p>}
    {result && !loading && <>
      <p role="status">{result.total === 0 ? "No CVE findings." : `${result.total} total · Page ${result.page}`}
        {" · "}{time(result.queriedAt)} (Brasília)</p>
      <ul>{result.items.map(item => <li key={item.id}>
        <strong>{item.cve}</strong>
        <span className={styles.severity} data-risk={item.severity}>{severity[item.severity]}</span>
        <span>{item.diff ? changes[item.diff] : "No comparison"}</span>
        {managed && item.observedAt && <small className={styles.scope}>
          {item.system} · {item.environment} · Collected at {time(item.observedAt)} (Brasília)
        </small>}
      </li>)}</ul>
      {(result.page > 1 || result.hasMore) && <div className={styles.actions}>
        <button className="secondary-button" disabled={result.page === 1} onClick={() => load(result.page - 1)}>Previous</button>
        <button className="secondary-button" disabled={!result.hasMore} onClick={() => load(result.page + 1)}>Next</button>
      </div>}
    </>}
  </div>;
}
