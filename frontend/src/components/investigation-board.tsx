"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  Link2,
  ChartNoAxesGantt,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  GitCompareArrows,
  ListTree,
  Maximize2,
  Pause,
  Pin,
  PinOff,
  Play,
  RadioTower,
  RefreshCw,
  Rewind,
  SlidersHorizontal,
  Workflow,
} from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import {
  caption,
  clock,
  collect,
  failureSpans,
  investigationHref,
  kinds,
  labels,
  magnitude,
  measure,
  moment,
  momentSlot,
  periods,
  precise,
  resource,
  sequence,
  seriesKey,
  signal,
  value,
  windowSummary,
  type Investigation,
  type Change,
  type Mode,
  type ReplayOptions,
  type Row,
} from "@/lib/investigation";
import { ImpactMap, sourceIcons } from "./impact-map";

const modes = [
  { id: "duty", label: "Timeline", icon: ChartNoAxesGantt },
  { id: "map", label: "Impact", icon: Workflow },
  { id: "sequence", label: "Sequence", icon: ListTree },
] as const;
const cellTime = (data: Investigation, i: number) => clock(moment(data, i), data.window.stepSeconds >= 900);
type Props = { slug: string; options?: ReplayOptions; refreshId?: string; standalone?: boolean };
type PinEntry = { row: Row; links: Investigation["deployments"]; from: string; to: string };
const pinLimit = 4;

function focusPanel(panel: HTMLElement | null) {
  panel?.focus({ preventScroll: true });
  panel?.scrollIntoView({ block: "start" });
}

export function InvestigationBoard(props: Props) {
  return <Board key={props.slug + JSON.stringify(props.options || {})} {...props} />;
}

function Board({ slug, options = {}, refreshId, standalone }: Props) {
  const [mode, setMode] = useState<Mode>(options.mode || "duty");
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [earliest] = useState(() => Date.now() - 179.99 * 86400000);
  const [period, setPeriod] = useState(options.period || "1h");
  const [page, setPage] = useState(options.page || 0);
  const [end, setEnd] = useState(options.end);
  const [focus, setFocus] = useState(options.focus);
  const [point, setPoint] = useState<number | undefined>(options.slot);
  const [playing, setPlaying] = useState(false);
  const [compared, setCompared] = useState(false);
  const [pins, setPins] = useState<PinEntry[]>([]);
  const [onlyFailures, setOnlyFailures] = useState(false);
  const [group, setGroup] = useState("none");
  const [collapsed, setCollapsed] = useState(false);
  const [showTimes, setShowTimes] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const track = useRef<HTMLElement>(null);
  const evidence = useRef<HTMLElement>(null);
  const [reload, setReload] = useState(0);
  const [response, setResponse] = useState<{ path: string; data?: Investigation; failure?: number }>();
  const [selected, setSelected] = useState(options.focus);
  const [eventPage, setEventPage] = useState(0);
  const loaded = useRef("");
  const params = new URLSearchParams({ period, page: String(page) });
  if (options.systemId) params.set("systemId", options.systemId);
  if (options.serverId) params.set("serverId", options.serverId);
  if (focus) params.set("focus", focus);
  if (end) params.set("end", end);
  const path = "/api/v1/orgs/" + encodeURIComponent(slug) + "/investigation?" + params;
  const frozen = point !== undefined || !!end || playing;
  const trigger = frozen ? null : refreshId;

  useEffect(() => {
    if (frozen && loaded.current === path) return;
    const controller = new AbortController();
    let pending = false;
    async function read() {
      if (pending || controller.signal.aborted) return;
      pending = true;
      try {
        const data = await apiFetch<Investigation>(path, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]),
        });
        if (!data?.window || !Array.isArray(data.samples)) throw new Error();
        if (!controller.signal.aborted) {
          loaded.current = path;
          setResponse({ path, data });
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setResponse({ path, failure: error instanceof ApiError ? error.status : 0 });
      } finally {
        pending = false;
      }
    }
    void read();
    const timer =
      standalone && !frozen
        ? window.setInterval(() => {
            if (!document.hidden) void read();
          }, 30000)
        : undefined;
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [path, trigger, reload, standalone, frozen]);

  const result = response?.path === path ? response : undefined;
  const data = result?.data;
  const pageRows = useMemo(() => (data ? collect(data) : []), [data]);
  const pinned = useMemo(
    () =>
      pins.filter((p) => data?.historyAvailable && p.from === data.window.from && p.to === data.window.to),
    [data, pins],
  );
  const rows = useMemo(() => {
    const extra = pinned.filter(
      (p) => !pageRows.some((r) => seriesKey(r.source) === seriesKey(p.row.source)),
    );
    return [...pageRows, ...extra.map((p) => p.row)];
  }, [pageRows, pinned]);
  const mapData = useMemo(() => {
    if (!data || !pinned.length) return data;
    const links = new Map(
      [...data.deployments, ...pinned.flatMap((p) => p.links)].map((d) => [
        d.environmentId + ":" + d.serverId,
        d,
      ]),
    );
    return { ...data, deployments: [...links.values()] };
  }, [data, pinned]);
  const changes = useMemo(() => (data ? sequence(data, rows) : []), [data, rows]);
  const last = (data?.window.slots || 1) - 1;
  const slot = Math.min(last, Math.max(0, point ?? last));
  const current = rows.find((r) => r.source.id === selected) || rows[0];
  const spans = useMemo(() => failureSpans(current?.slots ?? []), [current]);
  const summary = useMemo(() => windowSummary(current?.slots ?? []), [current]);
  const spanIndex = spans.findLastIndex((item) => item.start <= slot);
  const episodeIndex = Math.max(0, spanIndex);
  const episode = spans[episodeIndex];
  const cursor = slot < last ? slot + 1 : last;

  useEffect(() => {
    if (!playing || !data) return;
    const delay = Math.min(1100, Math.max(350, 24000 / data.window.slots));
    const timer = window.setTimeout(() => {
      if (!document.hidden) {
        setPoint(cursor);
        if (cursor === last) setPlaying(false);
      } else setPlaying(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [playing, cursor, slot, last, data]);

  function move(next: number, id?: string) {
    setPlaying(false);
    setPoint(Math.min(last, Math.max(0, next)));
    if (id) setSelected(id);
  }
  function update(
    nextPeriod: string,
    nextPage: number,
    nextEnd?: string,
    nextFocus?: string,
    index?: number,
  ) {
    if (!nextEnd || nextEnd !== data?.window.to || nextPeriod !== period) setPins([]);
    setPeriod(nextPeriod);
    setPage(nextPage);
    setFocus(nextFocus);
    setEnd(nextEnd);
    setPoint(index);
    setSelected(nextFocus);
    setEventPage(0);
    setPlaying(false);
    loaded.current = "";
    setResponse(undefined);
    setReload((k) => k + 1);
  }
  function live() {
    update(period, page, undefined, focus);
  }
  if (!data) {
    if (result?.failure === 401) {
      const target = investigationHref(slug, {
        ...options,
        period,
        end,
        slot: point,
        mode,
        focus: selected || focus,
      });
      return (
        <div className="replay-unavailable" role="status">
          Sign in to view this investigation.
          <Link className="primary-button" href={"/login?" + new URLSearchParams({ investigation: target })}>
            Sign in to continue
          </Link>
        </div>
      );
    }
    if (result?.failure === 403 || result?.failure === 404) {
      return (
        <div className="replay-unavailable" role="status">
          This investigation is not available for your account.
          <Link className="secondary-button" href="/dashboard">
            Back to dashboard
          </Link>
        </div>
      );
    }
    if (result?.failure === 400) {
      return (
        <div className="replay-unavailable" role="status">
          The period or filters of the link are invalid.
          <Link className="secondary-button" href={investigationHref(slug)}>
            View current period
          </Link>
        </div>
      );
    }
    if (result?.failure !== undefined)
      return (
        <div className="replay-unavailable" role="status">
          <CircleAlert size={16} />
          Investigation temporarily unavailable.
          <button
            className="secondary-button"
            type="button"
            onClick={() => update(period, page, end, focus, point)}
          >
            Try again
          </button>
        </div>
      );
    return (
      <div className="replay-unavailable" role="status">
        Loading history…
      </div>
    );
  }

  const initialFailure = changes.find((c) => c.tone === "fail" || c.tone === "slow");
  const chosen = current?.source;
  const scope = options.systemId
    ? rows.find((r) => r.source.system)?.source.system || "Selected system"
    : options.serverId
      ? rows.find((r) => r.source.id === options.serverId)?.source.name || "Selected server"
      : null;
  const points = current?.slots || [];
  const sample = points[slot],
    first = points[0];
  const peak = points.reduce((max, p) => (p?.count ? Math.max(max, magnitude(p)) : max), 0);
  const firstSlot = points.findIndex((p) => !!p);
  const firstBad = summary.first;
  const peakSlot = points.findIndex((p) => p?.count && magnitude(p) === peak);
  const visible = rows.filter((r) => r.slots[slot]?.count).length;
  const affected = rows.filter((r) => r.slots[slot]?.failures).length;
  const detailHref = investigationHref(slug, {
    ...options,
    focus: chosen?.id,
    period,
    mode,
    page: 0,
    slot,
    end: data.window.to,
  });
  const before = Date.parse(data.window.from);
  const after = Date.parse(data.window.to);
  const span = after - before;
  const activeIncident = data.incidents.find(
    (i) =>
      i.sourceId === chosen?.id &&
      Date.parse(i.startedAt) < moment(data, slot + 1) &&
      (!i.resolvedAt || Date.parse(i.resolvedAt) >= moment(data, slot)),
  );
  const currentTime = cellTime(data, slot);
  const [dateOrTime, time] = currentTime.split(/,?\s+/);
  const activeFilters = Number(onlyFailures && data.historyAvailable) + Number(group !== "none");
  const cases = data.incidents.filter((i) => i.sourceId === chosen?.id);
  const markers = cases
    .flatMap((i) => [
      { at: Date.parse(i.startedAt), label: "Opened" },
      ...(i.resolvedAt ? [{ at: Date.parse(i.resolvedAt), label: "Closed" }] : []),
    ])
    .filter((m) => m.at >= before && m.at < after)
    .sort((a, b) => a.at - b.at);
  function togglePin(row: Row) {
    if (!data?.historyAvailable) return;
    const key = seriesKey(row.source);
    const rest = pinned.filter((p) => seriesKey(p.row.source) !== key);
    if (rest.length !== pinned.length) {
      setPins(rest);
    } else if (pinned.length < pinLimit) {
      move(slot, row.source.id);
      const links = data.deployments.filter((d) =>
        row.source.kind === "SERVER"
          ? d.serverId === row.source.id
          : d.environmentId === row.source.environmentId,
      );
      setPins([...pinned, { row, links, from: data.window.from, to: data.window.to }]);
    }
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(new URL(detailHref, window.location.origin).href);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
    window.setTimeout(() => setCopy("idle"), 3000);
  }
  function jump(change: Change) {
    if (!data) return;
    const next = momentSlot(data, change.ms);
    if (change.sourceId && !rows.some((row) => row.source.id === change.sourceId) && change.incident) {
      update(period, 0, data.window.to, change.sourceId, next);
    } else move(next, change.sourceId);
    setMode("map");
  }
  const title =
    mode === "sequence" ? "Sequence of occurrences" : mode === "map" ? "Impact map" : "Timeline";
  const pages = (
    <div className="replay-pages">
      <button
        disabled={page === 0}
        type="button"
        aria-label="Previous sources"
        onClick={() => update(period, page - 1, data.window.to, focus, slot)}
      >
        <ChevronLeft />
      </button>
      <span>Sources · {page + 1}</span>
      <button
        disabled={!data.hasNext}
        type="button"
        aria-label="Next sources"
        onClick={() => update(period, page + 1, data.window.to, focus, slot)}
      >
        <ChevronRight />
      </button>
    </div>
  );
  return (
    <section
      className="replay"
      aria-label="Investigation timeline"
      style={
        {
          "--progress": (100 * (slot + 0.5)) / (last + 1) + "%",
          "--half-slot": 50 / (last + 1) + "%",
        } as CSSProperties
      }
    >
      <div className="shell">
        <div className="titleRow">
          <div className="replay-context">
            <h2>{title}</h2>
            <span className="sub">
              {scope ? scope + " · " : ""}
              {clock(before, true)} —{" "}
              {clock(after, span >= 86400000 || new Date(before).getDate() !== new Date(after).getDate())}
            </span>
          </div>
          <nav className="modeTabs" aria-label="Investigation views">
            {modes.map(({ id, icon: Icon, label }) => (
              <button
                type="button"
                key={id}
                aria-pressed={mode === id}
                onClick={() => {
                  setMode(id);
                  setPlaying(false);
                }}
              >
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <div className="replay-window">
            <button
              type="button"
              aria-label="Previous period"
              disabled={before < earliest}
              onClick={() => update(period, page, data.window.from, focus)}
            >
              <ChevronLeft />
            </button>
            <select
              aria-label="Investigation window"
              value={period}
              onChange={(e) => update(e.target.value, 0, end, focus)}
            >
              {Array.from(periods, ([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Next period"
              disabled={!end}
              onClick={() =>
                update(
                  period,
                  page,
                  after + span >= Date.now() ? undefined : new Date(after + span).toISOString(),
                  focus,
                )
              }
            >
              <ChevronRight />
            </button>
            <button
              className="live-jump"
              type="button"
              onClick={live}
              aria-label="Return to now"
              data-frozen={frozen}
            >
              {frozen ? <RefreshCw /> : <RadioTower />}Now
            </button>
            {standalone && (
              <button
                type="button"
                onClick={share}
                className="share-link"
                aria-label="Copy link to this timestamp"
                title="Copy link to this timestamp"
                data-done={copy === "copied"}
              >
                {copy === "copied" ? <Check /> : <Link2 />}
              </button>
            )}
            {!standalone && (
              <Link href={detailHref} className="deep-link" aria-label="Open investigation in a separate page">
                <Maximize2 />
              </Link>
            )}
          </div>
        </div>
        {copy !== "idle" && (
          <div role="status" className="replay-notice">
            {copy === "copied" ? (
              "Timestamp link copied."
            ) : (
              <a href={detailHref}>Open link to this timestamp</a>
            )}
          </div>
        )}
        {focus && page === 0 && !rows.some((r) => r.source.id === focus) && (
          <p className="replay-notice">
            Origin does not match a source of this selection. Displaying the period signals.
          </p>
        )}
        {!data.historyAvailable && (
          <div className="replay-notice" role="status">
            <CircleAlert />
            History unavailable. Links and incidents remain accessible.
          </div>
        )}
        {!current && mode !== "sequence" ? (
          <div className="replay-empty">
            {page > 0 ? "No more sources on this page." : "No source registered in this scope."}
            {page > 0 ? pages : <Link href={"/org/" + slug + "/systems"}>Open Systems</Link>}
          </div>
        ) : (
          <div className="body" data-empty={!current}>
            <div className="field" data-view={mode} data-filters={showFilters}>
              {mode !== "sequence" && (
                <div className="mapbar">
                  {activeIncident ? (
                    <Link
                      className="replay-incident"
                      title={activeIncident.title}
                      href={"/org/" + slug + "/operations?tab=incidents&incident=" + activeIncident.id}
                    >
                      <span>
                        {activeIncident.severity === "CRITICAL"
                          ? "Critical incident"
                          : activeIncident.severity === "WARNING"
                            ? "Warning"
                            : "Error incident"}{" "}
                        <span className="incident-context">in this interval</span>
                      </span>
                      <ArrowUpRight />
                    </Link>
                  ) : (
                    <div className="count" data-health={affected ? "fail" : visible ? "ok" : "unknown"}>
                      <RadioTower />
                      <span>
                        {affected
                          ? affected + (affected === 1 ? " failed source" : " failed sources")
                          : visible
                            ? "No failure at " + currentTime
                            : "No samples"}{" "}
                        · {visible} of {rows.length} reporting
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    className="compare"
                    aria-pressed={compared}
                    onClick={() => setCompared(!compared)}
                  >
                    <GitCompareArrows />
                    <span>{compared ? "Comparing" : "Compare"} with {cellTime(data, 0)}</span>
                  </button>
                  {mode === "duty" && (
                    <button
                      type="button"
                      className="filters-toggle"
                      aria-expanded={showFilters}
                      data-active={activeFilters > 0}
                      onClick={() => setShowFilters(!showFilters)}
                    >
                      <SlidersHorizontal />
                      Filters
                      {activeFilters > 0 && <b>{activeFilters}</b>}
                    </button>
                  )}
                </div>
              )}
              {mode === "map" && current && (
                <ImpactMap
                  data={mapData ?? data}
                  slug={slug}
                  rows={rows}
                  selected={current}
                  slot={slot}
                  compare={compared}
                  onSelect={setSelected}
                />
              )}
              {mode === "duty" && (
                <DutyView
                  pins={pinned}
                  togglePin={togglePin}
                  onlyFailures={onlyFailures}
                  setOnlyFailures={setOnlyFailures}
                  group={group}
                  setGroup={setGroup}
                  data={data}
                  rows={rows}
                  slot={slot}
                  current={current}
                  compare={compared}
                  choose={setSelected}
                  move={move}
                  open={(id) => {
                    setSelected(id);
                    setMode("map");
                  }}
                />
              )}
              {mode === "sequence" && (
                <SequenceView
                  changes={changes}
                  slug={slug}
                  page={eventPage}
                  setPage={setEventPage}
                  open={jump}
                  more={data.moreIncidents}
                  partial={data.hasNext || page > 0}
                  available={data.historyAvailable}
                />
              )}
              {mode !== "sequence" && (page > 0 || data.hasNext) && pages}
            </div>
            {current && (
              <aside ref={evidence} tabIndex={-1} className="inspector" data-health={signal(sample)} aria-label="Selected evidence">
                <div className="service">
                  <div className="inspector-heading">
                    <span className="selected-reading">Selected source</span>
                    <button className="panel-jump" type="button" onClick={() => focusPanel(track.current)}>
                      <ArrowUp /> Back to chart
                    </button>
                  </div>
                  <div className="source-picker">
                    <span aria-hidden="true">{caption(chosen)}<ChevronDown /></span>
                    <select
                      aria-label="Selected source"
                      value={chosen.id}
                      title={caption(chosen)}
                      onChange={(e) => setSelected(e.target.value)}
                    >
                      {rows.map(({ source }) => (
                        <option key={seriesKey(source)} value={source.id}>
                          {caption(source)}
                          {source.environment ? " · " + source.environment : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <span className="sub">
                    {[kinds[chosen.kind], chosen.system, chosen.environment].filter(Boolean).join(" · ")}
                  </span>
                  {!chosen.enabled && <b className="sub">Automatic collection off</b>}
                </div>
                <div className="metrics">
                  <div className="sub">
                    {measure(chosen)} · {currentTime} – {cellTime(data, slot + 1)}
                  </div>
                  <div className="reading">{value(sample)}</div>
                  {compared && (
                    <div className="previous">
                      Start · {value(first)}
                      {sample && first && (
                        <b>
                          {" "}
                          (
                          {delta(
                            sample.value,
                            first.value,
                            chosen.kind === "HEARTBEAT" || chosen.kind === "EVENT"
                              ? sample.count - first.count
                              : undefined,
                          )}
                          )
                        </b>
                      )}
                    </div>
                  )}
                </div>
                <div className="facts">
                  {activeIncident && mode !== "sequence" && (
                    <Link
                      className="incident-title"
                      href={"/org/" + slug + "/operations?tab=incidents&incident=" + activeIncident.id}
                    >
                      {activeIncident.title}
                    </Link>
                  )}
                  <strong className="state">
                    {data.historyAvailable ? labels[signal(sample)] : "History unavailable"}
                  </strong>
                  {sample ? (
                    <p>
                      {sample.count.toLocaleString("en-US")} {sample.count === 1 ? "record" : "records"}
                      {chosen.kind === "HTTP" || chosen.kind === "TCP" || chosen.kind === "EVENT"
                        ? " · " + sample.failures + (chosen.kind === "EVENT" ? " error" : " failed")
                        : ""}
                      <br />
                      Latest · {precise(sample.lastMs)}
                    </p>
                  ) : (
                    <p>
                      {data.historyAvailable
                        ? "No reading at this interval, state unknown."
                        : "The measurement query failed."}
                    </p>
                  )}
                </div>
                <div className="inspect-actions">
                  {firstBad >= 0 && firstBad !== slot ? (
                    <button className="jump" type="button" onClick={() => move(firstBad)}>
                      {spanIndex < 0 ? <ChevronRight /> : <Rewind />}
                      First failure · {cellTime(data, firstBad)}
                    </button>
                  ) : (
                    firstSlot >= 0 &&
                    firstSlot !== slot && (
                      <button className="jump" type="button" onClick={() => move(firstSlot)}>
                        <Rewind />
                        First sample
                      </button>
                    )
                  )}
                  <Link className="jump jump-primary" href={resource(slug, chosen, moment(data, slot + 1))}>
                    Open{" "}
                    {chosen.kind === "EVENT" ? "events" : chosen.kind === "SERVER" ? "server" : "monitor"}
                    <ArrowUpRight />
                  </Link>
                </div>
              </aside>
            )}
            {current && (
              <section
                ref={track}
                tabIndex={-1}
                className="track"
                aria-label="Timeline playback"
                data-collapsed={collapsed}
                data-times={showTimes}
              >
                <div className="signal-heading" data-health={signal(sample)}>
                  <div>
                    <strong>{caption(chosen)}</strong>
                    <span>{[kinds[chosen.kind], chosen.environment].filter(Boolean).join(" · ")}</span>
                  </div>
                  <div className="signal-reading">
                    <span>
                      {measure(chosen)}
                      {collapsed && " · " + currentTime}
                    </span>
                    <strong>{value(sample)}</strong>
                    <b>{labels[signal(sample)]}</b>
                  </div>
                  <button
                    type="button"
                    className="fold"
                    aria-label={collapsed ? "Show chart" : "Hide chart"}
                    aria-expanded={!collapsed}
                    onClick={() => {
                      setCollapsed(!collapsed);
                      setPlaying(false);
                    }}
                  >
                    <ChevronDown aria-hidden="true" />
                    <span>{collapsed ? "Show chart" : "Hide chart"}</span>
                  </button>
                </div>
                {!collapsed && (episode || initialFailure || peakSlot >= 0 || markers.length > 0) && (
                  <button
                    type="button"
                    className="times-toggle"
                    aria-expanded={showTimes}
                    onClick={() => setShowTimes(!showTimes)}
                  >
                    Times <ChevronDown aria-hidden="true" />
                  </button>
                )}
                {data.historyAvailable && (
                  <div className="window-summary">
                    <strong data-alert={summary.failures > 0}>
                      {summary.count === 0
                        ? "No samples in this window"
                        : chosen.kind === "SERVER" || chosen.kind === "HEARTBEAT"
                          ? summary.count +
                            (summary.count === 1 ? " record in this window" : " records in this window")
                          : summary.failures +
                            " of " +
                            summary.count +
                            (chosen.kind === "EVENT"
                              ? " events with errors"
                              : " checks failed")}
                    </strong>
                    {spans.length > 0 && (
                      <span>
                        {spans.length} {spans.length === 1 ? "group" : "groups"}
                      </span>
                    )}
                    <span className="sample-gaps">
                      <span className="ratio-word">{summary.missing} of {points.length}</span>
                      <span className="ratio-slash" aria-hidden="true">{summary.missing}/{points.length}</span>
                      {" "}intervals missing data
                    </span>
                    {summary.first >= 0 && (
                      <span className="summary-time">First failure · {cellTime(data, summary.first)}</span>
                    )}
                    {summary.clear >= 0 && (
                      <span className="summary-time">First passing check after failure · {cellTime(data, summary.clear)}</span>
                    )}
                  </div>
                )}
                <div className="plot" hidden={collapsed}>
                  {episode && (
                    <div className="failure-span">
                      <button type="button" onClick={() => move(episode.start)}>
                        <CircleAlert />
                        <span>
                          {spanIndex < 0
                            ? "Next failure"
                            : slot < episode.end
                              ? "Selected failure"
                              : "Last failure"}
                          {" · "}
                          {cellTime(data, episode.start)} – {cellTime(data, episode.end)}
                        </span>
                        {spanIndex < 0 ? <ChevronRight /> : <Rewind />}
                      </button>
                      <span>
                        {episode.failures} of {episode.count} {episode.count === 1 ? "record" : "records"}{" "}
                        failed
                        {" · "}
                        {episode.end - episode.start}{" "}
                        {episode.end - episode.start === 1 ? "interval" : "intervals"} of{" "}
                        {data.window.stepSeconds / 60} min
                      </span>
                      {episode.end <= slot && (
                        <span>
                          {signal(points[episode.end]) === "ok" ? "Passing" : "No data"} ·{" "}
                          {cellTime(data, episode.end)}
                        </span>
                      )}
                      {spans.length > 1 && (
                        <button
                          type="button"
                          onClick={() => move(spans[(episodeIndex + 1) % spans.length].start)}
                        >
                          {episodeIndex + 1 === spans.length
                            ? "Back to first failure"
                            : "Go to next failure"}
                          <ChevronRight />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="transport">
                    <button
                      type="button"
                      className="play"
                      aria-label={playing ? "Pause playback" : "Play timeline"}
                      onClick={() => {
                        if (!playing) {
                          if (slot === last) setPoint(0);
                          if (mode === "sequence") setMode("duty");
                        }
                        setPlaying(!playing);
                      }}
                    >
                      {playing ? <Pause /> : <Play />}
                    </button>
                    <span className="clock">
                      {time && <span className="clock-date">{dateOrTime}<span>, </span></span>}
                      {time ?? dateOrTime}
                    </span>
                    <button className="panel-jump" type="button" onClick={() => {
                      setPlaying(false);
                      focusPanel(evidence.current);
                    }}>
                      Evidence <ArrowDown />
                    </button>
                    <div className="steps">
                      <button
                        type="button"
                        disabled={slot === 0}
                        aria-label="Previous interval"
                        onClick={() => move(slot - 1)}
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        type="button"
                        aria-label="Next interval"
                        disabled={slot === last}
                        onClick={() => move(slot + 1)}
                      >
                        <ChevronRight />
                      </button>
                    </div>
                    <div className="milestones">
                      {initialFailure && (
                        <button type="button" onClick={() => jump(initialFailure)} data-health="fail">
                          <i className="mark" />
                          First failure
                        </button>
                      )}
                      {peakSlot >= 0 && (
                        <button type="button" onClick={() => move(peakSlot)}>
                          Peak {value(points[peakSlot])} · {cellTime(data, peakSlot)}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="rail">
                    <div className="ruler" aria-hidden="true">
                      <div className="trace">
                        {points.map((p, i) => (
                          <i
                            key={i}
                            className={i > slot ? "future" : ""}
                            style={{
                              height: p?.count && peak ? (magnitude(p) / peak) * 100 + "%" : "0",
                            }}
                          />
                        ))}
                      </div>
                      <div className="status-band">
                        {points.map((p, i) => (
                          <i key={i} data-health={signal(p)} />
                        ))}
                      </div>
                      {markers.map((m, i) => (
                        <i
                          key={i}
                          className="incident-tick"
                          data-open={m.label === "Opened"}
                          style={{ left: (100 * (m.at - before)) / span + "%" }}
                        />
                      ))}
                      <div className="needle" />
                    </div>
                    <input
                      className="seek"
                      type="range"
                      min={0}
                      max={last}
                      value={slot}
                      aria-label="Investigation time"
                      aria-valuetext={[
                        caption(chosen),
                        currentTime,
                        labels[signal(sample)],
                        value(sample),
                      ].join(" · ")}
                      onChange={(e) => move(Number(e.target.value))}
                    />
                  </div>
                  <div className="ticks">
                    {[0, 0.25, 0.5, 0.75, 1].map((step) => (
                      <span key={step}>{cellTime(data, Math.round(last * step))}</span>
                    ))}
                  </div>
                  <div className="laneKey">
                    {(["ok", "slow", "fail", "unknown"] as const).map((tone) => (
                      <span key={tone} data-health={tone}>
                        <i />
                        {labels[tone]}
                      </span>
                    ))}
                    {markers.length > 0 && (
                      <span>
                        <i className="tick-key" />
                        Incidents
                      </span>
                    )}
                  </div>
                  {markers.length > 0 && (
                    <div className="incident-times">
                      {markers.slice(0, 4).map((m, i) => (
                        <button key={i} type="button" onClick={() => move(momentSlot(data, m.at))}>
                          {m.label} · {precise(m.at)}
                        </button>
                      ))}
                      {markers.length > 4 && (
                        <button type="button" onClick={() => setMode("sequence")}>
                          View Sequence
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function delta(now: number, then: number, count?: number) {
  const diff = count ?? now - then;
  return (diff > 0 ? "+" : "") + diff.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

type DutyProps = {
  pins: PinEntry[];
  togglePin: (row: Row) => void;
  onlyFailures: boolean;
  setOnlyFailures: (value: boolean) => void;
  group: string;
  setGroup: (value: string) => void;
  rows: Row[];
  slot: number;
  data: Investigation;
  current: Row;
  compare: boolean;
  choose: (id: string) => void;
  open: (id: string) => void;
  move: (slot: number, id: string) => void;
};

function DutyView({
  rows,
  slot,
  data,
  current,
  compare,
  choose,
  move,
  open,
  pins,
  togglePin,
  onlyFailures,
  setOnlyFailures,
  group,
  setGroup,
}: DutyProps) {
  const last = data.window.slots - 1;
  const displayed = useMemo(() => {
    const pinned = new Map(pins.map((p, i) => [seriesKey(p.row.source), i]));
    const list = rows
      .map((row) => {
        const fixed = pinned.has(seriesKey(row.source));
        const failed = row.slots.some((s) => s?.failures);
        const section = fixed
          ? "Pinned"
          : group === "kind"
            ? kinds[row.source.kind]
            : group === "system"
              ? row.source.system || "No associated system"
              : pins.length
                ? "On this page"
                : "";
        return { row, fixed, failed, section };
      })
      .filter((item) => item.fixed || !onlyFailures || !data.historyAvailable || item.failed);
    return list.sort(
      (a, b) =>
        (pinned.get(seriesKey(a.row.source)) ?? pinLimit) -
          (pinned.get(seriesKey(b.row.source)) ?? pinLimit) || a.section.localeCompare(b.section, "en-US"),
    );
  }, [rows, pins, group, onlyFailures, data.historyAvailable]);
  return (
    <section className="duty" aria-label="Sources over time" data-compare={compare}>
      <div className="source-tools">
        <button
          type="button"
          aria-pressed={onlyFailures}
          disabled={!data.historyAvailable}
          onClick={() => setOnlyFailures(!onlyFailures)}
        >
          Failures on this page
        </button>
        <select aria-label="Group sources" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="none">No grouping</option>
          <option value="system">By system</option>
          <option value="kind">By type</option>
        </select>
        <span>
          {pins.length
            ? pins.length + "/" + pinLimit + " pinned · Now clears the selection"
            : "Pin up to 4 sources to compare across pages"}
        </span>
      </div>
      {!displayed.length && (
        <p role="status">No faults registered on this page. Check the coverage or disable the filter.</p>
      )}
      <div className="dutyHead">
        <span>Source</span>
        <div className="dutyAxis mono">
          {[0, 1 / 3, 2 / 3, 1].map((t) => (
            <span key={t}>{cellTime(data, Math.round(last * t))}</span>
          ))}
          {pins.length > 0 && <b className="fixed-count">{pins.length}/{pinLimit} pinned</b>}
        </div>
        <span>Reading</span>
      </div>
      {displayed.map(({ row, fixed, failed, section }, index) => {
        const source = row.source,
          sample = row.slots[slot],
          Icon = sourceIcons[source.kind];
        const name = caption(source);
        const context = [kinds[source.kind], source.environment].filter(Boolean).join(" · ");
        return (
          <div key={seriesKey(source)}>
            {section && displayed[index - 1]?.section !== section && (
              <div className="source-group" data-fixed={fixed}>{section}</div>
            )}
            <div className="lane" data-selected={current === row} data-health={signal(sample)}>
              <div className="source-actions">
                <button
                  type="button"
                  className="pin-source"
                  aria-pressed={fixed}
                  aria-label={(fixed ? "Unpin " : "Pin ") + name + " · " + context}
                  title={fixed ? "Unpin" : "Pin to compare"}
                  disabled={!data.historyAvailable || (!fixed && pins.length >= pinLimit)}
                  onClick={() => togglePin(row)}
                >
                  {fixed ? <PinOff /> : <Pin />}
                </button>
                <button
                  type="button"
                  title={name + " · " + context}
                  className="laneName"
                  aria-pressed={current === row}
                  onClick={() => choose(source.id)}
                >
                  <Icon />
                  <span>
                    <b>{name}</b>
                    <small>{context}</small>
                    {failed && <small className="lane-warning">Failure in window</small>}
                  </span>
                </button>
              </div>
              <div className="laneBody">
                {row.slots.map((item, i) => (
                  <i className="segment" key={i} data-health={signal(item)} aria-hidden="true" />
                ))}
                <i className="cursor" />
                <input
                  type="range"
                  className="laneInput"
                  min={0}
                  max={last}
                  step={1}
                  value={slot}
                  aria-label={"Time for " + name + " · " + context}
                  aria-valuetext={
                    cellTime(data, slot) + " · " + labels[signal(sample)] + " · " + value(sample)
                  }
                  onChange={(e) => move(Number(e.target.value), source.id)}
                  onClick={() => choose(source.id)}
                />
              </div>
              <button
                type="button"
                className="laneValue"
                onClick={() => open(source.id)}
                aria-label={name + " · " + value(sample) + " · Open map"}
              >
                <span>
                  {value(sample)}
                  {compare && <small>of {value(row.slots[0])}</small>}
                  {failed && <small aria-hidden="true" className="lane-alert">Failure in window</small>}
                </span>
                <ChevronRight />
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

function SequenceView({
  changes,
  slug,
  page,
  setPage,
  open,
  more,
  partial,
  available,
}: {
  changes: Change[];
  slug: string;
  page: number;
  setPage: (p: number) => void;
  open: (change: Change) => void;
  more: boolean;
  partial: boolean;
  available: boolean;
}) {
  const last = Math.max(0, Math.ceil(changes.length / 7) - 1);
  const current = Math.min(page, last);
  return (
    <div className="stream">
      {!changes.length && (
        <div className="replay-empty">
          {available
            ? "No state changes registered in this selection."
            : "No incident recorded during the period."}
        </div>
      )}
      {changes.slice(current * 7, current * 7 + 7).map((change, i) => (
        <div className="change-line" key={change.ms + "-" + i} data-health={change.tone}>
          <button type="button" className="entry" onClick={() => open(change)}>
            <time className="mono">{precise(change.ms)}</time>
            <i className="mark" />
            <span>
              <strong>{change.title}</strong>
              <span className="intent">{change.description}</span>
            </span>
            <ArrowUpRight />
          </button>
          {change.incident && (
            <Link href={"/org/" + slug + "/operations?tab=incidents&incident=" + change.incident}>
              Incident
            </Link>
          )}
        </div>
      ))}
      {(more || partial) && (
        <p className="sub">
          {partial ? "Signals from this page and pinned sources. " : ""}
          {more ? "Displaying up to 80 incidents." : ""}
        </p>
      )}
      {last > 0 && (
        <div className="replay-pages">
          <button
            type="button"
            aria-label="Previous records"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            <ChevronLeft />
          </button>
          {current + 1} / {last + 1}
          <button
            type="button"
            aria-label="Next records"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </div>
  );
}
