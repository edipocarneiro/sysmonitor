import { describe, expect, test } from "vitest";
import {
  authorizedInvestigation,
  collect,
  edges,
  failureSpans,
  windowSummary,
  investigationHref,
  moment,
  momentSlot,
  nearEvent,
  resource,
  sequence,
  signal,
  value,
  type Investigation,
} from "./investigation";

const start = Date.parse("2026-12-11T10:00:00Z");
test("counts observations across gaps and only reports a measured clear interval", () => {
  const [partial, ok] = data.samples;
  expect(windowSummary([ok, partial, undefined, partial, ok])).toEqual({
    count: 8,
    failures: 2,
    missing: 1,
    first: 1,
    clear: 4,
  });
  expect(windowSummary([partial, undefined]).clear).toBe(-1);
  expect(windowSummary([undefined])).toEqual({ count: 0, failures: 0, missing: 1, first: -1, clear: -1 });
});
test("groups adjacent partial and total failures without bridging gaps or successful checks", () => {
  const [partial, ok] = data.samples;
  const failed = { ...partial, failures: 3 };
  expect(failureSpans([partial, failed, undefined, partial, ok, failed])).toEqual([
    { start: 0, end: 2, failures: 4, count: 6 },
    { start: 3, end: 4, failures: 1, count: 3 },
    { start: 5, end: 6, failures: 3, count: 3 },
  ]);
  expect(failureSpans([ok, undefined, { ...failed, count: 0 }])).toEqual([]);
});
const data: Investigation = {
  window: {
    from: new Date(start).toISOString(),
    to: new Date(start + 900000).toISOString(),
    stepSeconds: 60,
    slots: 15,
  },
  page: 0,
  hasNext: false,
  historyAvailable: true,
  moreDeployments: false,
  moreIncidents: false,
  sources: [
    { kind: "TCP", id: "t", environmentId: "east", systemId: "api", name: "Porta", enabled: true },
    { kind: "EVENT", id: "east", environmentId: "east", systemId: "api", name: "Leste", enabled: true },
  ],
  deployments: ["east", "west"].map((id) => ({
    environmentId: id,
    environment: id,
    systemId: "api",
    system: "API",
    server: "Servidor",
    serverId: id + "-01",
  })),
  incidents: [
    {
      id: "i",
      severity: "ERROR",
      sourceId: "t",
      title: "Parada",
      startedAt: new Date(start + 68000).toISOString(),
    },
  ],
  samples: [
    {
      sourceId: "t",
      kind: "TCP",
      slot: 1,
      count: 3,
      failures: 1,
      value: 94,
      lastMs: start + 90000,
      firstFailureMs: start + 63000,
    },
    {
      sourceId: "t",
      kind: "TCP",
      slot: 4,
      count: 1,
      failures: 0,
      value: 54,
      lastMs: start + 264000,
      firstFailureMs: null,
    },
  ],
};

describe("synchronized investigation", () => {
  test("login resumes only a local investigation in the signed-in user's organizations", () => {
    const orgs = [{ slug: "demoworks" }];
    const path = "/org/demoworks/investigation";
    expect(authorizedInvestigation(path + "?slot=0&mode=map&extra=secret", orgs)).toBe(
      path + "?mode=map&slot=0",
    );
    for (const target of [
      "https://example.test",
      "//example.test",
      "/org/other/investigation",
      path + "/../settings",
      "/platform",
    ]) {
      expect(authorizedInvestigation(target, orgs)).toBeUndefined();
    }
  });
  test("gaps stay unknown and do not resolve a failure", () => {
    const rows = collect(data);
    expect(rows[0].slots.slice(0, 5).map(signal)).toEqual(["unknown", "slow", "unknown", "unknown", "ok"]);
    expect(rows[1].slots.every((point) => point === undefined)).toBe(true);
    expect(sequence(data, rows).map((c) => c.ms - start)).toEqual([63000, 68000, 264000]);
    expect(value(rows[0].slots[1])).toBe("94 ms");
    expect(value(undefined)).toBe("—");
  });
  test("only registered deployments of the selected environment are included", () => {
    expect(edges(data, data.sources[0]).map((link) => link.serverId)).toEqual(["east-01"]);
    expect(edges(data, { id: "west-01", kind: "SERVER", name: "West", enabled: true })[0].environmentId).toBe(
      "west",
    );
  });
  test("pins the slot at the edge and keeps the selected period for event links", () => {
    expect(momentSlot(data, moment(data, 15))).toBe(14);
    expect(nearEvent(data.window.from, start + 900000).slot).toBe(7);
    expect(nearEvent(data.window.from, start + 200 * 86400000)).toEqual({});
    const url = new URL(resource("team", data.sources[1], moment(data, 2)), "https://example.test");
    expect(url.searchParams.get("environmentId")).toBe("east");
    expect(url.searchParams.get("anchor")).toBe(new Date(start + 120000).toISOString());
    expect(investigationHref("team", { slot: 0, mode: "map" })).toContain("slot=0");
  });
});
