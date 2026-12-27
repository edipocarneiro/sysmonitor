"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ChartNoAxesGantt,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleAlert,
  Clock3,
  OctagonAlert,
  RadioTower,
  TriangleAlert,
  Workflow,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { aggregateCoverage } from "@/lib/dashboard";
import { formatCount } from "@/lib/format";
import { investigationHref } from "@/lib/investigation";
import { alertSourceLabels } from "@/lib/operations";
import {
  currentState,
  duration,
  incidentLinks,
  reviewQuery,
  type HistoryPage,
  type Occurrence,
  type Problem,
  type Review,
  type ReviewFilter,
  type ReviewOptions,
  type Period,
} from "@/lib/incident-review";
import { CriticalIncident } from "./critical-incident";
import type { useLiveSummary } from "./live-summary";

type Props = {
  live: ReturnType<typeof useLiveSummary>;
  slug?: string;
  onCoverage?: ReactNode;
  signalLink?: string;
};
const severity = {
  CRITICAL: { label: "Crítica", Icon: OctagonAlert },
  ERROR: { label: "Erro", Icon: CircleAlert },
  WARNING: { label: "Aviso", Icon: TriangleAlert },
};
const date = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const shortDate = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const stamp = (iso: string) => date.format(new Date(iso));
const clock = (iso: string) => shortDate.format(new Date(iso));

export function IncidentOverview({ live, slug, onCoverage, signalLink }: Props) {
  const [selection, setSelection] = useState("");
  const summary = live.data;
  if (!summary) return null;
  const { review, organizations } = summary;
  const state = currentState(summary, live.expired);
  const StateIcon = state.tone === "ok" ? CircleCheck : state.tone === "urgent" ? OctagonAlert : TriangleAlert;
  const coverage = aggregateCoverage(summary);
  const selected = slug || organizations.find((o) => o.slug === selection)?.slug;
  const fallback = summary.topIncidents[0];
  const fallbackSlug = slug || organizations.find((o) => o.id === fallback?.organizationId)?.slug;
  const { options, setOptions } = live;
  return (
    <div className="incident-overview">
      <div className="report-sheet">
        <div className="report-now" data-tone={state.tone}>
          <StateIcon className="report-state-icon" aria-hidden="true" />
          <div className="report-headline">
            <h2>{state.title}</h2>
            {review && review.active > 0 && fallback && fallbackSlug && (
              <Link
                className="report-current-problem"
                href={`/org/${encodeURIComponent(fallbackSlug)}/operations?tab=incidents&incident=${encodeURIComponent(fallback.id)}`}
              >
                {!slug && fallback.organizationName + " · "}
                {fallback.title}
                <ArrowRight />
              </Link>
            )}
            {state.signals &&
              (signalLink && state.actionable ? (
                <a href={signalLink} className="report-attention">
                  {state.signals}
                  <ArrowRight />
                </a>
              ) : (
                <p>{state.signals}</p>
              ))}
            <section className="report-coverage" aria-labelledby="review-coverage-title">
              <h3 id="review-coverage-title" className="report-reader">
                Cobertura da coleta
              </h3>
              <span>
                {coverage.total
                  ? `${coverage.fresh} de ${formatCount(coverage.total, "fonte", "fontes")} com sinal em dia`
                  : "Sem fontes configuradas"}
              </span>
              {coverage.stale > 0 && <b>{formatCount(coverage.stale, "atrasada", "atrasadas")}</b>}
              {coverage.missing > 0 && <b>{coverage.missing} sem leitura</b>}
              {!slug && state.missing > 0 && coverage.total > 0 && (
                <b>{formatCount(state.missing, "organização", "organizações")} sem fontes</b>
              )}
              {onCoverage}
            </section>
          </div>
          {slug ? (
            <InvestigationLinks slug={slug} />
          ) : (
            <div className="report-organizations">
              <label>
                <span className="report-reader">Investigar organização</span>
                <select value={selected || ""} onChange={(e) => setSelection(e.target.value)}>
                  <option value="">Investigar organização</option>
                  {organizations.map((org) => (
                    <option value={org.slug} key={org.id}>
                      {org.displayName}
                    </option>
                  ))}
                </select>
              </label>
              {selected && <InvestigationLinks slug={selected} />}
            </div>
          )}
        </div>
        {review ? (
          <section className="report-history" aria-label="Histórico de incidentes" aria-busy={live.changing}>
            <div className="report-history-heading">
              <select
                aria-label="Período do resumo"
                value={options.period}
                onChange={(event) =>
                  setOptions({ period: event.target.value as Period, filter: "all", page: 0 })
                }
              >
                <option value="1h">Última hora</option>
                <option value="24h">Últimas 24 horas</option>
                <option value="7d">Últimos 7 dias</option>
              </select>
              <span>
                {live.changing ? "Consultando período…" : clock(review.from) + " – " + clock(review.to)}
              </span>
            </div>
            {!live.changing && (
              <PeriodSummary
                review={review}
                incomplete={
                  coverage.total === 0 || coverage.fresh < coverage.total || state.missing > 0 || live.expired
                }
              />
            )}
          </section>
        ) : (
          <p className="report-unavailable">Histórico indisponível. O resumo mostra apenas a situação atual.</p>
        )}
      </div>
      {!review && fallback && fallbackSlug && (
        <CriticalIncident incident={fallback} slug={fallbackSlug} name={fallback.organizationName} />
      )}
      {review && review.total > 0 && (
        <section className="report-list" aria-labelledby="problems-heading" aria-busy={live.changing}>
          <div className="report-list-title">
            <h2 id="problems-heading">
              Problemas por origem <span>({review.groupCount})</span>
            </h2>
            <select
              aria-label="Filtrar incidentes"
              value={options.filter}
              onChange={(e) => setOptions({ ...options, filter: e.target.value as ReviewFilter, page: 0 })}
            >
              <option value="all">Todos os incidentes</option>
              <option value="active">Somente ativos</option>
              <option value="critical">Somente críticos</option>
              <option value="resolved">Somente resolvidos</option>
            </select>
          </div>
          <div className="report-rows">
            {!live.changing && review.problems.length > 0 && (
              <div className="problem-grid report-columns" aria-hidden="true">
                <span>Problema</span>
                <span>Gravidade</span>
                <span>Registros</span>
                <span>Maior duração</span>
                <span>Situação</span>
              </div>
            )}
            {!live.changing &&
              review.problems.map((problem) => {
                const org = organizations.find((org) => org.id === problem.organizationId);
                if (!org) return null;
                return (
                  <ProblemRow
                    key={[problem.latest.id, options.period, options.filter, options.page].join("/")}
                    problem={problem}
                    slug={org.slug}
                    organization={slug ? undefined : org.displayName}
                    options={options}
                    review={review}
                  />
                );
              })}
            {!live.changing && !review.problems.length && (
              <div className="report-no-results">
                <p>{options.page ? "Nenhum outro problema nesta página." : "Nenhum incidente neste filtro."}</p>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => setOptions({ ...options, page: 0, filter: "all" })}
                >
                  Ver todos
                </button>
              </div>
            )}
            {(review.groupCount > review.pageSize || options.page > 0) && (
              <Pages
                page={options.page}
                more={(options.page + 1) * review.pageSize < review.groupCount}
                change={(page) => setOptions({ ...options, page })}
                label="Problemas"
                total={Math.ceil(review.groupCount / review.pageSize)}
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function InvestigationLinks({ slug }: { slug: string }) {
  return (
    <nav className="report-shortcuts" aria-label="Investigar agora">
      <Link href={investigationHref(slug, { mode: "duty" })}>
        <ChartNoAxesGantt />
        Plantão
      </Link>
      <Link href={investigationHref(slug, { mode: "map" })}>
        <Workflow />
        Mapa de impacto
      </Link>
    </nav>
  );
}

function PeriodSummary({ review, incomplete }: { review: Review; incomplete: boolean }) {
  const { total, active, critical, errors, longestCriticalMs } = review;
  const warnings = total - critical - errors;
  const resolved = total - active;
  const units = [
    { label: formatCount(critical, "crítico", "críticos"), value: critical, kind: "CRITICAL" },
    { label: formatCount(errors, "erro", "erros"), value: errors, kind: "ERROR" },
    { label: formatCount(warnings, "aviso", "avisos"), value: warnings, kind: "WARNING" },
  ].filter((unit) => unit.value > 0);
  const status =
    active === 0
      ? total === 1
        ? "já resolvido"
        : "todos resolvidos"
      : resolved === 0
        ? total === 1
          ? "ainda ativo"
          : "todos ativos"
        : formatCount(resolved, "resolvido", "resolvidos");
  if (!total)
    return (
      <div className="report-quiet">
        <h3>Nenhum incidente registrado no período</h3>
        {incomplete && <p>Sem leituras completas, algumas falhas podem passar despercebidas.</p>}
      </div>
    );
  const startedEarlier = longestCriticalMs > Date.parse(review.to) - Date.parse(review.from);
  return (
    <div className="report-synopsis">
      <div>
        <h3>
          {formatCount(total, "incidente", "incidentes")}, {status}
        </h3>
        {critical > 0 ? (
          <p>
            {review.activeCritical ? (
              <>
                Maior duração entre os críticos até agora <strong>· {duration(longestCriticalMs)}</strong>
              </>
            ) : (
              <>
                {critical === 1
                  ? "O incidente crítico"
                  : "O mais longo dos " + critical + " incidentes críticos"}{" "}
                durou <strong>{duration(longestCriticalMs).toLocaleLowerCase("pt-BR")}</strong>
              </>
            )}
            {startedEarlier && " (começou antes do período)"}.
          </p>
        ) : (
          <p>Nenhum incidente foi classificado como crítico.</p>
        )}
      </div>
      <div className="report-severity">
        <div className="severity-scale" aria-hidden="true">
          {units.map((unit) => (
            <i key={unit.kind} data-level={unit.kind} style={{ flex: unit.value }} />
          ))}
        </div>
        <div className="severity-labels">
          {units.map((unit) => (
            <span data-level={unit.kind} key={unit.kind}>
              <i />
              {unit.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

type RowProps = {
  problem: Problem;
  slug: string;
  organization?: string;
  review: Review;
  options: ReviewOptions;
};
function ProblemRow(props: RowProps) {
  const { problem, organization, review } = props;
  const [open, setOpen] = useState(false);
  const { latest } = problem;
  const resolved = latest.status === "RESOLVED";
  const { Icon, label } = severity[problem.severity];
  const source = [organization, problem.systemName, alertSourceLabels[problem.sourceType]]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="report-problem" data-expanded={open}>
      <button
        type="button"
        className="problem-grid problem-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="problem-origin">
          <strong>{latest.title}</strong>
          <small>{source}</small>
        </span>
        <span data-level={problem.severity} className="problem-level">
          <Icon />
          {label}
        </span>
        <span className="problem-repeats">{formatCount(problem.occurrences, "vez", "vezes")}</span>
        <span className="problem-duration">
          <span>{problem.occurrences > 1 ? "Máx. " : "Duração "}</span>
          {duration(problem.longestMs)}
        </span>
        <span className="problem-status" data-resolved={resolved}>
          {resolved ? <Check /> : <RadioTower />}
          {resolved ? "Resolvido" : latest.status === "ACKNOWLEDGED" ? "Reconhecido" : "Ativo"}
        </span>
        <ChevronDown className="problem-more" />
      </button>
      {open && <Occurrences key={problem.occurrences + "-" + latest.status} {...props} to={review.to} />}
    </article>
  );
}

function Pages({
  page,
  more,
  change,
  label,
  total,
}: {
  page: number;
  more: boolean;
  change: (next: number) => void;
  label: string;
  total?: number;
}) {
  return (
    <div className="report-pages">
      <button
        type="button"
        aria-label={label + " anteriores"}
        disabled={page === 0}
        onClick={() => change(page - 1)}
      >
        <ChevronLeft />
      </button>
      <span>
        Página {page + 1}
        {total ? " de " + total : ""}
      </span>
      <button type="button" aria-label={label + " seguintes"} disabled={!more} onClick={() => change(page + 1)}>
        <ChevronRight />
      </button>
    </div>
  );
}

function Occurrences({ problem, slug, options, to }: RowProps & { to: string }) {
  const [page, setPage] = useState(0);
  const [revision, retry] = useState(0);
  const [result, setResult] = useState<{ path: string; data?: HistoryPage }>();
  const [snapshot] = useState(to);
  const params = reviewQuery({ ...options, page });
  params.set("to", snapshot);
  const path =
    problem.occurrences > 1
      ? "/api/v1/orgs/" +
        encodeURIComponent(slug) +
        "/dashboard-summary/incidents/" +
        encodeURIComponent(problem.latest.id) +
        "?" +
        params
      : "";
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    apiFetch<HistoryPage>(path, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]) })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ path });
      });
    return () => controller.abort();
  }, [path, revision]);
  const data = path
    ? result?.path === path
      ? result.data
      : undefined
    : { items: [problem.latest], hasNext: false };
  return (
    <div className="problem-history">
      {!!data?.items.length && (
        <OccurrenceLine key={page} items={data.items} problem={problem} slug={slug} to={to} />
      )}
      {!data && result?.path !== path && <p role="status">Carregando horários…</p>}
      {((!data && result?.path === path) || data?.items.length === 0) && (
        <div className="report-no-results" role="status">
          <p>Não foi possível listar as ocorrências.</p>
          <button
            type="button"
            className="text-action"
            onClick={() => {
              setResult(undefined);
              retry((r) => r + 1);
            }}
          >
            Tentar novamente
          </button>
          <Link href={incidentLinks(slug, problem, problem.latest).detail}>Abrir último incidente</Link>
        </div>
      )}
      {(page > 0 || data?.hasNext) && (
        <Pages label="Registros" page={page} more={!!data?.hasNext} change={setPage} />
      )}
    </div>
  );
}

function OccurrenceLine({
  items,
  problem,
  slug,
  to,
}: {
  items: Occurrence[];
  problem: Problem;
  slug: string;
  to: string;
}) {
  const [selected, setSelected] = useState("");
  const item = items.find((o) => o.id === selected) ?? items[0];
  const links = incidentLinks(slug, problem, item);
  const ms = Date.parse(item.resolvedAt || to) - Date.parse(item.startedAt);
  return (
    <div className="problem-record">
      <div className="record-times">
        {items.length === 1 ? (
          <strong>
            <Clock3 />
            Início · {stamp(item.startedAt)}
          </strong>
        ) : (
          <label>
            Início da ocorrência
            <select value={item.id} onChange={(event) => setSelected(event.target.value)}>
              {items.map((option) => (
                <option key={option.id} value={option.id}>
                  {stamp(option.startedAt)} ·{" "}
                  {option.resolvedAt
                    ? duration(Date.parse(option.resolvedAt) - Date.parse(option.startedAt))
                    : "em andamento"}
                </option>
              ))}
            </select>
          </label>
        )}
        <span>
          {item.resolvedAt ? "Fim · " + stamp(item.resolvedAt) : "Em andamento"} · {duration(ms)}
        </span>
      </div>
      <div className="problem-actions">
        <Link href={links.duty}>
          <ChartNoAxesGantt />
          {links.historical ? "Plantão" : "Plantão atual"}
        </Link>
        <Link href={links.map}>
          <Workflow />
          {links.historical ? "Mapa de impacto" : "Mapa atual"}
        </Link>
        <Link href={links.detail}>
          Abrir incidente
          <ArrowRight />
        </Link>
      </div>
    </div>
  );
}
