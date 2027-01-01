export type SettingsView = "account" | "sessions" | "access" | "organizations" | "users";

export type RouteUiContext = {
  helpTitle: string;
  helpText: string;
  helpAction: string;
  helpHref: string;
};

const settingsViews: SettingsView[] = ["account", "sessions", "access", "organizations", "users"];

export function settingsViewFromHash(hash: string): SettingsView | null {
  const value = hash.replace(/^#/, "") as SettingsView;
  return settingsViews.includes(value) ? value : null;
}

export function routeUiContext(pathname: string): RouteUiContext {
  if (pathname === "/login") return context("Sign in", "Monitor Access", "Sign in to see the organizations you belong to.", "Back to login", "/login");
  if (pathname === "/account/setup") return context("Configure Access", "Secure activation", "Set your password using your invitation or recovery link. Each link works only once.", "Open settings", "/account/setup");
  if (pathname === "/dashboard") return context("Fleet overview", "Fleet overview", "Filter organizations by status, then open one to review its monitoring data.", "Review account and access", "/settings#access");
  if (pathname === "/platform") return context("Platform", "Global governance", "Create organizations here. Manage users, memberships and roles in access settings.", "Manage people and access", "/settings#access");
  if (pathname === "/settings") return context("Account & sessions", "Account and access", "Manage your password and sessions. Administrators can also manage users and organizations.", "Back to fleet overview", "/dashboard");

  const match = pathname.match(/^\/org\/([^/]+)(?:\/(.*))?$/);
  if (!match) return context("Operations", "Monitor Help", "Select an organization and start with the signal that needs attention.", "Open fleet overview", "/dashboard");

  const slug = match[1];
  const section = match[2] ?? "";
  const base = `/org/${slug}`;
  if (section === "security") return context("Security", "Security center", "Select Query cvENGINE to read findings from the linked project. Simulation uses fictional data.", "Back to organization", base);
  if (!section) return context("Overview", "Organization status", "Check signal coverage before interpreting metrics. Open the relevant evidence from the attention queue.", "Open operations center", `${base}/operations`);
  if (section === "investigation") return context("Investigation", "Investigation timeline", "Choose a time on the Timeline, inspect connections under Impact and open records under Sequence. Comparisons use the first interval in the window.", "Back to the organization", base);
  if (section === "operations") return context("Operations center", "Operational response", "Track incidents and configure TCP monitors, heartbeats and alerts. Copy the URL to share the current view.", "Open incidents", `${base}/operations?tab=incidents`);
  if (section === "events") return context("Events", "Event query", "Filter events by keyword, time range and severity. An empty result does not guarantee a healthy system.", "View grouped errors", `${base}/errors`);
  if (section === "errors") return context("Issues", "Issue investigation", "Open an issue to review recent occurrences before changing its status.", "View Events", `${base}/events`);
  if (section === "monitors") return context("HTTP monitors", "External availability", "Status is based on consecutive checks. Open a monitor to see which checks confirmed an outage or recovery.", "Open operations center", `${base}/operations`);
  if (section === "agents") return context("Agents", "Infrastructure collection", "Download the approved package, generate a server credential and copy the configuration displayed only once.", "View servers", `${base}/servers`);
  if (section === "systems") return context("Systems", "System Inventory", "Compare logical applications and services. Open an item to review environments, integrations and operational status.", "Register system", `${base}/systems/new`);
  if (section === "systems/new") return context("New system", "System registration", "Describe purpose, responsibility and criticality before creating environments and integrations.", "Back to systems", `${base}/systems`);
  if (section.startsWith("systems/")) return context("System detail", "Selected system", "Review environments, keys, deployment, and operational signals without losing the context of the organization.", "Back to systems", `${base}/systems`);
  if (section === "servers") return context("Servers", "Server Inventory", "Compare sample freshness, CPU and memory before opening the host details.", "Install or configure agent", `${base}/agents`);
  if (section === "servers/new") return context("New Server", "Server registration", "Register host identity and monitoring method. Systems and servers are independent inventories.", "Back to servers", `${base}/servers`);
  if (section.startsWith("servers/")) return context("Server detail", "Selected server", "Check when the server last reported before reviewing resource usage, disks and services.", "Back to servers", `${base}/servers`);
  return context("Operations", "Organization Help", "Use the organization overview to find a signal and inspect its evidence.", "Open Organization View", base);
}

function context(_title: string, helpTitle: string, helpText: string, helpAction: string, helpHref: string): RouteUiContext {
  return { helpTitle, helpText, helpAction, helpHref };
}

export function organizationDestination(pathname: string, query: URLSearchParams, slug: string) {
  const section = pathname.match(/^\/org\/[^/]+\/([^/]+)/)?.[1];
  const allowed: Record<string, string[]> = {
    investigation: ["period", "mode"],
    security: [],
    operations: ["tab", "alert", "result", "from", "to", "severity", "status", "state", "order", "q"],
    events: ["q", "range", "level"], errors: ["q", "status"], monitors: ["state"],
    systems: ["q", "view"], servers: ["q", "view", "order", "collection"], agents: [],
  };
  const base = `/org/${encodeURIComponent(slug)}`;
  if (!section || !Object.hasOwn(allowed, section)) return base;
  const next = new URLSearchParams();
  for (const field of allowed[section]) for (const value of query.getAll(field)) next.append(field, value);
  return base + "/" + section + (next.size ? "?" + next : "");
}
