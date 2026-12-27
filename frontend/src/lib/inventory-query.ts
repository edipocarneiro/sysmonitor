"use client";

import { usePathname, useSearchParams } from "next/navigation";
type InventoryQuery = { collection: string; order: string; page: number; search: string; view: "list" | "grid" };

function read(query: Pick<URLSearchParams, "get">): InventoryQuery {
  const value = Number(query.get("page") ?? 0);
  const collection = query.get("collection") || "";
  const order = query.get("order") || "";
  return { collection: ["CURRENT","STALE","MISSING","MANUAL","DISABLED"].includes(collection) ? collection : "",
    order: ["CPU","MEMORY","DISK"].includes(order) ? order : "", search: (query.get("q") ?? "").slice(0, 160), page: Number.isSafeInteger(value) && value > 0 && value <= 2147483647 ? value : 0, view: query.get("view") === "list" ? "list" : "grid" };
}
function encode(value: InventoryQuery) {
  const query = new URLSearchParams();
  if (value.order) query.set("order",value.order);
  if (value.collection) query.set("collection",value.collection);
  if (value.search) query.set("q", value.search);
  if (value.page) query.set("page", String(value.page));
  if (value.view === "list") query.set("view", "list");
  return query.size ? "?" + query : "";
}
export function inventorySuffix(query: Pick<URLSearchParams, "get">) { return encode(read(query)); }
export function useInventoryQuery() {
  const state = read(useSearchParams());
  const path = usePathname();
  return { ...state, suffix: encode(state), update: (changes: Partial<InventoryQuery>) => window.history.replaceState(null, "", path + encode({ ...read(new URLSearchParams(window.location.search)), ...changes })) };
}
