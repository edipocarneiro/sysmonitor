import { ArrowRight, Siren } from "lucide-react";
import Link from "next/link";
import type { DashboardSummary } from "@/lib/monitoring";

export function CriticalIncident({ incident, slug, name }: { incident: DashboardSummary["topIncidents"][number]; slug: string; name: string }) {
  return <Link className="critical-incident" href={`/org/${encodeURIComponent(slug)}/operations?tab=incidents&incident=${encodeURIComponent(incident.id)}`}>
    <Siren aria-hidden="true"/><span><b>{incident.severity==="CRITICAL"?"Incidente crítico":"Incidente ativo"}</b><strong>{incident.title}</strong>
      <small>{name} · Desde <time dateTime={incident.startedAt}>{new Date(incident.startedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</time></small>
    </span><span className="critical-open">Abrir incidente <ArrowRight aria-hidden="true"/></span>
  </Link>;
}
