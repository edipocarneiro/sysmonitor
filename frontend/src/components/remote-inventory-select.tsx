"use client";

import { Search } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Page } from "@/lib/inventory";

type InventoryOption = { id: string; name: string };

export function RemoteInventorySelect<T extends InventoryOption>({ slug, resource, label, value, name, initialOptions = [], required = false, allLabel, onSelect }: {
  slug: string;
  resource: "systems" | "servers";
  label: string;
  value: string;
  name?: string;
  initialOptions?: T[];
  required?: boolean;
  allLabel?: string;
  onSelect: (id: string, item?: T) => void;
}) {
  const id = useId();
  const [queryDraft, setQueryDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [options, setOptions] = useState<T[]>(initialOptions);
  const [selected, setSelected] = useState<T | undefined>(() => initialOptions.find(item => item.id === value));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch<Page<T>>(`/api/v1/orgs/${slug}/${resource}?size=20&page=${page}&q=${encodeURIComponent(query)}`)
      .then(result => { if (active) { const available = resource === "servers" ? result.content.filter(item => (item as T & { status?: string }).status === "ACTIVE") : result.content; setOptions(available); setTotalPages(result.totalPages); setError(""); } })
      .catch(() => { if (active) { setOptions([]); setError("Não foi possível consultar o inventário."); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, query, resource, slug]);

  useEffect(() => {
    if (!value || !/^[a-z0-9-]+$/i.test(value) || selected?.id === value || options.some(item => item.id === value)) return;
    let active = true;
    apiFetch<T>(`/api/v1/orgs/${slug}/${resource}/${value}`)
      .then(item => { if (active) setSelected(item); })
      .catch(() => { /* the page-level selection remains authoritative */ });
    return () => { active = false; };
  }, [options, resource, selected?.id, slug, value]);

  const visibleOptions = useMemo(() => selected && !options.some(item => item.id === selected.id) ? [selected, ...options] : options, [options, selected]);
  function search() {
    const next = queryDraft.trim();
    if (next === query && page === 0) return;
    setLoading(true); setPage(0); setQuery(next);
  }
  function choose(next: string) {
    const item = visibleOptions.find(option => option.id === next);
    setSelected(item); onSelect(next, item);
  }

  return <div className="remote-inventory-select">
    <span className="remote-inventory-label">{label}</span>
    {(totalPages > 1 || query || queryDraft || error) && <div className="remote-inventory-search"><label htmlFor={`${id}-search`}><span className="visually-hidden">Buscar {label.toLocaleLowerCase("pt-BR")}</span><Search/><input id={`${id}-search`} type="search" value={queryDraft} maxLength={160} placeholder={`Buscar ${label.toLocaleLowerCase("pt-BR")}`} onChange={event => setQueryDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); search(); } }} /></label><button type="button" onClick={search}>Buscar</button></div>}
    <label htmlFor={`${id}-select`} className="visually-hidden">Selecionar {label.toLocaleLowerCase("pt-BR")}</label>
    <select id={`${id}-select`} name={name} value={value} required={required} disabled={loading && visibleOptions.length === 0} onChange={event => choose(event.target.value)}>
      <option value="">{loading ? "Carregando…" : allLabel ?? "Selecione"}</option>
      {visibleOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    {(error || query || totalPages > 1) && <div className="remote-inventory-meta"><span>{error || (query ? `Resultados para “${query}”` : "")}</span>{totalPages > 1 && <nav aria-label={`Paginação de ${label.toLocaleLowerCase("pt-BR")}`}><button type="button" disabled={page === 0} onClick={() => { setLoading(true); setPage(current => current - 1); }}>Anterior</button><span>{page + 1}/{totalPages}</span><button type="button" disabled={page + 1 >= totalPages} onClick={() => { setLoading(true); setPage(current => current + 1); }}>Próxima</button></nav>}</div>}
  </div>;
}
