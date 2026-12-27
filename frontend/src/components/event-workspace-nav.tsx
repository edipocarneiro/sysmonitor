"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function EventWorkspaceNav({ tenantSlug }: { tenantSlug: string }) {
  const pathname = usePathname();
  const items = [
    { href: `/org/${tenantSlug}/events`, label: "Events" },
    { href: `/org/${tenantSlug}/errors`, label: "Issues" },
  ];
  return <nav className="event-workspace-nav" aria-label="Application signals">
    {items.map(item => <Link key={item.href} href={item.href}
      className={pathname === item.href ? "active" : ""}
      aria-current={pathname === item.href ? "page" : undefined}>{item.label}</Link>)}
  </nav>;
}
