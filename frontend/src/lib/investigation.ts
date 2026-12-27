export type SourceKind = "HTTP" | "TCP" | "HEARTBEAT" | "SERVER" | "EVENT";
export type Mode = "duty" | "map" | "sequence";
export type Tone = "ok" | "slow" | "fail" | "unknown";
export type Source = {
  id: string;
  kind: SourceKind;
  name: string;
  environmentId?: string;
  environment?: string;
  systemId?: string;
  system?: string;
  enabled: boolean;
};
export type Deployment = {
  environmentId: string;
  environment: string;
  systemId: string;
  system: string;
  serverId: string;
  server: string;
};
export type Observation = {
  sourceId: string;
  kind: SourceKind;
  slot: number;
  count: number;
  failures: number;
  value: number;
  lastMs: number;
  firstFailureMs: number | null;
};
export type Case = {
  id: string;
  sourceId: string;
  systemId?: string;
  title: string;
  severity: string;
  startedAt: string;
  resolvedAt?: string;
};
export type Investigation = {
  window: { from: string; to: string; stepSeconds: number; slots: number };
  page: number;
  hasNext: boolean;
  sources: Source[];
  deployments: Deployment[];
  moreDeployments: boolean;
  incidents: Case[];
  moreIncidents: boolean;
  historyAvailable: boolean;
  samples: Observation[];
};
export type Scope = { systemId?: string; serverId?: string; focus?: string };
export type ReplayOptions = Scope & {
  mode?: Mode;
  period?: string;
  end?: string;
  slot?: number;
  page?: number;
};
export const periods = new Map([
  ["15m", "15 min"],
  ["1h", "1 hour"],
  ["6h", "6 hours"],
  ["24h", "24 hours"],
  ["7d", "7 days"],
]);
export const kinds = {
  HTTP: "HTTP",
  TCP: "TCP",
  SERVER: "Server",
  EVENT: "Events",
  HEARTBEAT: "Heartbeat",
};
export const labels = { unknown: "No data", ok: "Reading", slow: "Partial failure", fail: "Failure" };
export const caption = (s: Source) => (s.kind === "EVENT" ? (s.system || s.name) + " · Events" : s.name);
export const measure = (s: Source) =>
  s.kind === "SERVER"
    ? "Avg. CPU"
    : s.kind === "EVENT"
      ? "Retained events"
      : s.kind === "HEARTBEAT"
        ? "Signals received"
        : "Avg. response";
export const seriesKey = (s: Source) => s.kind + "-" + s.id;
export const moment = (d: Investigation, slot: number) =>
  Date.parse(d.window.from) + slot * d.window.stepSeconds * 1000;
export const momentSlot = (d: Investigation, ms: number) =>
  Math.max(0, Math.min(d.window.slots - 1, Math.floor((ms - moment(d, 0)) / (d.window.stepSeconds * 1000))));
const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export const clock = (ms: number, date = false) =>
  new Date(ms).toLocaleString("en-US", {
    ...(date ? ({ day: "2-digit", month: "2-digit" } as const) : {}),
    hour: "2-digit", hourCycle: "h23",
    minute: "2-digit",
  });
export const precise = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit", hourCycle: "h23",
    minute: "2-digit",
    second: "2-digit",
  });

export function signal(sample?: Observation): Tone {
  if (!sample?.count) return "unknown";
  if (sample.failures === 0) return "ok";
  return sample.failures === sample.count ? "fail" : "slow";
}
export function value(sample?: Observation) {
  if (!sample?.count) return "—";
  if (sample.kind === "EVENT" || sample.kind === "HEARTBEAT") return fmt.format(sample.count);
  if (sample.kind === "SERVER") return fmt.format(sample.value) + "%";
  return fmt.format(sample.value) + " ms";
}
export function magnitude(sample: Observation) {
  return sample.kind === "EVENT" || sample.kind === "HEARTBEAT" ? sample.count : sample.value;
}
export type Row = { source: Source; slots: (Observation | undefined)[] };

export function windowSummary(points: Row["slots"]) {
  let count = 0,
    failures = 0,
    missing = 0;
  for (const sample of points) {
    if (!sample?.count) {
      missing++;
      continue;
    }
    count += sample.count;
    failures += sample.failures;
  }
  const first = points.findIndex((p) => p?.count && p.failures > 0);
  const clear = first < 0 ? -1 : points.findIndex((p, i) => i > first && signal(p) === "ok");
  return { count, failures, missing, first, clear };
}

// Consecutive buckets with failures are evidence, not an outage duration.
export function failureSpans(points: Row["slots"]) {
  const spans: { start: number; end: number; failures: number; count: number }[] = [];
  points.forEach((point, slot) => {
    if (!point?.count || !point.failures) return;
    const previous = spans.at(-1);
    if (previous?.end === slot) {
      previous.end++;
      previous.failures += point.failures;
      previous.count += point.count;
    } else {
      spans.push({ start: slot, end: slot + 1, failures: point.failures, count: point.count });
    }
  });
  return spans;
}

export function collect(d: Investigation): Row[] {
  const rows = d.sources.map((source) => ({
    source,
    slots: Array<Observation | undefined>(d.window.slots).fill(undefined),
  }));
  const lookup = new Map(rows.map((row) => [seriesKey(row.source), row]));
  for (const sample of d.samples) {
    const row = lookup.get(sample.kind + "-" + sample.sourceId);
    if (row && sample.slot >= 0 && sample.slot < d.window.slots) row.slots[sample.slot] = sample;
  }
  return rows;
}
export function edges(d: Investigation, selected: Source) {
  return d.deployments.filter((link) =>
    selected.kind === "SERVER"
      ? link.serverId === selected.id
      : link.environmentId === selected.environmentId,
  );
}
export function resource(slug: string, source: Source, at: number) {
  const base = "/org/" + encodeURIComponent(slug),
    id = encodeURIComponent(source.id);
  switch (source.kind) {
    case "SERVER":
      return base + "/servers/" + id;
    case "EVENT":
      return (
        base +
        "/events?" +
        new URLSearchParams({
          range: "1h",
          environmentId: source.id,
          systemId: source.systemId || "",
          anchor: new Date(at).toISOString(),
        })
      );
    case "TCP":
      return base + "/operations?tab=tcp&tcp=" + id;
    case "HEARTBEAT":
      return base + "/operations?tab=heartbeats&heartbeat=" + id;
    case "HTTP":
      return base + "/monitors?monitorId=" + id;
  }
}
export function investigationHref(slug: string, options: ReplayOptions = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(options)) if (v != null && v !== "") params.set(k, String(v));
  return "/org/" + encodeURIComponent(slug) + "/investigation" + (params.size ? "?" + params : "");
}
export function nearEvent(at: string, now = Date.now()) {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms) || ms < now - 180 * 86400000) return {};
  const end = Math.min(ms + 8 * 60000, now);
  return {
    end: new Date(end).toISOString(),
    period: "15m",
    slot: Math.min(14, Math.max(0, 15 - Math.ceil((end - ms) / 60000))),
  };
}
export type Change = {
  ms: number;
  title: string;
  description: string;
  sourceId?: string;
  tone: Tone;
  incident?: string;
};
export function sequence(d: Investigation, rows: Row[]): Change[] {
  const entries: Change[] = [];
  const start = moment(d, 0),
    end = moment(d, d.window.slots);
  for (const incident of d.incidents) {
    const opened = Date.parse(incident.startedAt);
    entries.push({
      ms: opened,
      title: incident.title,
      description: opened < start ? "Open before period" : "Incident opened",
      sourceId: incident.sourceId,
      tone: "fail",
      incident: incident.id,
    });
    const closed = Date.parse(incident.resolvedAt || "");
    if (closed >= start && closed < end)
      entries.push({
        ms: closed,
        title: incident.title,
        description: "Incident closed",
        sourceId: incident.sourceId,
        tone: "ok",
        incident: incident.id,
      });
  }
  for (const { source, slots } of rows) {
    let failed = false;
    for (const sample of slots) {
      if (!sample) continue;
      if (sample.failures > 0 && !failed)
        entries.push({
          ms: sample.firstFailureMs ?? sample.lastMs,
          title: caption(source),
          description: source.kind === "EVENT" ? "Error registered" : "Failed check",
          sourceId: source.id,
          tone: signal(sample),
        });
      if (failed && !sample.failures)
        entries.push({
          ms: sample.lastMs,
          title: caption(source),
          description: source.kind === "EVENT" ? "Events without error in the interval" : "New passing check",
          sourceId: source.id,
          tone: "ok",
        });
      failed = sample.failures > 0;
    }
  }
  return entries.sort((a, b) => a.ms - b.ms);
}

// Rebuild a local investigation route only after the session's memberships are known.
export function authorizedInvestigation(target: string | null, organizations: { slug: string }[]) {
  if (!target || target.length > 1500) return;
  const [path, query] = target.split("?", 2);
  const org = organizations.find(({ slug }) => path === investigationHref(slug));
  if (!org) return;
  const input = new URLSearchParams(query);
  const params = new URLSearchParams();
  for (const key of ["systemId", "serverId", "focus", "mode", "period", "end", "slot"]) {
    const value = input.get(key);
    if (value) params.set(key, value);
  }
  return investigationHref(org.slug) + (params.size ? "?" + params : "");
}
