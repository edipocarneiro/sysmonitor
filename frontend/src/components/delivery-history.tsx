import { BellRing, Check, ChevronDown, CircleAlert, Clock3, Mail, Send } from "lucide-react";
import Link from "next/link";
import { FormEvent } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useOperationalRead } from "@/lib/use-operational-read";
import { formatCount } from "@/lib/format";
import type { AlertChannel, Notification } from "@/lib/operations";

const providers = { TELEGRAM: "Telegram", EMAIL: "E-mail", WEBHOOK: "Webhook", CALLMEBOT: "WhatsApp · CallMeBot" };
const statuses = { DELIVERED: "Entregue", DEAD_LETTER: "Falhou", PENDING: "Na fila", RETRY: "Aguardando nova tentativa", SUPPRESSED: "Envio suprimido" };
const kinds = { TRIGGER: "Alerta", RECOVERY: "Recuperação", TEST: "Teste" };
const day = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" });
const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

function eventText(item: Notification) {
  let title = item.title.replace(/^\[Monitor\]\s*/i, "");
  if (item.kind === "RECOVERY" && /^Resolvido:\s*/i.test(title)) return { title: title.replace(/^Resolvido:\s*/i, ""), detail: "Encerrado por um operador", manual: true };
  if (item.kind === "RECOVERY") title = title.replace(/^Recuperado:\s*/i, "");
  if (item.kind !== "TEST" && /^Heartbeat ausente:\s*\S/i.test(title)) {
    return { title: title.replace(/^Heartbeat ausente:\s*/i, ""), detail: item.kind === "RECOVERY" ? "Sinal de heartbeat restabelecido" : "Sinal de heartbeat ausente" };
  }
  return { title, detail: "" };
}

function dayBoundary(value: string, nextDay = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00");
  if (!Number.isFinite(date.getTime())) return null;
  if (nextDay) date.setDate(date.getDate() + 1);
  return date.toISOString();
}

export function DeliveryHistory({ slug, channels, revision }: { slug: string; channels: AlertChannel[]; revision: number }) {
  const query = useSearchParams(), pathname = usePathname();
  const filter = query.get("result") ?? "ALL", destination = query.get("destination") ?? "";
  const from = query.get("from") ?? "", to = query.get("to") ?? "";
  const page = Math.max(0, Math.min(10000000, Math.trunc(Number(query.get("deliveryPage"))) || 0));
  const params = new URLSearchParams({ size: "50" });
  if (page) params.set("page", String(page));
  if (Object.hasOwn(statuses, filter)) params.set("status", filter);
  if (destination) params.set("destination", destination);
  const start = dayBoundary(from), end = dayBoundary(to, true);
  if (start) params.set("from", start);
  if (end) params.set("to", end);
  const read = useOperationalRead<{ content: Notification[]; totalElements: number; totalPages: number }>(`/api/v1/orgs/${slug}/alerts/notifications?${params}`, revision);
  const visible = read.data?.content ?? [];
  function update(values: Record<string, string>, nextPage = 0) {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(values)) {
      if (value && value !== "ALL") next.set(key, value); else next.delete(key);
    }
    if (nextPage) next.set("deliveryPage", String(nextPage)); else next.delete("deliveryPage");
    window.history.replaceState(null, "", `${pathname}?${next}`);
  }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    update({ destination: String(data.get("destination") ?? "").trim(), from: String(data.get("from") ?? ""), to: String(data.get("to") ?? "") });
  }
  const groups = new Map<string, Notification[]>();
  for (const item of visible) {
    const date = day.format(new Date(item.createdAt));
    const rows = groups.get(date);
    if (rows) rows.push(item); else groups.set(date, [item]);
  }
  return <section className="dispatch-history" aria-labelledby="dispatch-title">
    <header className="dispatch-heading"><div><h3 id="dispatch-title">Histórico de entregas</h3>
      <p aria-live="polite">{read.data ? formatCount(read.data.totalElements, "notificação", "notificações") : read.loading ? "Consultando histórico…" : "Consulta indisponível"}</p></div>
      <label>Resultado do envio<select value={filter} onChange={event => update({ result: event.target.value })}>
        <option value="ALL">Todos os resultados</option>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </header>
    <details className="dispatch-filters" open={destination || from || to ? true : undefined}><summary>Destino e período</summary>
      <form key={[destination,from,to].join("|")} onSubmit={apply}><label>Nome do canal<input name="destination" list="delivery-destinations" maxLength={160} defaultValue={destination}/></label>
        <datalist id="delivery-destinations">{channels.map(channel => <option key={channel.id} value={channel.name}/>)}</datalist>
        <label>De<input name="from" type="date" defaultValue={from}/></label><label>Até<input name="to" type="date" defaultValue={to}/></label>
        <button className="secondary-button">Aplicar filtros</button></form></details>
    {read.error && <div className="read-state" role="alert"><strong>Histórico de entregas indisponível</strong><span>{read.error}</span><button className="secondary-button" onClick={read.retry}>Tentar novamente</button></div>}
    {read.data && !visible.length && <div className="dispatch-empty"><Mail/><strong>{filter !== "ALL" || from || to || destination ? "Nenhuma entrega com esse resultado" : "Nenhuma notificação registrada"}</strong>
      <button type="button" className="text-action" onClick={() => update({ result: "", from: "", to: "", destination: "" })}>Ver todos os resultados</button></div>}
    {visible.length > 0 && <div className="dispatch-columns" aria-hidden="true"><span>Hora</span><span>Ocorrência</span><span>Destino</span><span>Envio</span></div>}
    {Array.from(groups, ([date, rows]) => <section className="dispatch-day" key={date} aria-label={date}>
      <h4>{date}</h4><ul>{rows.map(item => <Delivery key={item.id} item={item} slug={slug}/>)}</ul>
    </section>)}
    {read.data && (page > 0 || read.data.totalPages > 1) && <nav className="pagination" aria-label="Páginas de entregas">
      <button className="secondary-button" disabled={!page} onClick={() => update({}, page - 1)}>Anterior</button>
      <span>Página {page + 1} de {Math.max(1, read.data.totalPages)}</span>
      <button className="secondary-button" disabled={page + 1 >= read.data.totalPages} onClick={() => update({}, page + 1)}>Próxima</button>
    </nav>}
  </section>;
}

function Delivery({ item, slug }: { item: Notification; slug: string }) {
  const { title, detail, manual } = eventText(item);
  const StatusIcon = item.status === "DELIVERED" ? Check : item.status === "DEAD_LETTER" ? CircleAlert : Clock3;
  return <li><details className="dispatch-item"><summary>
    <time dateTime={item.createdAt} aria-label={`Criada às ${time.format(new Date(item.createdAt))}`}>{time.format(new Date(item.createdAt))}</time>
    <span className="dispatch-event"><span className={`dispatch-kind ${item.kind.toLowerCase()}`}>{manual ? "Encerramento manual" : kinds[item.kind]}</span>
      <strong>{title}</strong>{detail && <small>{detail}</small>}{item.resourceName && <small>{item.resourceName}</small>}</span>
    <span className="dispatch-destination"><span><Send/>{providers[item.deliveryProvider]}</span><strong>{item.channelName || "Canal sem nome"}</strong></span>
    <span className={`dispatch-result ${item.status.toLowerCase()}`}><StatusIcon/>{statuses[item.status]}</span><ChevronDown className="dispatch-chevron"/>
  </summary><div className="dispatch-details">
    <div><BellRing/><span><b>Mensagem registrada</b>{item.title}</span></div>
    <dl><div><dt>Tentativas de envio</dt><dd>{item.attempts}</dd></div>
      {item.deliveredAt && <div><dt>Entregue em</dt><dd>{new Date(item.deliveredAt).toLocaleString("pt-BR")}</dd></div>}
      {item.lastError && <div><dt>Último erro de envio</dt><dd>{item.lastError}</dd></div>}
    </dl>
    {item.incidentId && <Link href={`/org/${encodeURIComponent(slug)}/operations?tab=incidents&incident=${encodeURIComponent(item.incidentId)}`}>Ver incidente</Link>}
  </div></details></li>;
}
