import { formatCount } from "./format";
import type { DashboardSummary } from "./monitoring";
import type { Incident } from "./operations";
import { investigationHref, nearEvent } from "./investigation";

export type Occurrence = Pick<Incident, "id" | "title" | "startedAt" | "resolvedAt" | "status">;
export type Problem = Pick<Incident, "systemId" | "sourceId" | "sourceType" | "severity"> & {
  organizationId: string;
  systemName?: string;
  occurrences: number;
  longestMs: number;
  latest: Occurrence;
};
export type Review = {
  from: string;
  to: string;
  total: number;
  active: number;
  critical: number;
  activeCritical: number;
  errors: number;
  longestCriticalMs: number;
  groupCount: number;
  page: number;
  pageSize: number;
  problems: Problem[];
};
export type HistoryPage = { page: number; hasNext: boolean; items: Occurrence[] };
export type Period = "1h" | "24h" | "7d";
export type ReviewFilter = "all" | "active" | "critical" | "resolved";
export type ReviewOptions = { period: Period; filter: ReviewFilter; page: number };

export function reviewOptions(query: Pick<URLSearchParams, "get">): ReviewOptions {
  const period = query.get("period");
  const filter = query.get("incidentFilter");
  const page = Number(query.get("incidentPage"));
  return {
    period: period === "1h" || period === "7d" ? period : "24h",
    filter: filter === "active" || filter === "critical" || filter === "resolved" ? filter : "all",
    page: Number.isInteger(page) && page > 0 && page <= 100000 ? page : 0,
  };
}

export function reviewQuery({ period, filter, page }: ReviewOptions) {
  const query = new URLSearchParams();
  if (period !== "24h") query.set("period", period);
  if (filter !== "all") query.set("incidentFilter", filter);
  if (page) query.set("incidentPage", String(page));
  return query;
}

export function duration(ms: number) {
  if (ms < 1000) return "Less than 1 s";
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const pair = (a: number, unit: string, b: number, second: string) =>
    a + " " + unit + (b ? " " + b + " " + second : "");
  if (hours >= 24) return pair(Math.floor(hours / 24), "d", hours % 24, "h");
  if (hours) return pair(hours, "h", minutes % 60, "min");
  if (minutes) return pair(minutes, "min", seconds % 60, "s");
  return seconds + " s";
}

export function currentState(summary: DashboardSummary, expired: boolean) {
  const { review, organizations } = summary;
  const count = (key: "openIncidents" | "openIssues" | "monitorsDown" | "monitorsDegraded") =>
    organizations.reduce((sum, org) => sum + org[key], 0);
  const active = review?.active ?? count("openIncidents");
  const critical = review?.activeCritical ?? 0;
  const issues = count("openIssues"),
    down = count("monitorsDown"),
    degraded = count("monitorsDegraded");
  const missing = organizations.filter((org) => !org.signalCoverage.total).length;
  const incomplete =
    missing > 0 ||
    !organizations.length ||
    organizations.some((org) => org.signalCoverage.fresh < org.signalCoverage.total);
  const signals = [
    down && formatCount(down, "monitor down", "monitors down"),
    degraded && formatCount(degraded, "monitor pending confirmation", "monitors pending confirmation"),
    issues && formatCount(issues, "open issue", "open issues"),
  ]
    .filter(Boolean)
    .join(" · ");
  if (expired)
    return { tone: "warning", title: "Out-of-date summary", signals, missing, actionable: !!signals };
  if (active)
    return {
      tone: critical || down ? "urgent" : "warning",
      title:
        critical === active
          ? formatCount(active, "active critical incident", "active critical incidents")
          : formatCount(active, "active incident", "active incidents") +
            (critical ? " · " + formatCount(critical, "critical", "critical") : ""),
      signals,
      missing,
      actionable: !!signals,
    };
  if (signals)
    return {
      tone: down ? "urgent" : "warning",
      title: "No active incidents, but some issues remain",
      signals,
      missing,
      actionable: !!signals,
    };
  if (!organizations.length || organizations.every((org) => !org.signalCoverage.fresh)) {
    return {
      tone: "warning",
      title: "No current readings",
      signals: "No active incidents recorded",
      missing,
      actionable: false,
    };
  }
  return {
    tone: incomplete ? "warning" : "ok",
    title: "No active incidents",
    signals,
    missing,
    actionable: !!signals,
  };
}

export function incidentLinks(slug: string, problem: Problem, item: Occurrence, now = Date.now()) {
  const focus = ["ISSUE", "CVENGINE"].includes(problem.sourceType) ? undefined : problem.sourceId;
  const window = nearEvent(item.startedAt, now);
  const scope = { systemId: problem.systemId, focus, ...window };
  return {
    detail:
      "/org/" + encodeURIComponent(slug) + "/operations?tab=incidents&incident=" + encodeURIComponent(item.id),
    map: investigationHref(slug, { ...scope, mode: "map" }),
    duty: investigationHref(slug, { ...scope, mode: "duty" }),
    historical: !!window.end,
  };
}
