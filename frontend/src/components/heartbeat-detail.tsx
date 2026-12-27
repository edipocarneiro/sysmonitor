"use client";

import { AlertTriangle, CheckCircle2, Clock3, HeartPulse, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
import { HeartbeatHistory, HeartbeatMonitor } from "@/lib/monitoring";

export function HeartbeatDetail({ slug, monitor, environmentName, onClose }: { slug: string; monitor: HeartbeatMonitor; environmentName?: string; onClose?: () => void }) {
  const [history, setHistory] = useState<HeartbeatHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      setHistory(await apiFetch<HeartbeatHistory>(`/api/v1/orgs/${slug}/monitors/heartbeats/${monitor.id}/history?size=20`));
    } catch (reason) {
      setHistory(null);
      setError(reason instanceof Error ? reason.message : "Não foi possível consultar os recebimentos deste heartbeat.");
    } finally {
      setLoading(false);
    }
  }, [monitor.id, slug]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const schedule = useMemo(() => heartbeatSchedule(monitor), [monitor]);
  const visualState = monitor.enabled ? monitor.state.toLowerCase() : "paused";

  return <aside className="heartbeat-detail" aria-labelledby={`heartbeat-detail-${monitor.id}`} aria-live="polite">
    <header className="heartbeat-detail-heading">
      <div><HeartPulse/><span><h2 id={`heartbeat-detail-${monitor.id}`}>{monitor.name}</h2>{environmentName && <p>{environmentName}</p>}</span></div>
      <div className="heartbeat-detail-actions"><span className={`heartbeat-state ${visualState}`}>{monitor.enabled ? heartbeatStateLabel(monitor.state) : "Pausado"}</span>{onClose && <button type="button" className="icon-button" onClick={onClose} aria-label="Fechar detalhamento do heartbeat"><X/></button>}</div>
    </header>

    <p className="heartbeat-state-copy">{heartbeatStateDescription(monitor, schedule.missingAt)}</p>

    <dl className="heartbeat-facts">
      <Fact label="Último sinal" value={monitor.lastReceivedAt ? formatDate(monitor.lastReceivedAt) : "Ainda não recebido"}/>
      <Fact label="Próximo esperado" value={schedule.nextExpectedAt ? formatDate(schedule.nextExpectedAt) : "Após o primeiro sinal"}/>
      <Fact label="Ausência confirmada" value={schedule.missingAt ? formatDate(schedule.missingAt) : "Após o primeiro sinal"}/>
      <Fact label="Regra de avaliação" value={`A cada ${formatDuration(monitor.expectedIntervalSeconds)} + ${formatDuration(monitor.gracePeriodSeconds)} de tolerância`}/>
    </dl>

    <details className="heartbeat-technical-details">
      <summary>Dados técnicos do heartbeat</summary>
      <dl className="heartbeat-technical-facts">
        <Fact label="Último atraso" value={monitor.lastLateAt ? formatDate(monitor.lastLateAt) : "Nunca registrado"}/>
        <Fact label="Última ausência" value={monitor.lastMissingAt ? formatDate(monitor.lastMissingAt) : "Nunca registrada"}/>
        <Fact label="Intervalo esperado" value={formatDuration(monitor.expectedIntervalSeconds)}/>
        <Fact label="Tolerância" value={formatDuration(monitor.gracePeriodSeconds)}/>
        <Fact label="Identificador do token" value={`•••${monitor.tokenHint}`}/>
      </dl>
    </details>

    <section className="heartbeat-receipts" aria-labelledby={`heartbeat-history-${monitor.id}`}>
      <header><div><h3 id={`heartbeat-history-${monitor.id}`}>Recebimentos recentes</h3><p>Últimos sinais aceitos e retidos pela plataforma.</p></div>{history && <span>Consultado às {formatTime(history.generatedAt)}</span>}</header>
      {loading && <div className="heartbeat-history-state"><RefreshCw className="spin"/><span>Consultando histórico…</span></div>}
      {error && <div className="heartbeat-history-state error" role="alert"><AlertTriangle/><span><strong>Histórico indisponível</strong>{error}</span><button type="button" className="text-action" onClick={() => void load()}>Tentar novamente</button></div>}
      {!loading && history && history.receipts.length === 0 && <div className="heartbeat-history-state empty"><Clock3/><span><strong>Nenhum sinal retido</strong>O heartbeat ainda não possui recebimentos no histórico operacional.</span></div>}
      {!loading && history && history.receipts.length > 0 && <ol className="heartbeat-receipt-list">{history.receipts.map((receipt, index) => {
        const previous = history.receipts[index + 1];
        const elapsed = previous ? Math.max(0, (Date.parse(receipt.timestamp) - Date.parse(previous.timestamp)) / 1000) : null;
        return <li key={receipt.id}><CheckCircle2/><span><strong>Sinal recebido</strong><time dateTime={receipt.timestamp}>{formatDate(receipt.timestamp)}</time></span><small>{elapsed == null ? "Registro mais antigo exibido" : `${formatDuration(elapsed)} após o sinal anterior`}</small></li>;
      })}</ol>}
    </section>
  </aside>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
function heartbeatSchedule(monitor: HeartbeatMonitor) { if (!monitor.lastReceivedAt) return { nextExpectedAt: undefined, missingAt: undefined }; const received = Date.parse(monitor.lastReceivedAt); return { nextExpectedAt: new Date(received + monitor.expectedIntervalSeconds * 1000).toISOString(), missingAt: new Date(received + (monitor.expectedIntervalSeconds + monitor.gracePeriodSeconds) * 1000).toISOString() }; }
function heartbeatStateLabel(value: HeartbeatMonitor["state"]) { return ({ OK: "Em dia", LATE: "Atrasado", MISSING: "Ausente", UNKNOWN: "Sem leitura" })[value]; }
function heartbeatStateDescription(monitor: HeartbeatMonitor, missingAt?: string) { if (!monitor.enabled) return "A rotina está pausada e não será avaliada até ser habilitada novamente."; if (monitor.state === "MISSING") return "O sinal ultrapassou o intervalo e a tolerância configurados. Existe indisponibilidade confirmada para esta rotina."; if (monitor.state === "LATE") return `O intervalo esperado terminou; o sinal está dentro da tolerância até ${missingAt ? formatDate(missingAt) : "a confirmação da ausência"}.`; if (monitor.state === "OK") return "O último sinal chegou dentro da janela esperada. Para rotinas de backup, isso confirma que a validação configurada foi concluída antes do envio."; return "A rotina ainda não enviou o primeiro sinal; o estado não deve ser interpretado como saudável."; }
function formatDate(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium" }).format(new Date(value)); }
function formatTime(value: string) { return new Intl.DateTimeFormat("pt-BR", { timeStyle: "short" }).format(new Date(value)); }
function formatDuration(value: number) { const seconds = Math.round(value); if (seconds >= 86400 && seconds % 86400 === 0) return `${seconds / 86400} ${seconds === 86400 ? "dia" : "dias"}`; if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600} h`; if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`; return `${seconds} s`; }
