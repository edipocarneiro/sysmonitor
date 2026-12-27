"use client";

import { useSearchParams } from "next/navigation";
import { reviewOptions, reviewQuery, type ReviewOptions } from "@/lib/incident-review";
import { readPreference, savePreference } from "@/lib/display-preferences";

import { Maximize2, Minimize2, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import type { TenantDashboardSummary } from "@/lib/monitoring";

type Result = { path: string; data?: TenantDashboardSummary; error?: string };
const refreshIntervals = [30, 60, 300, 0];

export function useReadingClock() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    queueMicrotask(tick);
    const timer = window.setInterval(tick, 5000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

export function useLiveSummary(resource: string) {
  const options = reviewOptions(useSearchParams());
  function setOptions(next: ReviewOptions) {
    const url = new URL(window.location.href);
    for (const key of ["period", "incidentPage", "incidentFilter"]) url.searchParams.delete(key);
    reviewQuery(next).forEach((value, key) => url.searchParams.set(key, value));
    window.history.replaceState(null, "", url.pathname + url.search);
  }
  const query = reviewQuery(options);
  const path = resource + (query.size ? "?" + query : "");
  const [result, setResult] = useState<Result>();
  const [interval, setIntervalSeconds] = useState(30);
  const [revision, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const loaded = useRef("");
  const now = useReadingClock();
  useEffect(() => {
    const saved = readPreference("interval");
    if (saved && refreshIntervals.includes(Number(saved)))
      queueMicrotask(() => setIntervalSeconds(Number(saved)));
  }, []);
  useEffect(() => {
    let active = true;
    let pending = false;
    let timer: number | undefined;
    const controller = new AbortController();
    async function fetchSummary() {
      if (!active || pending) return;
      window.clearTimeout(timer);
      pending = true;
      setBusy(true);
      try {
        const data = await apiFetch<TenantDashboardSummary>(path, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        if (active) {
          loaded.current = path + ":" + revision;
          setResult({ path, data });
        }
      } catch (reason) {
        if (active)
          setResult({
            path,
            error:
              reason instanceof Error && reason.name !== "TimeoutError"
                ? reason.message
                : "A consulta excedeu 15 segundos.",
          });
      } finally {
        pending = false;
        if (active) {
          setBusy(false);
          if (interval && !document.hidden) timer = window.setTimeout(fetchSummary, interval * 1000);
        }
      }
    }
    function resume() {
      if (document.hidden) window.clearTimeout(timer);
      else if (interval) void fetchSummary();
    }
    if (interval || loaded.current !== path + ":" + revision) queueMicrotask(fetchSummary);
    else
      queueMicrotask(() => {
        if (active) setBusy(false);
      });
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [interval, revision, path]);
  // Keep controls mounted during a period change, never display another tenant's readings.
  const changing = !!result?.data && result.path !== path && result.path.split("?")[0] === resource;
  const current = result?.path === path || changing ? result : undefined;
  const age = current?.data ? Math.max(0, Math.floor((now - Date.parse(current.data.generatedAt)) / 1000)) : 0;
  return {
    data: current?.data,
    error: current?.error,
    loading: !current,
    busy,
    age,
    interval,
    options,
    setOptions,
    changing,
    expired: age > (interval || 60) + 15,
    refresh: () => reload((value) => value + 1),
    change: (seconds: number) => {
      setIntervalSeconds(seconds);
      savePreference("interval", String(seconds));
    },
  };
}

export function LiveControls({ live }: { live: ReturnType<typeof useLiveSummary> }) {
  const [wall, setWall] = useState(false);
  useEffect(() => {
    const leave = () => {
      if (!document.fullscreenElement) setWall(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setWall(false);
    };
    document.addEventListener("fullscreenchange", leave);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", leave);
      document.removeEventListener("keydown", escape);
      if (document.fullscreenElement === document.documentElement) void document.exitFullscreen();
    };
  }, []);
  function toggleWall() {
    setWall(!wall);
    if (wall && document.fullscreenElement) void document.exitFullscreen();
    else if (!wall && document.fullscreenEnabled)
      void document.documentElement.requestFullscreen().catch(() => {});
  }
  return (
    <div className="live-controls" data-wall={wall}>
      {live.data && (
        <time
          dateTime={live.data.generatedAt}
          title={new Date(live.data.generatedAt).toLocaleString("pt-BR")}
          data-expired={live.expired}
        >
          {live.expired ? "Resumo desatualizado" : "Consulta"} ·{" "}
          {live.age < 5
            ? "agora"
            : "há " + (live.age < 60 ? live.age + " s" : Math.floor(live.age / 60) + " min")}
        </time>
      )}
      <select
        aria-label="Atualização automática"
        value={live.interval}
        onChange={(event) => live.change(Number(event.target.value))}
      >
        {refreshIntervals.map((seconds) => (
          <option key={seconds} value={seconds}>
            {seconds === 0 ? "Manual" : seconds === 30 ? "A cada 30 s" : "A cada " + seconds / 60 + " min"}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="secondary-button"
        aria-label="Atualizar"
        disabled={live.busy}
        onClick={live.refresh}
      >
        <RefreshCw />
        <span>Atualizar</span>
      </button>
      <button
        type="button"
        className="secondary-button"
        title={wall ? "Sair da tela cheia" : "Tela cheia"}
        aria-label={wall ? "Sair da tela cheia" : "Tela cheia"}
        aria-pressed={wall}
        onClick={toggleWall}
      >
        {wall ? <Minimize2 /> : <Maximize2 />}
      </button>
    </div>
  );
}
