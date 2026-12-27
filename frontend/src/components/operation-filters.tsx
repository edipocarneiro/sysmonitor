"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { RemoteInventorySelect } from "./remote-inventory-select";

const fields = ["q", "status", "severity", "systemId", "order", "state", "page"];
export const batch = 25;

export function readQueue(tab:string, params: URLSearchParams) {
  const page = Number(params.get("page"));
  const query = new URLSearchParams({size:String(batch),page:String(Number.isInteger(page) && page > 0 && page < 10000000 ? page : 0)});
  if (tab === "incidents") {
    query.set("active","true");
    query.set("order",params.get("order") || "PRIORITY");
    for (const key of ["q","status","severity","systemId"]) {
      const value = params.get(key);
      if (key==="systemId" && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value ?? "")) continue;
      if (value) query.set(key,value);
    }
  } else if (params.get("state")) query.set("state",params.get("state")!);
  return query;
}

export function clearQueue(next: URLSearchParams) {
  fields.forEach(key=>next.delete(key));
}
function useMove() {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  return (changes:Record<string,string>,reset=false) => {
    const next = new URLSearchParams(params);
    for (const field of ["incident","tcp","heartbeat","page"]) next.delete(field);
    if (reset) clearQueue(next);
    for (const [field,value] of Object.entries(changes)) if (value) next.set(field,value);
    router.push(path+"?"+next,{scroll:false});
  };
}

export function QueueFilters({slug,tab,query}:{slug:string;tab:string;query:URLSearchParams}) {
  const move = useMove();
  const [system,setSystem] = useState(query.get("systemId") ?? "");
  if (tab!=="incidents") return <label className="queue-state">Estado
    <select value={query.get("state") || ""} onChange={e=>move({state:e.target.value},true)}>
      <option value="">Todos os estados</option>
      {tab==="tcp" ? <><option value="DOWN">Indisponível</option><option value="DEGRADED">Em confirmação</option><option value="UP">Disponível</option></>
        : <><option value="MISSING">Ausente</option><option value="LATE">Atrasado</option><option value="OK">Em dia</option></>}
      <option value="UNKNOWN">Sem leitura</option>
    </select>
  </label>;
  return <form className="queue-filters" aria-label="Filtros de incidentes" onSubmit={event=>{
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    move({q:String(data.get("q")).trim(),severity:String(data.get("severity")),status:String(data.get("status")),order:String(data.get("order")),systemId:system},true);
  }}>
    <label>Buscar incidente<input type="search" name="q" defaultValue={query.get("q") || ""} maxLength={160} placeholder="Título"/></label>
    <label>Severidade<select name="severity" defaultValue={query.get("severity") || ""}>
      <option value="">Todas</option><option value="CRITICAL">Crítico</option><option value="ERROR">Erro</option><option value="WARNING">Atenção</option>
    </select></label>
    <label>Situação<select name="status" defaultValue={query.get("status") || ""}>
      <option value="">Todos os ativos</option><option value="OPEN">Aberto</option><option value="ACKNOWLEDGED">Reconhecido</option>
    </select></label>
    <RemoteInventorySelect slug={slug} resource="systems" label="Sistema" allLabel="Todos" value={system} onSelect={setSystem}/>
    <label>Ordenar por<select name="order" defaultValue={query.get("order") || "PRIORITY"}>
      <option value="PRIORITY">Criticidade</option><option value="NEWEST">Mais recentes</option><option value="OLDEST">Mais antigos</option>
    </select></label>
    <div><button className="primary-button">Filtrar</button><button type="reset" className="text-action" onClick={()=>{setSystem("");move({},true);}}>Limpar</button></div>
  </form>;
}

export function QueuePages({total,page}:{total?:number;page:number}) {
  const move=useMove();
  if (total==null || (total<=batch && !page)) return null;
  function go(value:number) {
    move({page:value ? String(value) : ""});
    document.querySelector<HTMLElement>(".operations-list")?.scrollIntoView({block:"start"});
  }
  return <nav className="pagination" aria-label="Paginação da fila">
    <button className="secondary-button" disabled={!page} onClick={()=>go(Math.min(page-1,Math.max(0,Math.ceil(total/batch)-1)))}>Anterior</button>
    <span>{page*batch>=total ? "Página vazia" : (page*batch+1)+"–"+Math.min(total,(page+1)*batch)} de {total}</span>
    <button className="secondary-button" disabled={(page+1)*batch>=total} onClick={()=>go(page+1)}>Próxima</button>
  </nav>;
}
