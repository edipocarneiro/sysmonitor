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
  ["Investigação temporal","investigation"], ["Incidentes","operations"], ["Erros agrupados","errors"], ["Eventos","events"],
  ["Monitores HTTP","monitors"], ["Monitores TCP","operations?tab=tcp"],
  ["Heartbeats","operations?tab=heartbeats"], ["Alertas","operations?tab=alerts"],
  ["Sistemas","systems"], ["Servidores","servers"], ["Agentes","agents"]
];
const resources = [["systems","Sistema"],["servers","Servidor"],["incidents","Incidente"]];

export function QuickFind({slug}: {slug?:string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const path = usePathname();
  const { organizations, recent } = useShellSession();
  const [query,setQuery] = useState("");
  const [result,setResult] = useState<{key:string; rows:Entry[]; partial:boolean}>();
  const base = slug ? "/org/" + encodeURIComponent(slug) + "/" : "";
  const search = query.trim().toLocaleLowerCase("pt-BR");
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
          kind, name: row.name || row.title || "Sem título",
          href: base + (resource==="incidents" ? "operations?tab=incidents&incident=" : resource + "/") + encodeURIComponent(row.id),
        }));
      }));
      if (!controller.signal.aborted) setResult({key, partial:lists.some(list=>list.status==="rejected"),
        rows:lists.flatMap(list=>list.status==="fulfilled" ? list.value : [])});
    },250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [key,base,search,slug]);
  const local = base ? destinations.map(([name,route])=>({name,href:base+route,kind:"Página"}))
    : organizations.map(org=>({name:org.displayName,href:"/org/"+encodeURIComponent(org.slug),kind:"Organização"}));
  const found = local.filter(row=>row.name.toLocaleLowerCase("pt-BR").includes(search));
  const rows = !search && base ? [...recent.filter(item=>item.href.startsWith(base)).slice(0,4), ...found]
    : [...(result?.key === key ? result.rows : []), ...found];
  const waiting = base && search && result?.key !== key;
  return <>
    <button className="quick-open workspace-header-icon" title="Busca rápida (Ctrl+K)" aria-label="Busca rápida" aria-keyshortcuts="Control+k Meta+k" onClick={open}><Search/><span>Buscar</span><kbd>Ctrl K</kbd></button>
    <dialog key={path} className="quick-find" ref={dialog} aria-label="Busca rápida" onClose={()=>setQuery("")}
      onKeyDown={e=>{
        const targets = Array.from(dialog.current?.querySelectorAll<HTMLElement>("input,a") ?? []);
        if (e.key==="Enter" && e.target===field.current && !waiting) { e.preventDefault(); targets[1]?.click(); }
        if (e.key==="ArrowDown" || e.key==="ArrowUp") {
          e.preventDefault();
          const i=targets.indexOf(e.target as HTMLElement);
          targets[(i+(e.key==="ArrowDown"?1:-1)+targets.length)%targets.length]?.focus();
        }
      }}>
      <div className="quick-find-field"><Search/><input ref={field} aria-label="Pesquisar recursos" placeholder={base ? "Sistemas, servidores, incidentes ou páginas" : "Buscar organização"} value={query} maxLength={160} onChange={e=>setQuery(e.target.value)}/>
        <button className="icon-button" aria-label="Fechar busca" onClick={()=>dialog.current?.close()}><X/></button>
      </div>
      <div role="status">{waiting ? "Buscando…" : result?.key === key && result.partial ? "Algumas fontes estão indisponíveis." : !rows.length ? "Nenhum resultado." : ""}</div>
      {rows.map(row=><Link key={row.href} href={row.href} prefetch={false} onClick={()=>dialog.current?.close()}><span>{row.name}</span><small>{row.kind}</small><ArrowRight/></Link>)}
    </dialog>
  </>;
}
