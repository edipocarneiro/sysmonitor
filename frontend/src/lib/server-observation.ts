import { serverStatusLabels, type ServerItem } from "./inventory";

export function serviceExceptions(server: ServerItem) {
  const labels: Record<string, string> = { failed: "Falhou", inactive: "Parado", "not-found": "Não encontrado" };
  return (server.services ?? []).filter(service => Object.hasOwn(labels, service.status)).map(service => ({ name: service.name, label: labels[service.status] }));
}

export function serverObservation(server: ServerItem) {
  const sample = server.telemetryCollectedAt;
  const history = sample ? "Última amostra em " + new Date(sample).toLocaleString("pt-BR") : "";
  if (server.status !== "ACTIVE") return { label: serverStatusLabels[server.status], detail: history || "Coletas operacionais pausadas", tone: "suspended" };
  if (server.monitoringMethod === "MANUAL") return { label: "Manual", detail: history || "Sem coleta automática", tone: "neutral" };
  if (!sample) return { label: "Sem coleta", detail: server.lastSeenAt ? `Último contato em ${new Date(server.lastSeenAt).toLocaleString("pt-BR")}` : "Aguardando primeira medição", tone: "offline" };
  const age = Math.max(0,Date.now() - Date.parse(sample));
  const late = age > 12 * 60 * 60 * 1000;
  const minutes = Math.floor(age / 60000);
  const elapsed = minutes < 1 ? "agora" : minutes < 60 ? `há ${minutes} min` : minutes < 1440 ? `há ${Math.floor(minutes/60)} h` : `há ${Math.floor(minutes/1440)} d`;
  return { label: late ? "Coleta atrasada" : "Coleta em dia", tone: late ? "warning" : "active", detail: `Amostra ${elapsed} · ${new Date(sample).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` };
}
