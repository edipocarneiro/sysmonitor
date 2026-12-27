export type TenantRole = "ADMIN" | "OPERATOR" | "VIEWER";
export type SystemKind = "API" | "BACKEND" | "FRONTEND" | "WORKER" | "SERVICE" | "DATABASE" | "EXTERNAL" | "OTHER";
export type SystemCriticality = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type EnvironmentType = "PRODUCTION" | "STAGING" | "DEVELOPMENT" | "TEST" | "OTHER";
export type ServerType = "VPS" | "VIRTUAL_MACHINE" | "PHYSICAL" | "CONTAINER_HOST" | "OTHER";
export type ServerMonitoringMethod = "MANUAL" | "AGENT";
export type ServerStatus = "ACTIVE" | "DISABLED" | "ARCHIVED";
export type DeploymentProtocol = "HTTP" | "HTTPS" | "TCP" | "OTHER";

export type EnvironmentItem = {
  id: string;
  systemId: string;
  name: string;
  type: EnvironmentType;
  enabled: boolean;
  baseUrl?: string;
  region?: string;
  timezone?: string;
  expectedAvailability?: number;
  notes?: string;
};

export type SystemItem = {
  id: string;
  name: string;
  slug: string;
  description?: string;
  criticality: SystemCriticality;
  kind: SystemKind;
  ownerTeam?: string;
  repositoryUrl?: string;
  serviceUrl?: string;
  servicePorts?: number[];
  additionalSources?: { tcp: number; heartbeats: number };
  httpReading?: { count: number; state: import("./monitoring").MonitorState | "PAUSED"; checkedAt?: string; latencyMs?: number };
  runtime?: string;
  tags: string[];
  status: "ACTIVE" | "ARCHIVED";
  environments: EnvironmentItem[];
};

export type ServerItem = {
  id: string;
  agentId?: string;
  agentCredentialPrefix?: string;
  name: string;
  hostname?: string;
  operatingSystem?: string;
  operatingSystemVersion?: string;
  serverType: ServerType;
  provider?: string;
  region?: string;
  timezone?: string;
  purpose?: string;
  tags: string[];
  monitoringMethod: ServerMonitoringMethod;
  agentVersion?: string;
  ipAddress?: string;
  lastSeenAt?: string;
  telemetryRefreshRequestedAt?: string;
  telemetryCollectedAt?: string;
  telemetryReceivedAt?: string;
  cpuUsagePercent?: number;
  memoryTotalBytes?: number;
  memoryAvailableBytes?: number;
  diskTotalBytes?: number;
  diskAvailableBytes?: number;
  uptimeSeconds?: number;
  loadAverage1m?: number;
  loadAverage5m?: number;
  loadAverage15m?: number;
  disks: { mountPoint: string; filesystem: string; totalInodes?: number; freeInodes?: number; totalBytes: number; availableBytes: number }[];
  services: { name: string; status: "active" | "inactive" | "failed" | "activating" | "deactivating" | "unknown" | "not-found" }[];
  status: ServerStatus;
};

export type Page<T> = { content: T[]; totalElements: number; totalPages: number; number: number };

export const kindLabels: Record<SystemKind, string> = {
  API: "API", BACKEND: "Backend", FRONTEND: "Frontend", WORKER: "Worker",
  SERVICE: "Serviço", DATABASE: "Banco de dados", EXTERNAL: "Serviço externo", OTHER: "Outro",
};
export const criticalityLabels: Record<SystemCriticality, string> = {
  LOW: "Baixa", MEDIUM: "Média", HIGH: "Alta", CRITICAL: "Crítica",
};
export const environmentLabels: Record<EnvironmentType, string> = {
  PRODUCTION: "Produção", STAGING: "Homologação", DEVELOPMENT: "Desenvolvimento",
  TEST: "Teste", OTHER: "Outro",
};
export const serverTypeLabels: Record<ServerType, string> = {
  VPS: "VPS", VIRTUAL_MACHINE: "Máquina virtual", PHYSICAL: "Máquina física",
  CONTAINER_HOST: "Host de contêineres", OTHER: "Outro",
};
export const serverStatusLabels: Record<ServerStatus, string> = {
  ACTIVE: "Ativo", DISABLED: "Desativado", ARCHIVED: "Arquivado",
};
export const monitoringMethodLabels: Record<ServerMonitoringMethod, string> = {
  MANUAL: "Cadastro manual", AGENT: "Agente Monitor",
};

export function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

export function parseTags(value: FormDataEntryValue | null) {
  return String(value ?? "").split(",").map(tag => tag.trim()).filter(Boolean).slice(0, 20);
}

export function optional(value: FormDataEntryValue | null) {
  const normalized = String(value ?? "").trim();
  return normalized || undefined;
}

export function formatServicePorts(ports: number[] = []) {
  const values = [...new Set(ports)].filter(port => Number.isInteger(port) && port >= 1 && port <= 65535)
    .sort((left, right) => left - right);
  if (!values.length) return "Não informada";
  if (values.length <= 3) return values.join(", ");
  return `${values.slice(0, 3).join(", ")} +${values.length - 3}`;
}
