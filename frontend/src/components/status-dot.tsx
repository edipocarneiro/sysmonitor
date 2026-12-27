type Status = "healthy" | "warning" | "critical";

const statusClass: Record<Status, string> = {
  healthy: "bg-green-500",
  warning: "bg-amber-500",
  critical: "bg-red-500",
};

export function StatusDot({ status }: { status: Status }) {
  return <span className={`inline-block h-2 w-2 rounded-full ${statusClass[status]}`} />;
}
