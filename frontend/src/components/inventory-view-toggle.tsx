"use client";

import { Grid2X2, List } from "lucide-react";

export type InventoryView = "grid" | "list";

export function InventoryViewToggle({ value, onChange }: {
  value: InventoryView;
  onChange: (value: InventoryView) => void;
}) {
  return <div className="inventory-view-toggle" role="group" aria-label="View Mode">
    <button type="button" aria-label="Grid view" aria-pressed={value === "grid"} onClick={() => onChange("grid")}><Grid2X2 /></button>
    <button type="button" aria-label="List View" aria-pressed={value === "list"} onClick={() => onChange("list")}><List /></button>
  </div>;
}
