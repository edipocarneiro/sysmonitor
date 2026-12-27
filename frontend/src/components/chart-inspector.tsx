"use client";

import { PointerEvent, ReactNode, useId, useMemo, useState } from "react";

export type ChartRow = { timestamp: string; values: string[]; samples: number };
type Plot = { position: number; selectPoint: (event: PointerEvent<SVGSVGElement>) => void };
const time = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function ChartInspector({ from, to, seconds, rows, columns, sampleLabel, children }: {
  from: string; to: string; seconds: number; rows: ChartRow[]; columns: string[]; sampleLabel?: string;
  children: (plot: Plot) => ReactNode;
}) {
  const id = useId(), [selection, setSelection] = useState<number | null>(null), [table, setTable] = useState(false);
  const start = Date.parse(from), end = Date.parse(to), step = seconds * 1000;
  const buckets = useMemo(() => {
    const first = Math.floor(start / step) * step, last = Math.floor(end / step) * step;
    const byBucket = new Map(rows.map(row => [Math.floor(Date.parse(row.timestamp) / step) * step, row]));
    return Array.from({ length: Math.max(1, Math.round((last - first) / step) + 1) }, (_, index) => {
      const at = first + index * step;
      return { at, row: byBucket.get(at) };
    });
  }, [start, end, step, rows]);
  const index = Math.min(selection ?? Math.max(0, buckets.findLastIndex(bucket => Boolean(bucket.row?.samples))), buckets.length - 1);
  const bucket = buckets[index];
  const position = Math.min(1, Math.max(0, (bucket.at - start) / Math.max(1, end - start)));
  function selectPoint(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const at = start + (event.clientX - box.left) / box.width * (end - start);
    setSelection(Math.min(buckets.length - 1, Math.max(0, Math.floor((at - buckets[0].at) / step))));
  }
  const interval = seconds % 3600 === 0 ? `${seconds / 3600} h` : `${seconds / 60} min`;
  const timestamp = time.format(bucket.at);
  return <div className="chart-inspector">
    {children({ position, selectPoint })}
    <div className="chart-cursor"><label htmlFor={id}>Intervalo de {interval}</label><span>{timestamp}</span>
      <input id={id} type="range" min={0} max={buckets.length - 1} value={index} onChange={event => setSelection(Number(event.target.value))} aria-valuetext={timestamp}/>
      <dl aria-live="polite">{columns.map((label,i) => <div key={label}><dt>{label}</dt><dd>{bucket.row?.values[i] ?? "—"}</dd></div>)}
        {sampleLabel && <div><dt>{sampleLabel}</dt><dd>{bucket.row?.samples ?? 0}</dd></div>}</dl>
    </div>
    <details onToggle={event => setTable(event.currentTarget.open)}><summary>Ver tabela por horário</summary>
      {table && <div className="chart-table" role="region" aria-labelledby={`${id}-table-caption`} tabIndex={0}><table><caption id={`${id}-table-caption`} className="visually-hidden">Leituras por intervalo de {interval}</caption>
        <thead><tr>{["Início do intervalo", ...columns, ...(sampleLabel ? [sampleLabel] : [])].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{buckets.map(({ at, row }) => <tr key={at}><th scope="row">{time.format(at)}</th>{columns.map((label,i) => <td key={label}>{row?.values[i] ?? "—"}</td>)}{sampleLabel && <td>{row?.samples ?? 0}</td>}</tr>)}</tbody>
      </table></div>}
    </details>
  </div>;
}
