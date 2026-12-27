"use client";

import { BellRing, CheckCircle2, Pencil, Plus, RefreshCw, Save, Send, ShieldAlert, Trash2, X } from "lucide-react";
import { FormEvent, useState } from "react";
import { apiFetch } from "@/lib/api";
import { DeliveryHistory } from "@/components/delivery-history";
import { AlertChannel, AlertRule, TelegramDiscovery, alertSourceLabels } from "@/lib/operations";

export type AlertView = "channels" | "rules" | "deliveries";

type Props = {
  slug: string;
  view: AlertView;
  setView: (view: AlertView) => void;
  channels: AlertChannel[];
  rules: AlertRule[];
  counts: Partial<Record<AlertView, number>>;
  sectionState: React.ReactNode;
  channelsReady: boolean;
  revision: number;
  canAdmin: boolean;
  saving: boolean;
  testingChannel: string | null;
  editingChannel: AlertChannel | null;
  editingRule: AlertRule | null;
  editChannel: (channel: AlertChannel) => void;
  editRule: (rule: AlertRule) => void;
  cancelChannelEdit: () => void;
  cancelRuleEdit: () => void;
  saveChannel: (event: FormEvent<HTMLFormElement>) => void;
  saveRule: (event: FormEvent<HTMLFormElement>) => void;
  deleteChannel: (channel: AlertChannel) => Promise<void>;
  deleteRule: (rule: AlertRule) => Promise<void>;
  testChannel: (channel: AlertChannel) => void;
};

export function AlertsWorkspace(props: Props) {
  const activeChannels = props.channels.filter(item => item.enabled);
  const ruleChannels = props.editingRule
    ? props.channels.filter(item => item.enabled || item.id === props.editingRule?.channelId)
    : activeChannels;
  return <section className="alerts-area" aria-labelledby="alerts-title">
    <h2 id="alerts-title" className="visually-hidden">Alertas e notificações</h2>
    <nav className="alert-section-nav" aria-label="Configuração de alertas">
      <AlertNavButton active={props.view === "channels"} onClick={() => props.setView("channels")} icon={<BellRing/>} label="Canais" detail={`${props.counts.channels ?? "—"} ${props.channels.length === 1 ? "destino" : "destinos"}`}/>
      <AlertNavButton active={props.view === "rules"} onClick={() => props.setView("rules")} icon={<ShieldAlert/>} label="Regras" detail={`${props.counts.rules ?? "—"} ${props.rules.length === 1 ? "condição" : "condições"}`}/>
      <AlertNavButton active={props.view === "deliveries"} onClick={() => props.setView("deliveries")} icon={<CheckCircle2/>} label="Entregas" detail={`${props.counts.deliveries ?? "—"} ${props.counts.deliveries === 1 ? "notificação" : "notificações"}`}/>
    </nav>

    {props.sectionState}
    {!props.sectionState && props.view === "channels" && <div className="alert-workspace-grid">
      <div className="alert-ledger">
        <AlertLedgerHeading title="Destinos configurados"/>
        {props.channels.length === 0 ? <AlertEmpty text="Nenhum canal configurado."/> : props.channels.map(channel => <div className="alert-list-row channel-row" key={channel.id}>
          <BellRing/>
          <span><strong>{channel.name}</strong><small>{channelTypeLabel(channel.type)} · {channelDestination(channel)}</small>{channel.callMeBotEnabled && <small className="channel-provider-note">WhatsApp via CallMeBot · {channel.callMeBotPhoneHint}</small>}</span>
          <b>{channel.enabled ? "Ativo" : "Pausado"}</b>
          {props.canAdmin && <div className="alert-row-actions" aria-label={`Ações do canal ${channel.name}`}>
            <button type="button" className="channel-test-button" disabled={!channel.enabled || props.testingChannel === channel.id || props.saving} onClick={() => props.testChannel(channel)}><Send/>{props.testingChannel === channel.id ? "Enfileirando…" : "Testar"}</button>
            <button type="button" className="row-action-button" disabled={props.saving} onClick={() => props.editChannel(channel)}><Pencil/>Editar</button>
            <button type="button" className="row-action-button destructive" disabled={props.saving} onClick={() => void props.deleteChannel(channel)}><Trash2/>Excluir</button>
          </div>}
        </div>)}
      </div>
      {props.canAdmin && <ChannelConfigForm key={props.editingChannel?.id ?? "new-channel"} slug={props.slug} channel={props.editingChannel} saving={props.saving} onSubmit={props.saveChannel} onCancel={props.cancelChannelEdit}/>}
    </div>}

    {!props.sectionState && props.view === "rules" && <div className="alert-workspace-grid">
      <div className="alert-ledger">
        <AlertLedgerHeading title="Condições de disparo"/>
        {props.rules.length === 0 ? <AlertEmpty text="Nenhuma regra cadastrada."/> : props.rules.map(rule => <div className="alert-list-row rule-row" key={rule.id}>
          <ShieldAlert/>
          <span><strong>{rule.name}</strong><small>{alertSourceLabels[rule.sourceType]} · mínimo {rule.minimumOccurrences}{rule.sourceType === "LOGIN_FAILURE" ? " em 5 min" : ""} · intervalo {formatDuration(rule.cooldownSeconds)}</small><small>{rule.notifyRecovery ? "Notifica recuperação" : "Sem aviso de recuperação"}{rule.muteUntil ? ` · silenciada até ${format(rule.muteUntil)}` : ""}</small></span>
          <b>{rule.enabled ? "Ativa" : "Pausada"}</b>
          {props.canAdmin && <div className="alert-row-actions" aria-label={`Ações da regra ${rule.name}`}>
            <button type="button" className="row-action-button" disabled={props.saving} onClick={() => props.editRule(rule)}><Pencil/>Editar</button>
            <button type="button" className="row-action-button destructive" disabled={props.saving} onClick={() => void props.deleteRule(rule)}><Trash2/>Excluir</button>
          </div>}
        </div>)}
      </div>
      {props.canAdmin && props.channelsReady && (ruleChannels.length > 0
        ? <RuleConfigForm key={props.editingRule?.id ?? "new-rule"} rule={props.editingRule} channels={ruleChannels} saving={props.saving} onSubmit={props.saveRule} onCancel={props.cancelRuleEdit}/>
        : <div className="alert-prerequisite"><BellRing/><div><h3>Crie um canal primeiro</h3><p>Toda regra precisa de um destino ativo. Vá para Canais e cadastre um e-mail, webhook ou Telegram Bot.</p></div><button type="button" className="secondary-button" onClick={() => props.setView("channels")}>Ver canais</button></div>)}
    </div>}

    {props.view === "deliveries" && <DeliveryHistory slug={props.slug} channels={props.channels} revision={props.revision}/>}
  </section>;
}

function AlertNavButton({ active, onClick, icon, label, detail }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; detail: string }) {
  return <button type="button" className={active ? "active" : ""} aria-pressed={active} onClick={onClick}>{icon}<span><strong>{label}</strong><small>{detail}</small></span></button>;
}

function ChannelConfigForm({ slug, channel, saving, onSubmit, onCancel }: { slug: string; channel: AlertChannel | null; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  const [type, setType] = useState<AlertChannel["type"]>(channel?.type ?? "EMAIL");
  const [destination, setDestination] = useState(channel?.destination ?? "");
  const [callMeBotEnabled, setCallMeBotEnabled] = useState(channel?.callMeBotEnabled ?? false);
  const [discovery, setDiscovery] = useState<TelegramDiscovery | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState("");

  async function discover(event: React.MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    const token = form ? String(new FormData(form).get("secret") ?? "").trim() : "";
    if (!token) { setDiscoveryError("Informe um novo token do BotFather para consultar as conversas."); return; }
    setDiscovering(true); setDiscoveryError(""); setDiscovery(null);
    try {
      const result = await apiFetch<TelegramDiscovery>(`/api/v1/orgs/${slug}/alerts/telegram/chats`, { method: "POST", body: JSON.stringify({ token }) });
      setDiscovery(result);
      if (!result.chats.length) setDiscoveryError(`Bot @${result.botUsername} validado, mas nenhuma conversa recente foi encontrada. Envie /ativar@${result.botUsername} no grupo e consulte novamente.`);
    } catch (reason) { setDiscoveryError(message(reason, "Não foi possível consultar as conversas do bot.")); }
    finally { setDiscovering(false); }
  }

  function changeType(next: AlertChannel["type"]) {
    setType(next); setDestination(""); setDiscovery(null); setDiscoveryError("");
    if (next !== "TELEGRAM") setCallMeBotEnabled(false);
  }

  return <ConfigPanel title={channel ? "Editar canal" : "Adicionar canal"} icon={<BellRing/>} onSubmit={onSubmit} saving={saving} submitLabel={channel ? "Salvar alterações" : "Salvar canal"} onCancel={channel ? onCancel : undefined}>
    <label>Nome do canal<input name="name" required maxLength={160} defaultValue={channel?.name} placeholder={type === "TELEGRAM" ? "Ex.: Alertas Monitor" : "Ex.: Plantão de infraestrutura"}/></label>
    <label>Tipo de entrega<select name="type" value={type} onChange={event => changeType(event.target.value as AlertChannel["type"])}><option value="EMAIL">E-mail</option><option value="WEBHOOK">Webhook HTTPS</option><option value="TELEGRAM">Telegram Bot</option></select></label>
    {type === "EMAIL" && <label>Endereço de e-mail<input name="destination" type="email" required maxLength={500} value={destination} onChange={event => setDestination(event.target.value)} placeholder="equipe@example.test"/><small className="field-help">As notificações serão enviadas pelo SMTP configurado na plataforma.</small></label>}
    {type === "WEBHOOK" && <><label>URL HTTPS<input name="destination" type="url" required maxLength={2000} value={destination} onChange={event => setDestination(event.target.value)} placeholder="https://…"/><small className="field-help">Use um endpoint público que aceite o payload de alertas.</small></label><label>Segredo Bearer <span className="optional-label">opcional</span><input name="secret" type="password" maxLength={2000} autoComplete="new-password"/><small className="field-help">{channel?.secretConfigured ? "Deixe em branco para manter o segredo atual." : "O valor será criptografado e não será reexibido."}</small></label></>}
    {type === "TELEGRAM" && <div className="telegram-channel-setup">
      <div className="telegram-setup-copy"><strong>Conectar o Telegram Bot</strong><p>O token é criptografado ao salvar e nunca é reexibido.</p></div>
      <label>Token do bot<input name="secret" type="password" required={!channel?.secretConfigured} maxLength={200} autoComplete="new-password" placeholder={channel?.secretConfigured ? "Token atual protegido" : "123456789:AA…"} aria-describedby="telegram-token-help" onChange={() => { setDiscovery(null); setDiscoveryError(""); }}/><small className="field-help" id="telegram-token-help">{channel?.secretConfigured ? "Deixe em branco para manter o token atual; preencha somente para substituí-lo ou localizar outro grupo." : "Cole o token fornecido pelo BotFather."}</small></label>
      <button className="secondary-button telegram-discover-button" type="button" disabled={discovering || saving} onClick={discover}><RefreshCw className={discovering ? "spin" : ""}/>{discovering ? "Consultando…" : discovery ? "Consultar novamente" : "Localizar grupos"}</button>
      {discovery && <p className="telegram-bot-confirmation" role="status"><CheckCircle2/>Bot @{discovery.botUsername} validado.</p>}
      {discoveryError && <p className="field-error" role="alert">{discoveryError}</p>}
      <label>Grupo de destino<select name="destination" required value={destination} onChange={event => setDestination(event.target.value)}><option value="">Selecione uma conversa</option>{channel && <option value={channel.destination}>Destino atual · chat {channel.destination}</option>}{discovery?.chats.filter(chat => chat.id !== channel?.destination).map(chat => <option value={chat.id} key={chat.id}>{chat.title} · {telegramChatType(chat.type)}</option>)}</select><small className="field-help">O destino atual pode ser mantido sem consultar o bot novamente.</small></label>
      <div className="callmebot-setup">
        <label className="checkbox-field"><input name="callMeBotEnabled" type="checkbox" checked={callMeBotEnabled} onChange={event => setCallMeBotEnabled(event.target.checked)}/><span><strong>Enviar também pelo WhatsApp</strong><small>Redundância pessoal via CallMeBot; o Telegram continua independente.</small></span></label>
        {callMeBotEnabled && <div className="form-grid two-columns">
          <label>Telefone com DDI<input name="callMeBotPhone" type="tel" required={!channel?.callMeBotConfigured} maxLength={40} autoComplete="tel" placeholder={channel?.callMeBotPhoneHint || "+55 11 99999-9999"}/><small className="field-help">{channel?.callMeBotConfigured ? `Atual protegido (${channel.callMeBotPhoneHint}). Deixe ambos em branco para manter.` : "Use o número que ativou a API no CallMeBot."}</small></label>
          <label>Chave de API<input name="callMeBotApiKey" type="password" required={!channel?.callMeBotConfigured} maxLength={200} autoComplete="new-password" placeholder={channel?.callMeBotConfigured ? "Chave atual protegida" : "Chave recebida do CallMeBot"}/><small className="field-help">Nunca será reexibida nem incluída nos logs.</small></label>
        </div>}
      </div>
    </div>}
    <label className="checkbox-field"><input name="enabled" type="checkbox" defaultChecked={channel?.enabled ?? true}/><span><strong>Canal ativo</strong><small>Canais pausados não recebem novas entregas.</small></span></label>
  </ConfigPanel>;
}

function RuleConfigForm({ rule, channels, saving, onSubmit, onCancel }: { rule: AlertRule | null; channels: AlertChannel[]; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  return <ConfigPanel title={rule ? "Editar regra" : "Adicionar regra"} icon={<ShieldAlert/>} onSubmit={onSubmit} saving={saving} submitLabel={rule ? "Salvar alterações" : "Salvar regra"} onCancel={rule ? onCancel : undefined}>
    <label>Nome da regra<input name="name" required maxLength={160} defaultValue={rule?.name} placeholder="Ex.: Produção indisponível"/></label>
    <label>Canal de entrega<select name="channelId" required defaultValue={rule?.channelId ?? ""}><option value="">Selecione um canal</option>{channels.map(item => <option key={item.id} value={item.id}>{item.name}{item.enabled ? "" : " · pausado"}</option>)}</select></label>
    <label>Origem do alerta<select name="sourceType" defaultValue={rule?.sourceType ?? "HTTP_MONITOR"}>
      {Object.entries(alertSourceLabels).map(([value, label]) => <option key={value} value={value}>{value === "LOGIN_FAILURE" ? `${label} em 5 min` : label}</option>)}
    </select></label>
    <div className="form-grid two-columns"><label>Ocorrências mínimas<input name="minimum" type="number" min="1" max="1000000" defaultValue={rule?.minimumOccurrences ?? 1}/><small className="field-help">Quantidade necessária antes do disparo.</small></label><label>Intervalo sem repetir<input name="cooldown" type="number" min="0" max="604800" defaultValue={rule?.cooldownSeconds ?? 900}/><small className="field-help">Tempo em segundos entre notificações equivalentes.</small></label></div>
    <label>Silenciar até <span className="optional-label">opcional</span><input name="muteUntil" type="datetime-local" defaultValue={dateTimeLocal(rule?.muteUntil)}/><small className="field-help">Durante este período, as ocorrências permanecem registradas sem entrega.</small></label>
    <label className="checkbox-field"><input name="notifyRecovery" type="checkbox" defaultChecked={rule?.notifyRecovery ?? true}/><span><strong>Notificar recuperação</strong><small>Confirma quando a fonte voltar ao estado esperado.</small></span></label>
    <label className="checkbox-field"><input name="enabled" type="checkbox" defaultChecked={rule?.enabled ?? true}/><span><strong>Regra ativa</strong><small>Regras pausadas preservam configuração e histórico.</small></span></label>
  </ConfigPanel>;
}

function ConfigPanel({ title, icon, onSubmit, saving, submitLabel, onCancel, children }: { title: string; icon: React.ReactNode; onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean; submitLabel: string; onCancel?: () => void; children: React.ReactNode }) {
  return <form className="guided-form operation-config" onSubmit={onSubmit}><div className="form-section-heading">{icon}<div><h2>{title}</h2></div></div>{children}<div className="configuration-actions"><button className="primary-button" disabled={saving} type="submit">{onCancel ? <Save/> : <Plus/>}{saving ? "Salvando…" : submitLabel}</button>{onCancel && <button className="secondary-button" disabled={saving} type="button" onClick={onCancel}><X/>Cancelar</button>}</div></form>;
}

function AlertLedgerHeading({ title }: { title: string }) { return <header className="alert-ledger-heading"><h3>{title}</h3></header>; }
function AlertEmpty({ text }: { text: string }) { return <div className="operation-empty"><BellRing/><p>{text}</p></div>; }
function channelTypeLabel(value: AlertChannel["type"]) { return ({ EMAIL: "E-mail", WEBHOOK: "Webhook HTTPS", TELEGRAM: "Telegram Bot" })[value]; }
function channelDestination(channel: AlertChannel) { return channel.type === "TELEGRAM" ? `chat ${channel.destination}` : channel.destination; }
function telegramChatType(value: string) { return ({ group: "grupo", supergroup: "supergrupo", channel: "canal", private: "conversa privada" } as Record<string,string>)[value] ?? "conversa"; }
function formatDuration(seconds: number) { if (seconds === 0) return "sem intervalo"; if (seconds % 3600 === 0) return `${seconds / 3600} h`; if (seconds % 60 === 0) return `${seconds / 60} min`; return `${seconds} s`; }
function format(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function dateTimeLocal(value?: string) { if (!value) return ""; const date = new Date(value); const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }
function message(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
