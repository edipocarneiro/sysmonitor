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
  { id: "duty", label: "Plantão", icon: ChartNoAxesGantt },
  { id: "map", label: "Impacto", icon: Workflow },
  { id: "sequence", label: "Sequência", icon: ListTree },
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
          Entre na sua conta para ver a investigação.
          <Link className="primary-button" href={"/login?" + new URLSearchParams({ investigation: target })}>
            Entrar e continuar
          </Link>
        </div>
      );
    }
    if (result?.failure === 403 || result?.failure === 404) {
      return (
        <div className="replay-unavailable" role="status">
          Esta investigação não está disponível para sua conta.
          <Link className="secondary-button" href="/dashboard">
            Voltar ao painel
          </Link>
        </div>
      );
    }
    if (result?.failure === 400) {
      return (
        <div className="replay-unavailable" role="status">
          O período ou os filtros do link são inválidos.
          <Link className="secondary-button" href={investigationHref(slug)}>
            Ver período atual
          </Link>
        </div>
      );
    }
    if (result?.failure !== undefined)
      return (
        <div className="replay-unavailable" role="status">
          <CircleAlert size={16} />
          Investigação temporariamente indisponível.
          <button
            className="secondary-button"
            type="button"
            onClick={() => update(period, page, end, focus, point)}
          >
            Tentar de novo
          </button>
        </div>
      );
    return (
      <div className="replay-unavailable" role="status">
        Consultando o histórico…
      </div>
    );
  }

  const initialFailure = changes.find((c) => c.tone === "fail" || c.tone === "slow");
  const chosen = current?.source;
  const scope = options.systemId
    ? rows.find((r) => r.source.system)?.source.system || "Sistema selecionado"
    : options.serverId
      ? rows.find((r) => r.source.id === options.serverId)?.source.name || "Servidor selecionado"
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
      { at: Date.parse(i.startedAt), label: "Abertura" },
      ...(i.resolvedAt ? [{ at: Date.parse(i.resolvedAt), label: "Encerramento" }] : []),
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
    mode === "sequence" ? "Sequência de ocorrências" : mode === "map" ? "Mapa de impacto" : "Plantão";
  const pages = (
    <div className="replay-pages">
      <button
        disabled={page === 0}
        type="button"
        aria-label="Fontes anteriores"
        onClick={() => update(period, page - 1, data.window.to, focus, slot)}
      >
        <ChevronLeft />
      </button>
      <span>Fontes · {page + 1}</span>
      <button
        disabled={!data.hasNext}
        type="button"
        aria-label="Próximas fontes"
        onClick={() => update(period, page + 1, data.window.to, focus, slot)}
      >
        <ChevronRight />
      </button>
    </div>
  );
  return (
    <section
      className="replay"
      aria-label="Investigação temporal"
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
          <nav className="modeTabs" aria-label="Visões da investigação">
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
              aria-label="Período anterior"
              disabled={before < earliest}
              onClick={() => update(period, page, data.window.from, focus)}
            >
              <ChevronLeft />
            </button>
            <select
              aria-label="Janela da investigação"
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
              aria-label="Período seguinte"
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
              aria-label="Voltar ao presente"
              data-frozen={frozen}
            >
              {frozen ? <RefreshCw /> : <RadioTower />}Agora
            </button>
            {standalone && (
              <button
                type="button"
                onClick={share}
                className="share-link"
                aria-label="Copiar link deste instante"
                title="Copiar link deste instante"
                data-done={copy === "copied"}
              >
                {copy === "copied" ? <Check /> : <Link2 />}
              </button>
            )}
            {!standalone && (
              <Link href={detailHref} className="deep-link" aria-label="Abrir investigação em página própria">
                <Maximize2 />
              </Link>
            )}
          </div>
        </div>
        {copy !== "idle" && (
          <div role="status" className="replay-notice">
            {copy === "copied" ? (
              "Link do instante copiado."
            ) : (
              <a href={detailHref}>Abrir o endereço deste instante</a>
            )}
          </div>
        )}
        {focus && page === 0 && !rows.some((r) => r.source.id === focus) && (
          <p className="replay-notice">
            A origem não corresponde a uma fonte desta seleção. Exibindo os sinais do período.
          </p>
        )}
        {!data.historyAvailable && (
          <div className="replay-notice" role="status">
            <CircleAlert />
            Histórico indisponível. Vínculos e incidentes permanecem acessíveis.
          </div>
        )}
        {!current && mode !== "sequence" ? (
          <div className="replay-empty">
            {page > 0 ? "Sem mais fontes nesta página." : "Nenhuma fonte cadastrada neste escopo."}
            {page > 0 ? pages : <Link href={"/org/" + slug + "/systems"}>Abrir sistemas</Link>}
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
                          ? "Incidente crítico"
                          : activeIncident.severity === "WARNING"
                            ? "Aviso"
                            : "Incidente com erro"}{" "}
                        <span className="incident-context">neste intervalo</span>
                      </span>
                      <ArrowUpRight />
                    </Link>
                  ) : (
                    <div className="count" data-health={affected ? "fail" : visible ? "ok" : "unknown"}>
                      <RadioTower />
                      <span>
                        {affected
                          ? affected + (affected === 1 ? " fonte com falha" : " fontes com falhas")
                          : visible
                            ? "Sem falha às " + currentTime
                            : "Sem amostras"}{" "}
                        · {visible} de {rows.length} com leitura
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
                    <span>{compared ? "Comparando" : "Comparar"} com {cellTime(data, 0)}</span>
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
                      Filtros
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
              <aside ref={evidence} tabIndex={-1} className="inspector" data-health={signal(sample)} aria-label="Evidência selecionada">
                <div className="service">
                  <div className="inspector-heading">
                    <span className="selected-reading">Fonte em análise</span>
                    <button className="panel-jump" type="button" onClick={() => focusPanel(track.current)}>
                      <ArrowUp /> Voltar ao gráfico
                    </button>
                  </div>
                  <div className="source-picker">
                    <span aria-hidden="true">{caption(chosen)}<ChevronDown /></span>
                    <select
                      aria-label="Fonte em análise"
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
                  {!chosen.enabled && <b className="sub">Sem coleta automática ativa</b>}
                </div>
                <div className="metrics">
                  <div className="sub">
                    {measure(chosen)} · {currentTime} – {cellTime(data, slot + 1)}
                  </div>
                  <div className="reading">{value(sample)}</div>
                  {compared && (
                    <div className="previous">
                      Início · {value(first)}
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
                    {data.historyAvailable ? labels[signal(sample)] : "Histórico indisponível"}
                  </strong>
                  {sample ? (
                    <p>
                      {sample.count.toLocaleString("pt-BR")} {sample.count === 1 ? "registro" : "registros"}
                      {chosen.kind === "HTTP" || chosen.kind === "TCP" || chosen.kind === "EVENT"
                        ? " · " + sample.failures + (chosen.kind === "EVENT" ? " com erro" : " com falha")
                        : ""}
                      <br />
                      Último · {precise(sample.lastMs)}
                    </p>
                  ) : (
                    <p>
                      {data.historyAvailable
                        ? "Sem leitura neste intervalo. O estado é desconhecido."
                        : "A consulta de medições falhou."}
                    </p>
                  )}
                </div>
                <div className="inspect-actions">
                  {firstBad >= 0 && firstBad !== slot ? (
                    <button className="jump" type="button" onClick={() => move(firstBad)}>
                      {spanIndex < 0 ? <ChevronRight /> : <Rewind />}
                      Primeira falha · {cellTime(data, firstBad)}
                    </button>
                  ) : (
                    firstSlot >= 0 &&
                    firstSlot !== slot && (
                      <button className="jump" type="button" onClick={() => move(firstSlot)}>
                        <Rewind />
                        Primeira amostra
                      </button>
                    )
                  )}
                  <Link className="jump jump-primary" href={resource(slug, chosen, moment(data, slot + 1))}>
                    Abrir{" "}
                    {chosen.kind === "EVENT" ? "eventos" : chosen.kind === "SERVER" ? "servidor" : "monitor"}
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
                aria-label="Reprodução do período"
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
                    aria-label={collapsed ? "Mostrar gráfico" : "Recolher gráfico"}
                    aria-expanded={!collapsed}
                    onClick={() => {
                      setCollapsed(!collapsed);
                      setPlaying(false);
                    }}
                  >
                    <ChevronDown aria-hidden="true" />
                    <span>{collapsed ? "Mostrar gráfico" : "Recolher gráfico"}</span>
                  </button>
                </div>
                {!collapsed && (episode || initialFailure || peakSlot >= 0 || markers.length > 0) && (
                  <button
                    type="button"
                    className="times-toggle"
                    aria-expanded={showTimes}
                    onClick={() => setShowTimes(!showTimes)}
                  >
                    Horários <ChevronDown aria-hidden="true" />
                  </button>
                )}
                {data.historyAvailable && (
                  <div className="window-summary">
                    <strong data-alert={summary.failures > 0}>
                      {summary.count === 0
                        ? "Sem amostras no período"
                        : chosen.kind === "SERVER" || chosen.kind === "HEARTBEAT"
                          ? summary.count +
                            (summary.count === 1 ? " registro no período" : " registros no período")
                          : summary.failures +
                            " de " +
                            summary.count +
                            (chosen.kind === "EVENT"
                              ? " eventos com erro no período"
                              : " verificações com falha no período")}
                    </strong>
                    {spans.length > 0 && (
                      <span>
                        {spans.length} {spans.length === 1 ? "grupo" : "grupos"}
                      </span>
                    )}
                    <span className="sample-gaps">
                      <span className="ratio-word">{summary.missing} de {points.length}</span>
                      <span className="ratio-slash" aria-hidden="true">{summary.missing}/{points.length}</span>
                      {" "}intervalos sem amostra
                    </span>
                    {summary.first >= 0 && (
                      <span className="summary-time">Primeiro intervalo com falha · {cellTime(data, summary.first)}</span>
                    )}
                    {summary.clear >= 0 && (
                      <span className="summary-time">Primeira leitura sem falha após o desvio · {cellTime(data, summary.clear)}</span>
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
                            ? "Próxima falha"
                            : slot < episode.end
                              ? "Falha selecionada"
                              : "Última falha"}
                          {" · "}
                          {cellTime(data, episode.start)} – {cellTime(data, episode.end)}
                        </span>
                        {spanIndex < 0 ? <ChevronRight /> : <Rewind />}
                      </button>
                      <span>
                        {episode.failures} de {episode.count} {episode.count === 1 ? "registro" : "registros"}{" "}
                        com falha
                        {" · "}
                        {episode.end - episode.start}{" "}
                        {episode.end - episode.start === 1 ? "intervalo" : "intervalos"} de{" "}
                        {data.window.stepSeconds / 60} min
                      </span>
                      {episode.end <= slot && (
                        <span>
                          {signal(points[episode.end]) === "ok" ? "Sem falha" : "Sem amostra"} ·{" "}
                          {cellTime(data, episode.end)}
                        </span>
                      )}
                      {spans.length > 1 && (
                        <button
                          type="button"
                          onClick={() => move(spans[(episodeIndex + 1) % spans.length].start)}
                        >
                          {episodeIndex + 1 === spans.length
                            ? "Voltar à primeira falha"
                            : "Avançar para outra falha"}
                          <ChevronRight />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="transport">
                    <button
                      type="button"
                      className="play"
                      aria-label={playing ? "Pausar reprodução" : "Reproduzir período"}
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
                      Evidência <ArrowDown />
                    </button>
                    <div className="steps">
                      <button
                        type="button"
                        disabled={slot === 0}
                        aria-label="Intervalo anterior"
                        onClick={() => move(slot - 1)}
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        type="button"
                        aria-label="Intervalo seguinte"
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
                          Primeiro desvio
                        </button>
                      )}
                      {peakSlot >= 0 && (
                        <button type="button" onClick={() => move(peakSlot)}>
                          Pico de {value(points[peakSlot])} · {cellTime(data, peakSlot)}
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
                          data-open={m.label === "Abertura"}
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
                      aria-label="Horário da investigação"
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
                        Incidentes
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
                          Ver sequência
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
  return (diff > 0 ? "+" : "") + diff.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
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
          ? "Fixadas"
          : group === "kind"
            ? kinds[row.source.kind]
            : group === "system"
              ? row.source.system || "Sem sistema associado"
              : pins.length
                ? "Nesta página"
                : "";
        return { row, fixed, failed, section };
      })
      .filter((item) => item.fixed || !onlyFailures || !data.historyAvailable || item.failed);
    return list.sort(
      (a, b) =>
        (pinned.get(seriesKey(a.row.source)) ?? pinLimit) -
          (pinned.get(seriesKey(b.row.source)) ?? pinLimit) || a.section.localeCompare(b.section, "pt-BR"),
    );
  }, [rows, pins, group, onlyFailures, data.historyAvailable]);
  return (
    <section className="duty" aria-label="Fontes por período" data-compare={compare}>
      <div className="source-tools">
        <button
          type="button"
          aria-pressed={onlyFailures}
          disabled={!data.historyAvailable}
          onClick={() => setOnlyFailures(!onlyFailures)}
        >
          Só falhas da página
        </button>
        <select aria-label="Agrupar fontes" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="none">Sem agrupamento</option>
          <option value="system">Por sistema</option>
          <option value="kind">Por tipo</option>
        </select>
        <span>
          {pins.length
            ? pins.length + "/" + pinLimit + " fixadas · Agora limpa a seleção"
            : "Fixe até 4 fontes para comparar páginas"}
        </span>
      </div>
      {!displayed.length && (
        <p role="status">Nenhuma falha registrada nesta página. Confira a cobertura ou desative o filtro.</p>
      )}
      <div className="dutyHead">
        <span>Fonte</span>
        <div className="dutyAxis mono">
          {[0, 1 / 3, 2 / 3, 1].map((t) => (
            <span key={t}>{cellTime(data, Math.round(last * t))}</span>
          ))}
          {pins.length > 0 && <b className="fixed-count">{pins.length}/{pinLimit} fixadas</b>}
        </div>
        <span>Leitura</span>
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
                  aria-label={(fixed ? "Desafixar " : "Fixar ") + name + " · " + context}
                  title={fixed ? "Desafixar" : "Fixar para comparar"}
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
                    {failed && <small className="lane-warning">Falha no período</small>}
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
                  aria-label={"Horário de " + name + " · " + context}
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
                aria-label={name + " · " + value(sample) + " · Abrir mapa"}
              >
                <span>
                  {value(sample)}
                  {compare && <small>de {value(row.slots[0])}</small>}
                  {failed && <small aria-hidden="true" className="lane-alert">Falha no período</small>}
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
            ? "Nenhuma mudança de estado registrada nesta seleção."
            : "Nenhum incidente registrado no período."}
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
              Incidente
            </Link>
          )}
        </div>
      ))}
      {(more || partial) && (
        <p className="sub">
          {partial ? "Sinais desta página e das fontes fixadas. " : ""}
          {more ? "Exibindo até 80 incidentes." : ""}
        </p>
      )}
      {last > 0 && (
        <div className="replay-pages">
          <button
            type="button"
            aria-label="Registros anteriores"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            <ChevronLeft />
          </button>
          {current + 1} / {last + 1}
          <button
            type="button"
            aria-label="Próximos registros"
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
