export const alertSourceLabels = {
  HTTP_MONITOR: "HTTP Monitor",
  TCP_MONITOR: "TCP Monitor",
  HEARTBEAT: "Heartbeat",
  POWER: "Energy",
  ISSUE: "Error volume",
  LOGIN_FAILURE: "Login failures",
  GATEWAY_HEALTH: "Gateway Health",
} as const;

type AlertSourceType = keyof typeof alertSourceLabels;
export const incidentSourceLabels = { ...alertSourceLabels, CVENGINE: "cvENGINE" } as const;

export type Incident={id:string;systemId?:string;problemKey:string;sourceType:keyof typeof incidentSourceLabels;sourceId:string;severity:"WARNING"|"ERROR"|"CRITICAL";title:string;status:"OPEN"|"ACKNOWLEDGED"|"RESOLVED";cause?:string;startedAt:string;acknowledgedAt?:string;resolvedAt?:string;updatedAt:string};
export type IncidentDetail={incident:Incident;timeline:Array<{id:string;type:string;message:string;actorUserId?:string;occurredAt:string;evidenceEventId?:string}>};
export type AlertChannel={id:string;name:string;type:"EMAIL"|"WEBHOOK"|"TELEGRAM";destination:string;secretConfigured:boolean;callMeBotEnabled:boolean;callMeBotConfigured:boolean;callMeBotPhoneHint?:string;enabled:boolean};
export type TelegramDiscovery={botUsername:string;botName:string;chats:Array<{id:string;title:string;type:string}>};
export type AlertRule={id:string;channelId:string;name:string;sourceType:AlertSourceType;minimumOccurrences:number;cooldownSeconds:number;notifyRecovery:boolean;enabled:boolean;muteUntil?:string};
export type Notification={id:string;channelName?:string;resourceName?:string;incidentId?:string;kind:"TRIGGER"|"RECOVERY"|"TEST";title:string;deliveryProvider:"EMAIL"|"WEBHOOK"|"TELEGRAM"|"CALLMEBOT";status:"PENDING"|"RETRY"|"DELIVERED"|"SUPPRESSED"|"DEAD_LETTER";attempts:number;deliveredAt?:string;lastError?:string;createdAt:string};

export type SystemOperationalSummary={
  period:"24h"|"7d"|"30d";
  bucketSeconds?:number;
  from:string;
  to:string;
  state:"HEALTHY"|"DEGRADED"|"DOWN"|"NO_DATA";
  availabilityPercent?:number;
  errorEventRatePercent?:number;
  totalEvents:number;
  errorEvents:number;
  lastEventAt?:string;
  activeIncidents:number;
  monitors:{total:number;up:number;degraded:number;down:number;noData:number};
  historyState:"AVAILABLE"|"PARTIAL"|"UNAVAILABLE";
  points:Array<{timestamp:string;availabilityPercent?:number;latencyMs?:number;eventCount:number;errorCount:number;activeIncidents:number;monitorChecks:number}>;
  recentErrors:Array<{id:string;title:string;lastSeen:string;occurrences:number;status:"OPEN"|"RESOLVED"|"IGNORED";environment:{id:string;name?:string}}>;
};
