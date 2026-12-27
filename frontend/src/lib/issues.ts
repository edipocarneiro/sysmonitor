import { ResourceReference } from "@/lib/events";

export type IssueStatus = "OPEN" | "RESOLVED" | "IGNORED";

export type IssueItem = {
  id: string;
  fingerprint: string;
  fingerprintVersion: string;
  title: string;
  mainFrame?: string;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  retainedOccurrences: number;
  status: IssueStatus;
  system: ResourceReference;
  environment: ResourceReference;
};

export type IssuePage = {
  content: IssueItem[];
  page: number;
  size: number;
  totalPages: number;
  totalElements: number;
};

export type IssueOccurrence = {
  eventId: string;
  timestamp: string;
  level: "INFO" | "WARN" | "ERROR" | "CRITICAL";
  message: string;
  source?: string;
  host?: string;
  exceptionType?: string;
};

export type IssueEvidence = {
  generatedAt: string;
  environmentId: string;
  latestStackTrace?: string;
  occurrences: IssueOccurrence[];
};

export const issueStatusLabels: Record<IssueStatus, string> = {
  OPEN: "Aberto",
  RESOLVED: "Resolvido",
  IGNORED: "Ignorado",
};
