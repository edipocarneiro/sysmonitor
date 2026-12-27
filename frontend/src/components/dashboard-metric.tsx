"use client";

import { ArrowRight, ListFilter } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export type MetricTone = "neutral" | "positive" | "warning" | "danger";

type MetricContentProps = {
  label: string;
  value: number;
  icon: ReactNode;
  action?: string;
  actionIcon: ReactNode;
  filterAction?: boolean;
};

export function DashboardMetricFilter({
  id,
  label,
  value,
  icon,
  tone = "neutral",
  active,
  controls,
  onSelect,
}: {
  id: string;
  label: string;
  value: number;
  icon: ReactNode;
  tone?: MetricTone;
  active: boolean;
  controls: string;
  onSelect: () => void;
}) {
  return <button
    id={`${id}-metric`}
    className={`dashboard-metric ${tone} ${active ? "active" : ""}`}
    type="button"
    aria-pressed={active}
    aria-controls={controls}
    aria-label={`${label}: ${value.toLocaleString("pt-BR")}. ${active ? "Filtro ativo" : "Aplicar filtro"}`}
    onClick={onSelect}
  >
    <MetricContent label={label} value={value} icon={icon} action={active ? "Filtro ativo" : "Filtrar"} actionIcon={<ListFilter />} filterAction />
  </button>;
}

export function DashboardMetricLink({
  id,
  label,
  value,
  icon,
  href,
  action = "Abrir lista",
  tone = "neutral",
}: {
  id: string;
  label: string;
  value: number;
  icon: ReactNode;
  href: string;
  action?: string;
  tone?: MetricTone;
}) {
  return <Link id={`${id}-metric`} className={`dashboard-metric metric-link ${tone}`} href={href}>
    <MetricContent label={label} value={value} icon={icon} action={action} actionIcon={<ArrowRight />} />
  </Link>;
}

function MetricContent({ label, value, icon, action, actionIcon, filterAction = false }: MetricContentProps) {
  return <>
    <span className="dashboard-metric-icon">{icon}</span>
    <strong>{value.toLocaleString("pt-BR")}</strong>
    <span className="dashboard-metric-label">{label}</span>
    <span className={`dashboard-metric-action ${filterAction ? "dashboard-metric-filter-action" : ""}`} aria-hidden={filterAction || undefined}><span>{action}</span> {actionIcon}</span>
  </>;
}
