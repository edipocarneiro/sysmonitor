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
    <h2 id="alerts-title" className="visually-hidden">Alerts and notifications</h2>
    <nav className="alert-section-nav" aria-label="Alerts Configuration">
      <AlertNavButton active={props.view === "channels"} onClick={() => props.setView("channels")} icon={<BellRing/>} label="Channels" detail={`${props.counts.channels ?? "—"} ${props.channels.length === 1 ? "destination" : "destinations"}`}/>
      <AlertNavButton active={props.view === "rules"} onClick={() => props.setView("rules")} icon={<ShieldAlert/>} label="Rules" detail={`${props.counts.rules ?? "—"} ${props.rules.length === 1 ? "condition" : "conditions"}`}/>
      <AlertNavButton active={props.view === "deliveries"} onClick={() => props.setView("deliveries")} icon={<CheckCircle2/>} label="Deliveries" detail={`${props.counts.deliveries ?? "—"} ${props.counts.deliveries === 1 ? "notification" : "notifications"}`}/>
    </nav>

    {props.sectionState}
    {!props.sectionState && props.view === "channels" && <div className="alert-workspace-grid">
      <div className="alert-ledger">
        <AlertLedgerHeading title="Configured Destinations"/>
        {props.channels.length === 0 ? <AlertEmpty text="No channel set."/> : props.channels.map(channel => <div className="alert-list-row channel-row" key={channel.id}>
          <BellRing/>
          <span><strong>{channel.name}</strong><small>{channelTypeLabel(channel.type)} · {channelDestination(channel)}</small>{channel.callMeBotEnabled && <small className="channel-provider-note">WhatsApp via CallMeBot · {channel.callMeBotPhoneHint}</small>}</span>
          <b>{channel.enabled ? "Active" : "Paused"}</b>
          {props.canAdmin && <div className="alert-row-actions" aria-label={`Channel actions ${channel.name}`}>
            <button type="button" className="channel-test-button" disabled={!channel.enabled || props.testingChannel === channel.id || props.saving} onClick={() => props.testChannel(channel)}><Send/>{props.testingChannel === channel.id ? "Queuing…" : "Test"}</button>
            <button type="button" className="row-action-button" disabled={props.saving} onClick={() => props.editChannel(channel)}><Pencil/>Edit</button>
            <button type="button" className="row-action-button destructive" disabled={props.saving} onClick={() => void props.deleteChannel(channel)}><Trash2/>Delete</button>
          </div>}
        </div>)}
      </div>
      {props.canAdmin && <ChannelConfigForm key={props.editingChannel?.id ?? "new-channel"} slug={props.slug} channel={props.editingChannel} saving={props.saving} onSubmit={props.saveChannel} onCancel={props.cancelChannelEdit}/>}
    </div>}

    {!props.sectionState && props.view === "rules" && <div className="alert-workspace-grid">
      <div className="alert-ledger">
        <AlertLedgerHeading title="Trigger conditions"/>
        {props.rules.length === 0 ? <AlertEmpty text="No registered rules."/> : props.rules.map(rule => <div className="alert-list-row rule-row" key={rule.id}>
          <ShieldAlert/>
          <span><strong>{rule.name}</strong><small>{alertSourceLabels[rule.sourceType]} · minimum {rule.minimumOccurrences}{rule.sourceType === "LOGIN_FAILURE" ? " in 5 min" : ""} · interval {formatDuration(rule.cooldownSeconds)}</small><small>{rule.notifyRecovery ? "Notify on recovery" : "No recovery notice"}{rule.muteUntil ? ` · silenced until ${format(rule.muteUntil)}` : ""}</small></span>
          <b>{rule.enabled ? "Active" : "Paused"}</b>
          {props.canAdmin && <div className="alert-row-actions" aria-label={`Rule actions ${rule.name}`}>
            <button type="button" className="row-action-button" disabled={props.saving} onClick={() => props.editRule(rule)}><Pencil/>Edit</button>
            <button type="button" className="row-action-button destructive" disabled={props.saving} onClick={() => void props.deleteRule(rule)}><Trash2/>Delete</button>
          </div>}
        </div>)}
      </div>
      {props.canAdmin && props.channelsReady && (ruleChannels.length > 0
        ? <RuleConfigForm key={props.editingRule?.id ?? "new-rule"} rule={props.editingRule} channels={ruleChannels} saving={props.saving} onSubmit={props.saveRule} onCancel={props.cancelRuleEdit}/>
        : <div className="alert-prerequisite"><BellRing/><div><h3>Create a channel first</h3><p>Every rule needs an active destination. Go to Channels and register an email, webhook or Telegram Bot.</p></div><button type="button" className="secondary-button" onClick={() => props.setView("channels")}>View Channels</button></div>)}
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
    if (!token) { setDiscoveryError("Enter a new BotFather token to look up chats."); return; }
    setDiscovering(true); setDiscoveryError(""); setDiscovery(null);
    try {
      const result = await apiFetch<TelegramDiscovery>(`/api/v1/orgs/${slug}/alerts/telegram/chats`, { method: "POST", body: JSON.stringify({ token }) });
      setDiscovery(result);
      if (!result.chats.length) setDiscoveryError(`Bot @${result.botUsername} validated, but no recent conversation has been found. Send /activate@${result.botUsername} in the group and try again.`);
    } catch (reason) { setDiscoveryError(message(reason, "Could not load bot conversations.")); }
    finally { setDiscovering(false); }
  }

  function changeType(next: AlertChannel["type"]) {
    setType(next); setDestination(""); setDiscovery(null); setDiscoveryError("");
    if (next !== "TELEGRAM") setCallMeBotEnabled(false);
  }

  return <ConfigPanel title={channel ? "Edit Channel" : "Add channel"} icon={<BellRing/>} onSubmit={onSubmit} saving={saving} submitLabel={channel ? "Save Changes" : "Save Channel"} onCancel={channel ? onCancel : undefined}>
    <label>Channel Name<input name="name" required maxLength={160} defaultValue={channel?.name} placeholder={type === "TELEGRAM" ? "E.g. Monitor Alerts" : "e.g. On-call infrastructure team"}/></label>
    <label>Type of delivery<select name="type" value={type} onChange={event => changeType(event.target.value as AlertChannel["type"])}><option value="EMAIL">E-mail</option><option value="WEBHOOK">HTTPS webhook</option><option value="TELEGRAM">Telegram Bot</option></select></label>
    {type === "EMAIL" && <label>E-mail address<input name="destination" type="email" required maxLength={500} value={destination} onChange={event => setDestination(event.target.value)} placeholder="team@example.test"/><small className="field-help">Notifications will be sent by SMTP configured on the platform.</small></label>}
    {type === "WEBHOOK" && <><label>HTTPS URL<input name="destination" type="url" required maxLength={2000} value={destination} onChange={event => setDestination(event.target.value)} placeholder="https://…"/><small className="field-help">Use a public endpoint that accepts alert payload.</small></label><label>Bearer token <span className="optional-label">optional</span><input name="secret" type="password" maxLength={2000} autoComplete="new-password"/><small className="field-help">{channel?.secretConfigured ? "Leave it blank to keep the current secret." : "The value will be encrypted and will not be re-displayed."}</small></label></>}
    {type === "TELEGRAM" && <div className="telegram-channel-setup">
      <div className="telegram-setup-copy"><strong>Connect Telegram Bot</strong><p>The token is encrypted when saved and will not be shown again.</p></div>
      <label>Bot Token<input name="secret" type="password" required={!channel?.secretConfigured} maxLength={200} autoComplete="new-password" placeholder={channel?.secretConfigured ? "Current token protected" : "123456789:AA…"} aria-describedby="telegram-token-help" onChange={() => { setDiscovery(null); setDiscoveryError(""); }}/><small className="field-help" id="telegram-token-help">{channel?.secretConfigured ? "Leave blank to keep the current token; fill only to replace it or locate another group." : "Paste the token from BotFather."}</small></label>
      <button className="secondary-button telegram-discover-button" type="button" disabled={discovering || saving} onClick={discover}><RefreshCw className={discovering ? "spin" : ""}/>{discovering ? "Checking…" : discovery ? "Try again" : "Find groups"}</button>
      {discovery && <p className="telegram-bot-confirmation" role="status"><CheckCircle2/>Bot @{discovery.botUsername} validado.</p>}
      {discoveryError && <p className="field-error" role="alert">{discoveryError}</p>}
      <label>Destination group<select name="destination" required value={destination} onChange={event => setDestination(event.target.value)}><option value="">Select a conversation</option>{channel && <option value={channel.destination}>Current destination · chat {channel.destination}</option>}{discovery?.chats.filter(chat => chat.id !== channel?.destination).map(chat => <option value={chat.id} key={chat.id}>{chat.title} · {telegramChatType(chat.type)}</option>)}</select><small className="field-help">The current destination can be maintained without consulting the bot again.</small></label>
      <div className="callmebot-setup">
        <label className="checkbox-field"><input name="callMeBotEnabled" type="checkbox" checked={callMeBotEnabled} onChange={event => setCallMeBotEnabled(event.target.checked)}/><span><strong>Also send via WhatsApp</strong><small>Personal redundancy via CallMeBot; Telegram remains independent.</small></span></label>
        {callMeBotEnabled && <div className="form-grid two-columns">
          <label>Phone with country code<input name="callMeBotPhone" type="tel" required={!channel?.callMeBotConfigured} maxLength={40} autoComplete="tel" placeholder={channel?.callMeBotPhoneHint || "+55 11 99999-9999"}/><small className="field-help">{channel?.callMeBotConfigured ? `Current number protected (${channel.callMeBotPhoneHint}). Leave both blank to keep.` : "Use the number that enabled the API in CallMeBot."}</small></label>
          <label>API Key<input name="callMeBotApiKey" type="password" required={!channel?.callMeBotConfigured} maxLength={200} autoComplete="new-password" placeholder={channel?.callMeBotConfigured ? "Current protected key" : "Key from CallMeBot"}/><small className="field-help">It will never be re-displayed or included in the logs.</small></label>
        </div>}
      </div>
    </div>}
    <label className="checkbox-field"><input name="enabled" type="checkbox" defaultChecked={channel?.enabled ?? true}/><span><strong>Active channel</strong><small>Paused channels do not receive new deliveries.</small></span></label>
  </ConfigPanel>;
}

function RuleConfigForm({ rule, channels, saving, onSubmit, onCancel }: { rule: AlertRule | null; channels: AlertChannel[]; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  return <ConfigPanel title={rule ? "Edit Rule" : "Add rule"} icon={<ShieldAlert/>} onSubmit={onSubmit} saving={saving} submitLabel={rule ? "Save Changes" : "Save Rule"} onCancel={rule ? onCancel : undefined}>
    <label>Rule name<input name="name" required maxLength={160} defaultValue={rule?.name} placeholder="e.g. Production outage"/></label>
    <label>Delivery channel<select name="channelId" required defaultValue={rule?.channelId ?? ""}><option value="">Select a channel</option>{channels.map(item => <option key={item.id} value={item.id}>{item.name}{item.enabled ? "" : " · paused"}</option>)}</select></label>
    <label>Alert source<select name="sourceType" defaultValue={rule?.sourceType ?? "HTTP_MONITOR"}>
      {Object.entries(alertSourceLabels).map(([value, label]) => <option key={value} value={value}>{value === "LOGIN_FAILURE" ? `${label} in 5 min` : label}</option>)}
    </select></label>
    <div className="form-grid two-columns"><label>Minimum occurrences<input name="minimum" type="number" min="1" max="1000000" defaultValue={rule?.minimumOccurrences ?? 1}/><small className="field-help">Number of occurrences required to trigger the alert.</small></label><label>Cooldown<input name="cooldown" type="number" min="0" max="604800" defaultValue={rule?.cooldownSeconds ?? 900}/><small className="field-help">Time in seconds between equivalent notifications.</small></label></div>
    <label>Mute until <span className="optional-label">optional</span><input name="muteUntil" type="datetime-local" defaultValue={dateTimeLocal(rule?.muteUntil)}/><small className="field-help">During this period, the occurrences remain recorded without delivery.</small></label>
    <label className="checkbox-field"><input name="notifyRecovery" type="checkbox" defaultChecked={rule?.notifyRecovery ?? true}/><span><strong>Notify recovery</strong><small>Confirms when source returns to expected state.</small></span></label>
    <label className="checkbox-field"><input name="enabled" type="checkbox" defaultChecked={rule?.enabled ?? true}/><span><strong>Active rule</strong><small>Pausing rules preserve configuration and history.</small></span></label>
  </ConfigPanel>;
}

function ConfigPanel({ title, icon, onSubmit, saving, submitLabel, onCancel, children }: { title: string; icon: React.ReactNode; onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean; submitLabel: string; onCancel?: () => void; children: React.ReactNode }) {
  return <form className="guided-form operation-config" onSubmit={onSubmit}><div className="form-section-heading">{icon}<div><h2>{title}</h2></div></div>{children}<div className="configuration-actions"><button className="primary-button" disabled={saving} type="submit">{onCancel ? <Save/> : <Plus/>}{saving ? "Saving…" : submitLabel}</button>{onCancel && <button className="secondary-button" disabled={saving} type="button" onClick={onCancel}><X/>Cancel</button>}</div></form>;
}

function AlertLedgerHeading({ title }: { title: string }) { return <header className="alert-ledger-heading"><h3>{title}</h3></header>; }
function AlertEmpty({ text }: { text: string }) { return <div className="operation-empty"><BellRing/><p>{text}</p></div>; }
function channelTypeLabel(value: AlertChannel["type"]) { return ({ EMAIL: "E-mail", WEBHOOK: "HTTPS webhook", TELEGRAM: "Telegram Bot" })[value]; }
function channelDestination(channel: AlertChannel) { return channel.type === "TELEGRAM" ? `chat ${channel.destination}` : channel.destination; }
function telegramChatType(value: string) { return ({ group: "group", supergroup: "supergroup", channel: "channel", private: "private conversation" } as Record<string,string>)[value] ?? "chat"; }
function formatDuration(seconds: number) { if (seconds === 0) return "no interval"; if (seconds % 3600 === 0) return `${seconds / 3600} h`; if (seconds % 60 === 0) return `${seconds / 60} min`; return `${seconds} s`; }
function format(value: string) { return new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function dateTimeLocal(value?: string) { if (!value) return ""; const date = new Date(value); const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }
function message(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
