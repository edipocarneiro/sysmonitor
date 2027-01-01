"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import styles from "./security.module.css";

type Status = {
  minutes: number; running: boolean; nextAt?: string; failedAt?: string;
  collectedAt?: string; total?: number; opened?: number; eligible: number;
};
const date = (iso: string) => new Date(iso).toLocaleString("en-US");
const intervals = new Map([[15, "15 minutes"], [60, "1 hour"], [360, "6 hours"], [1440, "24 hours"]]);
const message = (e: unknown) => e instanceof ApiError ? e.message : "Connection failed. Check collection status.";

export function Collection({ root, revision, slug, admin, source }: {
  root: string; revision: string; slug: string; admin: boolean; source: "MANAGED" | "EXTERNAL";
}) {
  const url = root + "/collection/" + source;
  const query = url + "?revision=" + encodeURIComponent(revision);
  const [state, setState] = useState<Status>();
  const [choice, select] = useState<number>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, reload] = useState(0);
  const minutes = choice ?? (state?.minutes || 60);

  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    function read() {
      apiFetch<Status>(query, { signal: controller.signal }).then(data => {
        if (controller.signal.aborted) return;
        setState(data);
        if (data.nextAt) {
          const delay = Math.max(5000, Math.min(60000, Date.parse(data.nextAt) - Date.now()));
          timer = setTimeout(read, data.running ? 5000 : delay);
        }
      }).catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    }
    read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [busy, query, refresh]);

  async function change(interval?: number) {
    setBusy(true);
    setError("");
    try {
      if (interval === undefined) await apiFetch(query, { method: "POST" });
      else await apiFetch(url, { method: "PUT", body: JSON.stringify({ revision, minutes: interval }) });
      select(undefined);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  return <section className={styles.results} aria-label="Automatic collection">
    <h2>Automatic collection</h2>
    {error && <div role="alert">{error} <button className="secondary-button"
      onClick={() => { setError(""); reload(n => n + 1); }}>Refresh status</button></div>}
    {!state && !error && <p role="status">Checking schedule…</p>}
    {state && <>
      <p role="status"><strong>{state.minutes ? "Active every " + intervals.get(state.minutes) : "Disabled"}</strong>
        {state.running ? " · In progress" : state.nextAt ? " · Next collection at " + date(state.nextAt) : ""}</p>
      {state.failedAt && <p role="alert">Failed at {date(state.failedAt)}. Check the connection and the 5,000 finding limit. The last valid result is still available.</p>}
      {state.collectedAt && <p>Last collected at {date(state.collectedAt)} · Findings read {state.total} · High or critical CVEs {state.eligible} · New incidents {state.opened}</p>}
      <p>Monitor reads available reports and opens one incident per active high or critical CVE in this project. Resolve incidents manually. {source === "MANAGED" && "Import new files to update findings."}</p>
      <Link href={"/org/" + encodeURIComponent(slug) + "/operations?tab=incidents&q=cvENGINE"}>View active cvENGINE incidents</Link>
      {admin && <div className={styles.schedule}>
        <label>Collection interval
          <select disabled={busy} value={minutes} onChange={e => select(Number(e.target.value))}>
            {Array.from(intervals, ([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <div className={styles.actions}>
          {state.minutes !== minutes && <button disabled={busy} className="primary-button"
            onClick={() => change(minutes)}>{state.minutes ? "Save interval" : "Enable collection"}</button>}
          {state.minutes > 0 && <>
            <button disabled={busy || state.running} className="secondary-button" onClick={() => change()}>Collect now</button>
            <button disabled={busy} className="secondary-button" onClick={() => change(0)}>Pause collection</button>
          </>}
        </div>
      </div>}
    </>}
  </section>;
}
