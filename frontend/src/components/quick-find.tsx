"use client";

import { Search, X, ArrowRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useShellSession } from "./shell-session-provider";

type Entry = { name: string; href: string; kind: string };
type Row = { id: string; name?: string; title?: string };
const destinations = [
  ["Investigation timeline","investigation"], ["Incidents","operations"], ["Issues","errors"], ["Events","events"],
  ["HTTP monitors","monitors"], ["TCP monitors","operations?tab=tcp"],
  ["Heartbeats","operations?tab=heartbeats"], ["Alerts","operations?tab=alerts"],
  ["Systems","systems"], ["Servers","servers"], ["Agents","agents"]
];
const resources = [["systems","System"],["servers","Server"],["incidents","Incident"]];

export function QuickFind({slug}: {slug?:string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const path = usePathname();
  const { organizations, recent } = useShellSession();
  const [query,setQuery] = useState("");
  const [result,setResult] = useState<{key:string; rows:Entry[]; partial:boolean}>();
  const base = slug ? "/org/" + encodeURIComponent(slug) + "/" : "";
  const search = query.trim().toLocaleLowerCase("en-US");
  const key = base + search;
  function open() {
    setQuery("");
    setResult(undefined);
    dialog.current?.showModal();
    field.current?.focus();
  }
  useEffect(() => {
    function handle(event:KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==="k") {
        event.preventDefault();
        if (!document.querySelector("dialog[open]")) open();
      }
    }
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown",handle);
  }, []);
  useEffect(() => {
    if (!base || !search) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const lists = await Promise.allSettled(resources.map(async ([resource,kind])=>{
        const url = "/api/v1/orgs/" + encodeURIComponent(slug!) + "/" + resource + "?size=5&q=" + encodeURIComponent(search);
        const page = await apiFetch<{content:Row[]}>(url,{signal:controller.signal});
        return page.content.map(row => ({
          kind, name: row.name || row.title || "Untitled",
          href: base + (resource==="incidents" ? "operations?tab=incidents&incident=" : resource + "/") + encodeURIComponent(row.id),
        }));
      }));
      if (!controller.signal.aborted) setResult({key, partial:lists.some(list=>list.status==="rejected"),
        rows:lists.flatMap(list=>list.status==="fulfilled" ? list.value : [])});
    },250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [key,base,search,slug]);
  const local = base ? destinations.map(([name,route])=>({name,href:base+route,kind:"Page"}))
    : organizations.map(org=>({name:org.displayName,href:"/org/"+encodeURIComponent(org.slug),kind:"Organization"}));
  const found = local.filter(row=>row.name.toLocaleLowerCase("en-US").includes(search));
  const rows = !search && base ? [...recent.filter(item=>item.href.startsWith(base)).slice(0,4), ...found]
    : [...(result?.key === key ? result.rows : []), ...found];
  const waiting = base && search && result?.key !== key;
  return <>
    <button className="quick-open workspace-header-icon" title="Quick Search (Ctrl+K)" aria-label="Quick search" aria-keyshortcuts="Control+k Meta+k" onClick={open}><Search/><span>Search</span><kbd>Ctrl K</kbd></button>
    <dialog key={path} className="quick-find" ref={dialog} aria-label="Quick search" onClose={()=>setQuery("")}
      onKeyDown={e=>{
        const targets = Array.from(dialog.current?.querySelectorAll<HTMLElement>("input,a") ?? []);
        if (e.key==="Enter" && e.target===field.current && !waiting) { e.preventDefault(); targets[1]?.click(); }
        if (e.key==="ArrowDown" || e.key==="ArrowUp") {
          e.preventDefault();
          const i=targets.indexOf(e.target as HTMLElement);
          targets[(i+(e.key==="ArrowDown"?1:-1)+targets.length)%targets.length]?.focus();
        }
      }}>
      <div className="quick-find-field"><Search/><input ref={field} aria-label="Search Resources" placeholder={base ? "Systems, servers, incidents or pages" : "Search organizations"} value={query} maxLength={160} onChange={e=>setQuery(e.target.value)}/>
        <button className="icon-button" aria-label="Close Search" onClick={()=>dialog.current?.close()}><X/></button>
      </div>
      <div role="status">{waiting ? "Searching…" : result?.key === key && result.partial ? "Some sources are unavailable." : !rows.length ? "No results." : ""}</div>
      {rows.map(row=><Link key={row.href} href={row.href} prefetch={false} onClick={()=>dialog.current?.close()}><span>{row.name}</span><small>{row.kind}</small><ArrowRight/></Link>)}
    </dialog>
  </>;
}
