"use client";

import { ArrowLeft, ArrowRight, Check, Boxes } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { apiFetch } from "@/lib/api";
import { criticalityLabels, kindLabels, slugify, SystemCriticality, SystemItem, SystemKind } from "@/lib/inventory";

type Draft = {
  name: string; slug: string; description: string; criticality: SystemCriticality; kind: SystemKind;
  ownerTeam: string; repositoryUrl: string; serviceUrl: string; runtime: string; tags: string;
  environmentName: string; baseUrl: string; region: string; timezone: string;
  expectedAvailability: string; environmentNotes: string;
};

const initialDraft: Draft = {
  name: "", slug: "", description: "", criticality: "MEDIUM", kind: "SERVICE",
  ownerTeam: "", repositoryUrl: "", serviceUrl: "", runtime: "", tags: "",
  environmentName: "Produção", baseUrl: "", region: "", timezone: "America/Sao_Paulo",
  expectedAvailability: "99.90", environmentNotes: "",
};

export default function NewSystemPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState(initialDraft);
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState("");
  const [invalidField, setInvalidField] = useState<"name" | "slug" | null>(null);
  const [saving, setSaving] = useState(false);

  function update<K extends keyof Draft>(field: K, value: Draft[K]) {
    setDraft(current => ({ ...current, [field]: value }));
  }
  function updateName(value: string) {
    setDraft(current => ({ ...current, name: value, slug: slugEdited ? current.slug : slugify(value) }));
  }
  function nextStep() {
    setError(""); setInvalidField(null);
    if (!draft.name.trim()) { reportFieldError("name", "Informe o nome do sistema."); return; }
    if (!draft.slug.trim()) { reportFieldError("slug", "Informe o identificador do sistema."); return; }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug)) { reportFieldError("slug", "O identificador deve usar letras minúsculas, números e hífens."); return; }
    setStep(current => Math.min(3, current + 1));
  }
  function reportFieldError(field: "name" | "slug", value: string) {
    setInvalidField(field); setError(value);
    requestAnimationFrame(() => document.getElementById(`system-${field}`)?.focus());
  }

  async function createSystem(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const created = await apiFetch<SystemItem>(`/api/v1/orgs/${slug}/systems`, {
        method: "POST", body: JSON.stringify({
          name: draft.name, slug: draft.slug, description: draft.description || undefined,
          criticality: draft.criticality, kind: draft.kind, ownerTeam: draft.ownerTeam || undefined,
          repositoryUrl: draft.repositoryUrl || undefined, serviceUrl: draft.serviceUrl || undefined,
          runtime: draft.runtime || undefined,
          tags: draft.tags.split(",").map(tag => tag.trim()).filter(Boolean),
          productionEnvironment: {
            name: draft.environmentName || "Produção", baseUrl: draft.baseUrl || undefined,
            region: draft.region || undefined, timezone: draft.timezone || undefined,
            expectedAvailability: draft.expectedAvailability ? Number(draft.expectedAvailability) : undefined,
            notes: draft.environmentNotes || undefined,
          },
        }),
      });
      router.push(`/org/${slug}/systems/${created.id}?created=1`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível criar o sistema.");
      setSaving(false);
    }
  }

  return <AppShell tenantSlug={slug}>
    <Link className="back-link" href={`/org/${slug}/systems`}><ArrowLeft size={16} /> Voltar para sistemas</Link>
    <header className="page-header compact-page-header"><div><h1>Novo sistema</h1></div></header>
    <WizardSteps current={step} labels={["Essencial", "Operação", "Revisão"]} />
    {error && <p className="form-error" role="alert">{error}</p>}
    <form className="guided-form" onSubmit={createSystem}>
      {step === 1 && <>
        <section className="form-section"><div className="form-section-heading"><Boxes /><div><h2>Identidade do sistema</h2></div></div>
          <div className="form-grid two-columns">
            <Field label="Nome" required error={invalidField === "name" ? error : undefined} errorId="system-name-error"><input id="system-name" aria-invalid={invalidField === "name"} aria-describedby={invalidField === "name" ? "system-name-error" : undefined} value={draft.name} onChange={event => updateName(event.target.value)} maxLength={160} placeholder="API de Pedidos" autoFocus /></Field>
            <Field label="Identificador" help="Usado nas URLs e integrações. É gerado pelo nome e não poderá mudar depois." required error={invalidField === "slug" ? error : undefined} errorId="system-slug-error"><input id="system-slug" aria-invalid={invalidField === "slug"} aria-describedby={invalidField === "slug" ? "system-slug-error" : undefined} value={draft.slug} onChange={event => { setSlugEdited(true); update("slug", event.target.value.toLowerCase()); }} maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="api-de-pedidos" /></Field>
            <Field label="Tipo"><select value={draft.kind} onChange={event => update("kind", event.target.value as SystemKind)}>{Object.entries(kindLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field>
            <Field label="Criticidade" help="Representa o impacto operacional caso o sistema pare."><select value={draft.criticality} onChange={event => update("criticality", event.target.value as SystemCriticality)}>{Object.entries(criticalityLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field>
            <Field label="Descrição" wide><textarea value={draft.description} onChange={event => update("description", event.target.value)} maxLength={1000} rows={4} placeholder="Processa pedidos recebidos pelo portal e integra com o ERP." /></Field>
          </div>
        </section>
      </>}
      {step === 2 && <>
        <section className="form-section"><div className="form-section-heading"><Boxes /><div><h2>Contexto operacional</h2></div></div>
          <div className="form-grid two-columns">
            <Field label="Equipe responsável"><input value={draft.ownerTeam} onChange={event => update("ownerTeam", event.target.value)} maxLength={160} placeholder="Equipe Commerce" /></Field>
            <Field label="Runtime"><input value={draft.runtime} onChange={event => update("runtime", event.target.value)} maxLength={160} placeholder="Java 21 / Spring Boot" /></Field>
            <Field label="Repositório"><input type="url" value={draft.repositoryUrl} onChange={event => update("repositoryUrl", event.target.value)} maxLength={500} placeholder="https://github.com/empresa/api-pedidos" /></Field>
            <Field label="URL do serviço"><input type="url" value={draft.serviceUrl} onChange={event => update("serviceUrl", event.target.value)} maxLength={500} placeholder="https://pedidos.example.test" /></Field>
            <Field label="Tags" help="Separe por vírgulas. Use no máximo 20 rótulos curtos." wide><input value={draft.tags} onChange={event => update("tags", event.target.value)} placeholder="pedidos, produção, crítico" /></Field>
          </div>
        </section>
        <section className="form-section"><div className="form-section-heading"><Boxes /><div><h2>Ambiente inicial</h2><p>O ambiente de Produção será criado junto com o sistema e poderá ser editado depois.</p></div></div>
          <div className="form-grid two-columns">
            <Field label="Nome do ambiente"><input value={draft.environmentName} onChange={event => update("environmentName", event.target.value)} maxLength={120} /></Field>
            <Field label="URL base"><input type="url" value={draft.baseUrl} onChange={event => update("baseUrl", event.target.value)} maxLength={500} placeholder="https://api.example.test" /></Field>
            <Field label="Região"><input value={draft.region} onChange={event => update("region", event.target.value)} maxLength={120} placeholder="sa-east-1" /></Field>
            <Field label="Fuso horário" help="Identificador IANA usado na operação e nos relatórios."><input value={draft.timezone} onChange={event => update("timezone", event.target.value)} maxLength={80} placeholder="America/Sao_Paulo" /></Field>
            <Field label="Meta de disponibilidade (%)"><input type="number" min="0" max="100" step="0.01" value={draft.expectedAvailability} onChange={event => update("expectedAvailability", event.target.value)} /></Field>
            <Field label="Observações"><textarea value={draft.environmentNotes} onChange={event => update("environmentNotes", event.target.value)} maxLength={1000} rows={3} /></Field>
          </div>
        </section>
      </>}
      {step === 3 && <section className="form-section review-section"><div className="form-section-heading"><Check /><div><h2>Revise antes de criar</h2><p>Confira o identificador. Ele é definitivo.</p></div></div>
        <dl className="review-list"><Review label="Sistema" value={draft.name} /><Review label="Identificador" value={`/${draft.slug}`} /><Review label="Tipo" value={kindLabels[draft.kind]} /><Review label="Criticidade" value={criticalityLabels[draft.criticality]} /><Review label="Responsável" value={draft.ownerTeam || "Não informado"} /><Review label="Ambiente inicial" value={draft.environmentName || "Produção"} /><Review label="URL base" value={draft.baseUrl || "Não informada"} /></dl>
      </section>}
      <div className="wizard-actions">
        {step > 1 ? <button className="secondary-button" type="button" onClick={() => setStep(current => current - 1)}>Voltar</button> : <Link className="secondary-button" href={`/org/${slug}/systems`}>Cancelar</Link>}
        {step < 3 ? <button className="primary-button" type="button" onClick={nextStep}>Continuar <ArrowRight size={16} /></button> : <button className="primary-button" disabled={saving}>{saving ? "Criando…" : "Criar sistema"}</button>}
      </div>
    </form>
  </AppShell>;
}

function WizardSteps({ current, labels }: { current: number; labels: string[] }) {
  return <ol className="wizard-steps" aria-label="Etapas do cadastro">{labels.map((label, index) => <li className={current === index + 1 ? "active" : current > index + 1 ? "complete" : ""} aria-current={current === index + 1 ? "step" : undefined} key={label}><span>{current > index + 1 ? <Check /> : index + 1}</span>{label}</li>)}</ol>;
}
function Field({ label, help, required, wide, error, errorId, children }: { label: string; help?: string; required?: boolean; wide?: boolean; error?: string; errorId?: string; children: React.ReactNode }) {
  return <label className={wide ? "wide-field" : ""}><span>{label}{required && <b aria-hidden="true"> *</b>}</span>{children}{error ? <small className="field-error" id={errorId}>{error}</small> : help && <small>{help}</small>}</label>;
}
function Review({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
