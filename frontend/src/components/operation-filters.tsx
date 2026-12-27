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
  if (tab!=="incidents") return <label className="queue-state">Status
    <select value={query.get("state") || ""} onChange={e=>move({state:e.target.value},true)}>
      <option value="">All states</option>
      {tab==="tcp" ? <><option value="DOWN">Unavailable</option><option value="DEGRADED">Pending confirmation</option><option value="UP">Available</option></>
        : <><option value="MISSING">Ausente</option><option value="LATE">Late</option><option value="OK">On time</option></>}
      <option value="UNKNOWN">No reading</option>
    </select>
  </label>;
  return <form className="queue-filters" aria-label="Incident filters" onSubmit={event=>{
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    move({q:String(data.get("q")).trim(),severity:String(data.get("severity")),status:String(data.get("status")),order:String(data.get("order")),systemId:system},true);
  }}>
    <label>Search incident<input type="search" name="q" defaultValue={query.get("q") || ""} maxLength={160} placeholder="Title"/></label>
    <label>Severity<select name="severity" defaultValue={query.get("severity") || ""}>
      <option value="">All</option><option value="CRITICAL">Critical</option><option value="ERROR">Error</option><option value="WARNING">Warning</option>
    </select></label>
    <label>Status<select name="status" defaultValue={query.get("status") || ""}>
      <option value="">All active</option><option value="OPEN">Open</option><option value="ACKNOWLEDGED">Acknowledged</option>
    </select></label>
    <RemoteInventorySelect slug={slug} resource="systems" label="System" allLabel="All" value={system} onSelect={setSystem}/>
    <label>Sort By<select name="order" defaultValue={query.get("order") || "PRIORITY"}>
      <option value="PRIORITY">Criticality</option><option value="NEWEST">Latest</option><option value="OLDEST">Oldest</option>
    </select></label>
    <div><button className="primary-button">Filter</button><button type="reset" className="text-action" onClick={()=>{setSystem("");move({},true);}}>Clear</button></div>
  </form>;
}

export function QueuePages({total,page}:{total?:number;page:number}) {
  const move=useMove();
  if (total==null || (total<=batch && !page)) return null;
  function go(value:number) {
    move({page:value ? String(value) : ""});
    document.querySelector<HTMLElement>(".operations-list")?.scrollIntoView({block:"start"});
  }
  return <nav className="pagination" aria-label="Queue pagination">
    <button className="secondary-button" disabled={!page} onClick={()=>go(Math.min(page-1,Math.max(0,Math.ceil(total/batch)-1)))}>Prev</button>
    <span>{page*batch>=total ? "Empty Page" : (page*batch+1)+"–"+Math.min(total,(page+1)*batch)} of {total}</span>
    <button className="secondary-button" disabled={(page+1)*batch>=total} onClick={()=>go(page+1)}>Next</button>
  </nav>;
}
