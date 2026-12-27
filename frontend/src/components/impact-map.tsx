"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Boxes,
  Check,
  CircleHelp,
  Database,
  Globe2,
  HeartPulse,
  Network,
  Server,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  clock,
  edges,
  investigationHref,
  kinds,
  moment,
  signal,
  value,
  type Investigation,
  type Row,
  type Tone,
} from "@/lib/investigation";

type Node = { key: string; label: string; hint: string; icon: typeof Server; href?: string; row?: Row };
type Layout = { x: number; y: number };
type Props = {
  data: Investigation;
  slug: string;
  rows: Row[];
  selected: Row;
  slot: number;
  compare: boolean;
  onSelect: (id: string) => void;
};

export const sourceIcons = {
  HTTP: Globe2,
  TCP: Network,
  SERVER: Server,
  EVENT: Activity,
  HEARTBEAT: HeartPulse,
};
const marks = { ok: Check, slow: TriangleAlert, fail: X, unknown: CircleHelp };

function topology({ data, selected, rows, slug, slot }: Props) {
  const item = selected.source;
  const base = "/org/" + encodeURIComponent(slug);
  const links = edges(data, item);
  const systems: Node[] = [];
  const probes: Node[] = [];
  const node = (row: Row): Node => ({
    row,
    key: row.source.id,
    icon: sourceIcons[row.source.kind],
    label: row.source.kind === "EVENT" ? "Eventos" : row.source.name,
    hint: kinds[row.source.kind],
  });
  let center: Node;
  let hidden = 0;
  if (item.kind === "SERVER") {
    center = node(selected);
    for (const link of links) {
      probes.push({
        key: link.environmentId,
        label: link.system,
        hint: link.environment,
        icon: Boxes,
        href: investigationHref(slug, {
          systemId: link.systemId,
          focus: link.environmentId,
          mode: "map",
          end: data.window.to,
          slot,
          period: periodFor(data),
        }),
      });
    }
  } else {
    center = {
      key: "environment",
      label: item.environment || "Ambiente",
      icon: Database,
      hint: "Ambiente",
      href: base + "/systems/" + item.systemId,
    };
    systems.push({
      key: "system",
      label: item.system || "Sistema",
      hint: "Sistema",
      icon: Boxes,
      href: base + "/systems/" + item.systemId,
    });
    for (const link of links) {
      const server = rows.find((row) => row.source.kind === "SERVER" && row.source.id === link.serverId);
      systems.push(
        server
          ? node(server)
          : {
              key: link.serverId,
              label: link.server,
              hint: "Servidor",
              icon: Server,
              href: base + "/servers/" + link.serverId,
            },
      );
    }
    const peers = rows.filter((r) => r.source.environmentId === item.environmentId);
    const shown = peers.slice(0, 4);
    if (!shown.includes(selected)) shown[shown.length - 1] = selected;
    probes.push(...shown.map(node));
    hidden += peers.length - shown.length;
  }
  hidden += Math.max(0, systems.length - 4) + Math.max(0, probes.length - 4);
  return { center, left: systems.slice(0, 4), right: probes.slice(0, 4), hidden };
}

export function periodFor(data: Investigation) {
  return (
    ({ "900": "15m", "3600": "1h", "21600": "6h", "86400": "24h", "604800": "7d" } as Record<string, string>)[
      String(data.window.slots * data.window.stepSeconds)
    ] || "1h"
  );
}

export function ImpactMap(props: Props) {
  const { selected, slot, compare, onSelect, data } = props;
  const { center, left, right, hidden } = topology(props);
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  const narrow = width < 505;
  const rowHeight = narrow ? 135 : 128;
  const extent = Math.max(2, left.length, right.length);
  const height = narrow
    ? Math.max(330, (Math.ceil(left.length / 2) + Math.ceil(right.length / 2) + 1) * rowHeight)
    : Math.max(365, extent * rowHeight + 24);
  const middle = { x: left.length || !right.length ? width * 0.5 : width * 0.24, y: height * 0.5 - 15 };
  if (narrow && (left.length || right.length)) {
    middle.x = width / 2;
    middle.y = left.length ? Math.ceil(left.length / 2) * rowHeight + 38 : 46;
  }
  const place = (items: Node[], side: "left" | "right") =>
    items.map((node, i) => {
      const xy = narrow
        ? {
            x: width * (items.length % 2 === 1 && i === items.length - 1 ? 0.5 : i % 2 ? 0.76 : 0.24),
            y:
              side === "left"
                ? 38 + Math.floor(i / 2) * rowHeight
                : middle.y + rowHeight + Math.floor(i / 2) * rowHeight,
          }
        : { x: width * (side === "left" ? 0.165 : 0.835), y: (height * (i + 0.5)) / items.length - 16 };
      return { node, xy };
    });
  const others = [...place(left, "left"), ...place(right, "right")];
  const tone = (node: Node): Tone => signal(node.row?.slots[slot]);
  const route = ({ x, y }: Layout) => {
    if (narrow) {
      const dir = y > middle.y ? 1 : -1;
      const rail = x < middle.x ? 5 : width - 5;
      if (Math.abs(y - middle.y) > rowHeight + 10)
        return "M" + middle.x + " " + middle.y + " H" + rail + " V" + y + " H" + x;
      const by = dir === 1 ? y - 37 : middle.y - 37;
      return "M" + middle.x + " " + middle.y + " V" + by + " H" + x + " V" + y;
    }
    const bend = (middle.x + x) / 2;
    return (
      "M" +
      middle.x +
      " " +
      middle.y +
      " C" +
      bend +
      " " +
      middle.y +
      " " +
      bend +
      " " +
      y +
      " " +
      x +
      " " +
      y
    );
  };
  const station = (node: Node, { x, y }: Layout) => {
    const point = node.row?.slots[slot],
      Icon = node.icon,
      Mark = marks[tone(node)];
    const highlighted = node.row === selected;
    const content = (
      <>
        <span className="core">
          <Icon />
          {node.row && (
            <span className="pin">
              <Mark />
            </span>
          )}
        </span>
        <span className="nid">
          <strong>{node.label}</strong>
          <span className="nm">
            {node.hint}
            {node.row && " · " + value(point)}
          </span>
          {compare && node.row && <span className="baseline">Antes {value(node.row.slots[0])}</span>}
        </span>
      </>
    );
    const common = {
      className: "station",
      style: { left: x, top: y },
      "data-health": node.row ? tone(node) : "link",
      title: node.label + " · " + node.hint,
      "aria-label": node.label + " · " + node.hint + (node.row ? " · " + value(point) : ""),
    };
    return node.href ? (
      <Link key={node.key} {...common} href={node.href}>
        {content}
      </Link>
    ) : (
      <button
        key={node.key}
        {...common}
        type="button"
        aria-pressed={highlighted}
        onClick={() => onSelect(node.key)}
      >
        {content}
      </button>
    );
  };
  return (
    <>
      <div
        className="map"
        ref={frame}
        data-narrow={narrow}
        style={{ height }}
        aria-label="Mapa de vínculos cadastrados"
      >
        <svg className="wires" aria-hidden="true">
          {others.map(({ node, xy }) => (
            <g data-health={node.row ? tone(node) : "link"} key={node.key}>
              {node.row === selected && <path className="guide" d={route(xy)} />}
              <path className="wire" d={route(xy)} />
            </g>
          ))}
        </svg>
        {width > 0 && (
          <>
            {station(center, middle)}
            {others.map(({ node, xy }) => station(node, xy))}
          </>
        )}
      </div>
      <div className="legend">
        <span>
          Vínculos do inventário atual{" "}
          {selected.source.kind === "SERVER" && !edges(data, selected.source).length
            ? data.moreDeployments
              ? "· Sem vínculo nesta seleção"
              : "· Sem implantação vinculada"
            : ""}
        </span>
        {(hidden > 0 || data.moreDeployments || data.hasNext || data.page > 0) && (
          <span>
            Mapa parcial ·{" "}
            {[
              hidden > 0 && (hidden === 1 ? "1 item oculto" : hidden + " itens ocultos"),
              data.moreDeployments && "há vínculos fora do mapa",
              (data.hasNext || data.page > 0) && "há fontes em outras páginas",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        <span className="at mono">{clock(moment(data, slot), true)}</span>
      </div>
    </>
  );
}
