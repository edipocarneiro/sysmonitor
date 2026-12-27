export type EventLevel = "INFO" | "WARN" | "ERROR" | "CRITICAL";

export type ResourceReference = { id: string; name?: string };

export type EventItem = {
  id: string;
  timestamp: string;
  level: EventLevel;
  message: string;
  source?: string;
  host?: string;
  exceptionType?: string;
  system: ResourceReference;
  environment: ResourceReference;
};

export type EventPage = {
  items: EventItem[];
  nextCursor?: string;
  hasMore: boolean;
  from: string;
  to: string;
};

export type EventDetail = EventItem & {
  receivedAt: string;
  expiresAt: string;
  stackTrace?: string;
  metadata: unknown;
  clientEventId?: string;
};

export const eventLevelLabels: Record<EventLevel, string> = {
  INFO: "Informação",
  WARN: "Atenção",
  ERROR: "Erro",
  CRITICAL: "Crítico",
};
