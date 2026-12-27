import { Workflow } from "lucide-react";
import Link from "next/link";
import { investigationHref, nearEvent, type Scope } from "@/lib/investigation";

export function InvestigateLink({
  slug,
  at,
  focus,
  systemId,
  serverId,
  text = "View impact",
}: Scope & { slug: string; at?: string; text?: string }) {
  const window = at ? nearEvent(at) : serverId ? { period: "24h" } : {};
  return (
    <Link
      className="investigate-link"
      href={investigationHref(slug, {
        systemId,
        serverId,
        focus,
        mode: "map",
        ...window,
      })}
    >
      <Workflow aria-hidden="true" />
      {text}
    </Link>
  );
}
