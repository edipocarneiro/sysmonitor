"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { InvestigationBoard } from "@/components/investigation-board";
import { investigationHref, periods, type ReplayOptions } from "@/lib/investigation";

export default function InvestigationPage() {
  const { slug } = useParams<{ slug: string }>();
  const query = useSearchParams();
  const mode = query.get("mode"),
    period = query.get("period") || "1h";
  const end = query.get("end");
  const options: ReplayOptions = {
    mode: mode === "sequence" || mode === "map" ? mode : "duty",
    period: periods.has(period) ? period : "1h",
    systemId: query.get("systemId") || undefined,
    serverId: query.get("serverId") || undefined,
    focus: query.get("focus") || undefined,
    end: end && Number.isFinite(Date.parse(end)) ? new Date(end).toISOString() : undefined,
    slot: query.has("slot") ? Math.max(0, Math.floor(Number(query.get("slot")) || 0)) : undefined,
  };
  return (
    <AppShell tenantSlug={slug}>
      <header className="page-header replay-heading">
        <div>
          <h1>Investigação</h1>
        </div>
        {(options.serverId || options.systemId || options.focus || options.end) && (
          <Link href={investigationHref(slug)} className="secondary-button">
            Todas as fontes
          </Link>
        )}
      </header>
      <InvestigationBoard slug={slug} options={options} standalone />
    </AppShell>
  );
}
