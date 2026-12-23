"use client"

import { AlertTriangle, CheckCircle2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorCard, LoadingCard } from "@/components/dashboard/LoadingCard"
import { useOdkData } from "@/components/dashboard/useOdkData"
import { cn } from "@/lib/utils"
import { PALETA_CORES } from "@/types"
import type { CorrectionStatus, InconsistencyGroup, InconsistencyType } from "@/types"

const TYPE_META: Record<InconsistencyType, { title: string; color: string }> = {
  label_entidade_desatualizado: { title: "Label da entidade desatualizado", color: PALETA_CORES.amarelo },
  municipio_fora_padrao: { title: "Município fora do padrão", color: PALETA_CORES.laranja },
  municipio_ausente: { title: "Município não informado", color: PALETA_CORES.vermelho },
  entidade_sem_submissao: { title: "Entidade sem submissão vinculada", color: PALETA_CORES.roxo },
  parte2_sem_vinculo: { title: "Parte 2 sem vínculo com município", color: PALETA_CORES.teal },
}

const STATUS_META: Record<CorrectionStatus, { label: string; badge: string; box: string }> = {
  corrigido: {
    label: "Corrigido",
    badge: "border-green-500/50 bg-green-500/15 text-green-700 dark:text-green-400",
    box: "border-green-500/50 bg-green-500/5",
  },
  pendente: {
    label: "Pendente",
    badge: "border-orange-500/50 bg-orange-500/15 text-orange-700 dark:text-orange-400",
    box: "border-orange-500/50 bg-orange-500/5",
  },
  ausente: {
    label: "Ausente",
    badge: "border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-400",
    box: "border-red-500/50 bg-red-500/5",
  },
  nao_aplicavel: {
    label: "Não se aplica",
    badge: "border-border bg-muted text-muted-foreground",
    box: "border-border bg-muted/30",
  },
}

function StatusPill({ status, prefix }: { status: CorrectionStatus; prefix?: string }) {
  const meta = STATUS_META[status]
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        meta.badge,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {prefix ? `${prefix} ` : ""}{meta.label}
    </span>
  )
}

function ScopeBox({
  title,
  status,
  path,
  value,
  note,
}: {
  title: string
  status: CorrectionStatus
  path?: string
  value?: string
  note?: string
}) {
  const meta = STATUS_META[status]
  return (
    <div className={cn("rounded-md border p-3 text-xs", meta.box)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</span>
        <StatusPill status={status} />
      </div>
      {path && <p className="mt-1.5 break-all font-mono text-[11px] text-muted-foreground">{path}</p>}
      {status !== "nao_aplicavel" && value && <p className="mt-1 break-words">{value}</p>}
      {note && <p className="mt-1 text-muted-foreground">{note}</p>}
    </div>
  )
}

function GroupCard({ group }: { group: InconsistencyGroup }) {
  const meta = TYPE_META[group.type]
  const formValue =
    group.formStatus === "nao_aplicavel" || !group.formValue
      ? undefined
      : group.formStatus !== "corrigido" && group.expectedValue && group.formValue !== group.expectedValue
        ? `Atual: ${group.formValue} → esperado: ${group.expectedValue}`
        : `Valor: ${group.formValue}`

  const entityNote =
    group.type === "entidade_sem_submissao"
      ? "Entidade não vinculada a nenhuma submissão da Parte 1."
      : undefined
  const entityValue =
    group.type === "label_entidade_desatualizado" && group.foundValue && group.expectedValue
      ? `Label atual: ${group.foundValue} → esperado: ${group.expectedValue}`
      : group.entityStatus === "corrigido"
        ? "Label da entidade já está padronizado."
        : undefined

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: meta.color }} aria-hidden />
              {meta.title}
            </CardTitle>
            <CardDescription>{group.projectName}</CardDescription>
          </div>
          <Badge variant="outline">
            {group.count} {group.count === 1 ? "registro" : "registros"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <ScopeBox
            title="Formulário"
            status={group.formStatus ?? "nao_aplicavel"}
            path={group.formPath}
            value={formValue}
          />
          <ScopeBox
            title="Entidade"
            status={group.entityStatus ?? "nao_aplicavel"}
            path={group.entityPath}
            value={entityValue}
            note={entityNote}
          />
        </div>

        <details className="text-sm" open={group.count <= 5}>
          <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
            Ver registros afetados ({group.count})
          </summary>
          <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto rounded-md border p-2 text-xs">
            {group.records.map((r, i) => (
              <li key={`${r.id}-${i}`} className="space-y-1 border-b pb-2 last:border-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {r.name && <span className="font-medium">{r.name}</span>}
                  {r.createdAt && <span className="text-muted-foreground">{r.createdAt}</span>}
                  {r.formStatus && <StatusPill status={r.formStatus} prefix="Form." />}
                  {r.entityStatus && <StatusPill status={r.entityStatus} prefix="Ent." />}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-muted-foreground">
                  {r.entityId && <span>Entidade: {r.entityId}</span>}
                  {r.id && r.id !== r.entityId && <span>Submissão: {r.id}</span>}
                </div>
                {r.entityLabel && (
                  <p className="break-all font-mono text-[10px] text-muted-foreground">Label: {r.entityLabel}</p>
                )}
                {r.detail && <p className="text-muted-foreground">{r.detail}</p>}
              </li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  )
}

function ExperimentalWarning() {
  return (
    <Card className="border-amber-500/60 bg-amber-50/70 dark:bg-amber-950/20">
      <CardContent className="flex gap-3 p-4 text-sm">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
        <div className="space-y-1">
          <p className="font-semibold">Experimental</p>
          <p className="text-muted-foreground">
            Esta aba está em fase experimental e destinada apenas a reportar possíveis erros e
            inconsistências nos dados. Não faça alterações nos formulários nem nos registros com
            base nestas informações. A aba será liberada após ser corrigida e testada; até lá, não
            realize nenhuma alteração nos formulários.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

export function InconsistenciesTab({ projectId }: { projectId?: number }) {
  const { data, loading, error, recarregar } = useOdkData<InconsistencyGroup[]>("inconsistencias", projectId)

  if (error && !data) {
    return (
      <ErrorCard
        message={error}
        onRetry={recarregar}
        label="Não foi possível carregar as inconsistências dos dados"
      />
    )
  }
  if (loading && !data) return <LoadingCard label="Verificando inconsistências dos dados..." />

  const groups = data ?? []
  const totalRegistros = groups.reduce((acc, g) => acc + g.count, 0)

  if (groups.length === 0) {
    return (
      <div className="space-y-4">
        <ExperimentalWarning />
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <CheckCircle2 className="h-8 w-8" style={{ color: PALETA_CORES.verde }} aria-hidden />
            <div>
              <p className="font-medium">Nenhuma inconsistência encontrada</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Os dados atuais estão padronizados e os vínculos entre formulários e entidades estão coerentes.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Inconsistências nos dados</CardTitle>
          <CardDescription>
            {groups.length} {groups.length === 1 ? "grupo" : "grupos"} com {totalRegistros}{" "}
            {totalRegistros === 1 ? "registro afetado" : "registros afetados"}. Somente leitura:
            verde = corrigido, laranja = pendente, vermelho = ausente/sem vínculo.
          </CardDescription>
        </CardHeader>
      </Card>
      <ExperimentalWarning />
      {groups.map((g) => (
        <GroupCard key={g.id} group={g} />
      ))}
    </div>
  )
}
