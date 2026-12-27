export type MonitorState = "UP" | "DEGRADED" | "DOWN" | "UNKNOWN";
export type SignalCoverageState = "CURRENT" | "PARTIAL" | "STALE" | "NO_DATA";
export type HttpMonitor = { id:string; systemId:string; environmentId:string; name:string; url:string;
  method:"GET"|"HEAD"; intervalSeconds:number; timeoutMs:number; expectedStatus:number; enabled:boolean;
  state:MonitorState; consecutiveFailures:number; consecutiveSuccesses:number; lastCheckedAt?:string;
  lastResponseTimeMs?:number; lastHttpStatus?:number; lastError?:string; nextRunAt:string; };
export type DashboardSummary = {
  review?: import("./incident-review").Review;
  generatedAt:string;
  organizations:Array<{id:string;slug:string;displayName:string;systems:number;servers:number;openIssues:number;openIncidents:number;retainedOccurrences:number;monitorsTotal:number;monitorsDown:number;monitorsDegraded:number;signalCoverage:{total:number;fresh:number;stale:number;missing:number;latestSignalAt?:string;state:SignalCoverageState}}>;
  topIssues:Array<{id:string;organizationId:string;organizationName:string;title:string;mainFrame?:string;retainedOccurrences:number;lastSeen:string;systemName:string;environmentName:string}>;
  topMonitors:Array<{id:string;organizationId:string;organizationName:string;name:string;state:MonitorState;lastError?:string;lastCheckedAt?:string;systemName:string;environmentName:string}>;
  topIncidents:Array<{id:string;organizationId:string;organizationName:string;title:string;severity:"WARNING"|"ERROR"|"CRITICAL";status:"OPEN"|"ACKNOWLEDGED";startedAt:string}>;
};

export type SourceKind = "HTTP" | "TCP" | "HEARTBEAT" | "AGENT";
export type SourceGroup = {
  kind: SourceKind; configured: number; enabled?: number; down: number; degraded: number; gaps: number;
  pendingSources: Array<{ id: string; name: string; lastObservedAt?: string | null }>;
};
export type TenantDashboardSummary = DashboardSummary & { sourceGroups?: SourceGroup[] };

export type TcpMonitor={id:string;systemId:string;environmentId:string;name:string;host:string;port:number;intervalSeconds:number;timeoutMs:number;enabled:boolean;state:MonitorState;consecutiveFailures:number;consecutiveSuccesses:number;lastCheckedAt?:string;lastResponseTimeMs?:number;lastResult?:string;lastError?:string;nextRunAt:string};
export type HeartbeatMonitor={id:string;systemId:string;environmentId:string;name:string;tokenHint:string;expectedIntervalSeconds:number;gracePeriodSeconds:number;enabled:boolean;state:"OK"|"LATE"|"MISSING"|"UNKNOWN";lastReceivedAt?:string;lastLateAt?:string;lastMissingAt?:string;createdAt:string;updatedAt:string};
export type HeartbeatReceipt={id:string;timestamp:string};
export type HeartbeatHistory={generatedAt:string;receipts:HeartbeatReceipt[]};
export type MonitorExecution = { id:string;timestamp:string;status:"UP"|"DOWN";responseTimeMs:number;httpStatus?:number;error?:string };
export type MonitorHistory = { generatedAt:string;executions:MonitorExecution[] };
export const monitorStateLabels:Record<MonitorState,string>={UP:"Disponível",DEGRADED:"Em confirmação",DOWN:"Indisponível",UNKNOWN:"Sem leitura"};
export const signalCoverageLabels:Record<SignalCoverageState,string>={CURRENT:"Coleta atual",PARTIAL:"Cobertura parcial",STALE:"Coleta desatualizada",NO_DATA:"Sem coleta automática"};
