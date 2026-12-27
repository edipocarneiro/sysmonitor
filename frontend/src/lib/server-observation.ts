import { serverStatusLabels, type ServerItem } from "./inventory";

export function serviceExceptions(server: ServerItem) {
  const labels: Record<string, string> = { failed: "Failed", inactive: "Stopped", "not-found": "Not found" };
  return (server.services ?? []).filter(service => Object.hasOwn(labels, service.status)).map(service => ({ name: service.name, label: labels[service.status] }));
}

export function serverObservation(server: ServerItem) {
  const sample = server.telemetryCollectedAt;
  const history = sample ? "Last sample at " + new Date(sample).toLocaleString("en-US") : "";
  if (server.status !== "ACTIVE") return { label: serverStatusLabels[server.status], detail: history || "Monitoring paused", tone: "suspended" };
  if (server.monitoringMethod === "MANUAL") return { label: "Manual", detail: history || "No automatic collection", tone: "neutral" };
  if (!sample) return { label: "No collection", detail: server.lastSeenAt ? `Last contact at ${new Date(server.lastSeenAt).toLocaleString("en-US")}` : "Waiting for first measurement", tone: "offline" };
  const age = Math.max(0,Date.now() - Date.parse(sample));
  const late = age > 12 * 60 * 60 * 1000;
  const minutes = Math.floor(age / 60000);
  const elapsed = minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes/60)} h ago` : `${Math.floor(minutes/1440)} d ago`;
  return { label: late ? "Collection delayed" : "Up to date", tone: late ? "warning" : "active", detail: `Sampled ${elapsed} · ${new Date(sample).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" })}` };
}
